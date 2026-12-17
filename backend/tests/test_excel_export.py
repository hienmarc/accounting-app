import io
from datetime import date, datetime, timezone
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.config import Settings
from app.excel_export import TEMPLATE
from app.main import create_app
from app.models import Base

NS = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def cell_value(cell):
    if cell is None:
        return None
    if cell.get("t") == "inlineStr":
        return "".join(cell.itertext())
    value = cell.findtext("x:v", namespaces=NS)
    if cell.get("t") in ("str", "s") or value is None:
        return value
    return int(value) if "." not in value else float(value)


def contents(response):
    assert response.status_code == 200, (
        response.text[:200] if response.status_code != 200 else ""
    )
    assert response.headers["content-type"] == (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    archive = ZipFile(io.BytesIO(response.content))
    book = ET.fromstring(archive.read("xl/workbook.xml"))
    rels = {
        r.get("Id"): r.get("Target").lstrip("/")
        for r in ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
    }
    sheets = {}
    for sheet in book.find("x:sheets", NS):
        rid = sheet.get(
            "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
        )
        sheets[sheet.get("name")] = ET.fromstring(archive.read(rels[rid]))
    return archive, book, sheets


def values(sheet):
    return {
        c.get("r"): cell_value(c)
        for c in sheet.findall("x:sheetData/x:row/x:c", NS)
        if c.find("x:f", NS) is None
    }


def formula(sheet, address):
    return sheet.find(f".//x:c[@r='{address}']/x:f", NS).text


@pytest.fixture
def export_app(tmp_path):
    app = create_app(
        Settings(database_url=f"sqlite:///{tmp_path}/export.db", storage_dir=tmp_path)
    )
    engine = app.state.database.engine
    Base.metadata.create_all(engine)
    with TestClient(app) as client:
        yield client, engine


def seed(engine, *, transactions=4, accounts=2):
    now = datetime(2026, 12, 16, 13, 0, tzinfo=timezone.utc)
    data = {
        "companies": [
            {"id": "c1", "name": "Québec & associés", "currency": "CAD"},
            {"id": "c2", "name": "Archive", "currency": "USD", "archived": True},
        ],
        "accounts": [
            {
                "id": f"a{i}",
                "company_id": "c1" if i != 1 else "c2",
                "name": f"Compte {i}",
                "kind": "checking",
                "archived": i == 1,
            }
            for i in range(accounts)
        ],
        "imports": [
            {
                "id": "i1",
                "account_id": "a0",
                "filename": "relevé.csv",
                "file_hash": "abc",
                "storage_key": "statements/source.csv",
                "created_at": now,
            }
        ],
        "expense_categories": [{"id": "cat1", "name": "Loyer"}],
        "category_rules": [
            {
                "id": "rule1",
                "category_id": "cat1",
                "operator": "contains",
                "pattern": "loyer",
                "created_at": now,
            }
        ],
        "transactions": [
            {
                "id": f"t{i}",
                "account_id": "a0",
                "import_id": "i1",
                "date": date(2025 if i == 0 else 2026, 12, 31),
                "description": '=HYPERLINK("bad")' if i == 0 else "Achat < & >",
                "amount_cents": 12345,
                "bank_amount_cents": -12345,
                "kind": "income"
                if i == 0
                else "transfer"
                if i in (2, 3)
                else "expense",
                "category": "Loyer" if i == 1 else "",
                "notes": "Ligne 1\nLigne 2",
                "fingerprint": f"fp{i}",
                "raw_data": '["original", null, 0]',
            }
            for i in range(transactions)
        ],
        "documents": [
            {
                "id": "d1",
                "transaction_id": "t1",
                "filename": "reçu.pdf",
                "content_type": "application/pdf",
                "size": 42,
                "storage_key": "documents/recu.pdf",
                "created_at": now,
            }
        ],
        "transfer_links": [
            {
                "id": "link1",
                "outgoing_transaction_id": "t2",
                "incoming_transaction_id": "t3",
                "created_at": now,
            }
        ],
    }
    with engine.begin() as connection:
        for name, rows in data.items():
            # Insert separately so omitted SQLAlchemy defaults remain per row.
            for row in rows:
                connection.execute(Base.metadata.tables[name].insert(), row)
        connection.execute(
            text("CREATE TABLE alembic_version (version_num VARCHAR(32))")
        )
        connection.execute(text("INSERT INTO alembic_version VALUES ('test-revision')"))
    return data


def test_excel_uses_template_and_exports_every_table_without_mutating_db(export_app):
    client, engine = export_app
    seed(engine)
    response = client.get("/api/export/excel")
    archive, book, sheets = contents(response)
    assert "attachment;" in response.headers["content-disposition"]
    assert response.headers["cache-control"] == "no-store"
    assert len(sheets) == 15
    for name, table in Base.metadata.tables.items():
        header = sheets[f"D_{name}"].find("x:sheetData/x:row", NS)
        assert [cell_value(c) for c in header] == list(table.columns.keys())
        assert len(sheets[f"D_{name}"].findall("x:sheetData/x:row", NS)) > 1
    assert values(sheets["D_companies"])["A3"] == "c2"
    assert values(sheets["D_companies"])["E3"] == 1
    raw = values(sheets["D_transactions"])
    assert raw["D2"] == "2025-12-31"
    assert raw["E2"] == '=HYPERLINK("bad")'
    assert raw["F2"] == 12345
    assert raw["G2"] == -12345
    assert raw["K2"] == "Ligne 1\nLigne 2"
    assert raw["M2"] == '["original", null, 0]'
    assert sheets["D_transactions"].findall(".//x:f", NS) == []
    assert values(sheets["D_alembic_version"])["A2"] == "test-revision"
    assert values(sheets["Synthèse"])["C5"] == "c1"
    assert values(sheets["Synthèse"])["C6"] == "Toutes les dates"
    assert formula(sheets["Synthèse"], "C14").startswith("IF($J$5,SUM('Mensuel'!")
    assert book.find("x:calcPr", NS).get("fullCalcOnLoad") == "1"
    assert book.find("x:calcPr", NS).get("calcMode") == "auto"
    assert not any(
        c.find("x:v", NS) is not None
        for sheet in sheets.values()
        for c in sheet.findall(".//x:c", NS)
        if c.find("x:f", NS) is not None
    )
    assert "xl/drawings/charts/chart1.xml" in archive.namelist()
    with TEMPLATE.open("rb") as source, ZipFile(source) as template:
        for path in template.namelist():
            if (
                path.startswith(("xl/drawings/", "xl/theme/"))
                or path == "xl/styles.xml"
            ) and path != "xl/drawings/charts/chart1.xml":
                assert archive.read(path) == template.read(path)
    with engine.connect() as connection:
        assert connection.scalar(text("SELECT COUNT(*) FROM transactions")) == 4


def test_export_grows_both_presentations_and_summary_ranges(export_app):
    client, engine = export_app
    seed(engine, transactions=2001, accounts=201)
    archive, _, sheets = contents(client.get("/api/export/excel"))
    assert "INDEX(raw_transactions[id],2001)" in formula(sheets["Journal"], "B2007")
    assert '$B2007=""' in formula(sheets["Journal"], "C2007")
    assert "INDEX(raw_accounts[id],201)" in formula(sheets["Par compte"], "B207")
    assert "$K$2007" in formula(sheets["Mensuel"], "C8")
    assert "$K$2007" in formula(sheets["Par compte"], "G207")
    assert "G7:G207" in formula(sheets["Contrôles"], "C14")
    assert "<=2001" in formula(sheets["Synthèse"], "J5")
    assert "<=201" in formula(sheets["Synthèse"], "J5")
    tables = {
        ET.fromstring(archive.read(n)).get("name"): ET.fromstring(archive.read(n))
        for n in archive.namelist()
        if n.startswith("xl/tables/") and n.endswith(".xml")
    }
    assert tables["raw_transactions"].get("ref") == "A1:M2002"
    assert tables["vue_journal"].get("ref") == "B6:Q2007"
    assert tables["vue_journal"].find("x:autoFilter", NS).get("ref") == "B6:Q2007"
    assert tables["vue_comptes"].get("ref") == "B6:J207"
    assert values(sheets["Synthèse"])["C6"] == "Toutes les dates"


def exported_ids(sheet):
    return [
        cell_value(row.find("x:c", NS))
        for row in sheet.findall("x:sheetData/x:row", NS)[1:]
        if cell_value(row.find("x:c", NS)) is not None
    ]


def test_export_options_include_archived_companies_and_accounts(export_app):
    client, engine = export_app
    seed(engine)
    response = client.get("/api/export/options")
    assert response.status_code == 200
    assert {r["id"] for r in response.json()["companies"]} == {"c1", "c2"}
    assert {r["id"] for r in response.json()["accounts"]} == {"a0", "a1"}
    assert (
        next(r for r in response.json()["accounts"] if r["id"] == "a1")["archived"]
        is True
    )


def test_export_filters_company_accounts_period_and_related_tables(export_app):
    client, engine = export_app
    seed(engine)
    _, _, sheets = contents(
        client.get("/api/export/excel?company_id=c1&account_ids=a0&month=2026-12")
    )
    assert exported_ids(sheets["D_companies"]) == ["c1"]
    assert exported_ids(sheets["D_accounts"]) == ["a0"]
    assert exported_ids(sheets["D_transactions"]) == ["t1", "t2", "t3"]
    assert exported_ids(sheets["D_imports"]) == ["i1"]
    assert exported_ids(sheets["D_documents"]) == ["d1"]
    assert exported_ids(sheets["D_transfer_links"]) == ["link1"]
    assert values(sheets["Synthèse"])["C6"] == "2026-12-01 au 2026-12-31"
    assert values(sheets["Mensuel"])["B8"] == "décembre 2026"
    assert "C8:C8" in formula(sheets["Synthèse"], "C14")
    _, _, prior = contents(client.get("/api/export/excel?year=2025&company_id=c1"))
    assert exported_ids(prior["D_transactions"]) == ["t0"]
    assert exported_ids(prior["D_documents"]) == []
    assert exported_ids(prior["D_transfer_links"]) == []
    _, _, archive = contents(
        client.get("/api/export/excel?company_id=c2&account_ids=a1")
    )
    assert exported_ids(archive["D_companies"]) == ["c2"]
    assert exported_ids(archive["D_accounts"]) == ["a1"]
    assert exported_ids(archive["D_transactions"]) == []
    assert exported_ids(archive["D_imports"]) == []
    assert exported_ids(archive["D_documents"]) == []


def test_export_date_bounds_are_inclusive_and_months_span_years(export_app):
    client, engine = export_app
    seed(engine)
    with engine.begin() as connection:
        connection.execute(
            Base.metadata.tables["transactions"]
            .update()
            .where(Base.metadata.tables["transactions"].c.id == "t3")
            .values(date=date(2027, 1, 1))
        )
    archive, _, sheets = contents(
        client.get(
            "/api/export/excel?start_date=2025-12-31&end_date=2026-12-31&account_ids=a0"
        )
    )
    assert exported_ids(sheets["D_transactions"]) == ["t0", "t1", "t2"]
    assert exported_ids(sheets["D_companies"]) == ["c1"]
    assert (
        exported_ids(sheets["D_transfer_links"]) == []
    )  # Counterpart outside the period.
    assert values(sheets["Mensuel"])["B8"] == "décembre 2025"
    assert values(sheets["Mensuel"])["B20"] == "décembre 2026"
    assert values(sheets["Mensuel"])["B21"] == "Total de la période"
    assert "C8:C20" in formula(sheets["Synthèse"], "C14")
    assert "'Mensuel'!C21" in formula(sheets["Contrôles"], "C14")
    chart = archive.read("xl/drawings/charts/chart1.xml").decode()
    assert "'Mensuel'!$B$8:$B$20" in chart
    assert "'Mensuel'!$C$8:$C$20" in chart


@pytest.mark.parametrize(
    "query,status",
    [
        ("company_id=unknown", 404),
        ("account_ids=unknown", 404),
        ("company_id=c1&account_ids=a1", 422),
        ("account_ids=", 404),
        ("start_date=2026-01-01", 422),
        ("end_date=2026-01-01", 422),
        ("start_date=2026-02-01&end_date=2026-01-01", 422),
        ("month=2026-13", 422),
        ("month=bad", 422),
        ("month=2026-01&year=2026", 422),
        ("month=2026-01&start_date=2026-01-01&end_date=2026-01-31", 422),
    ],
)
def test_invalid_export_selection_is_rejected(export_app, query, status):
    client, engine = export_app
    seed(engine)
    assert client.get(f"/api/export/excel?{query}").status_code == status


def test_empty_export_and_invalid_selection(export_app):
    client, _ = export_app
    _, _, sheets = contents(client.get("/api/export/excel"))
    assert values(sheets["Synthèse"]).get("C5") in (None, "")
    assert client.get("/api/export/excel?company_id=unknown").status_code == 404
    assert client.get("/api/export/excel?year=9999").status_code == 422


def test_export_preserves_large_integers_as_text_and_rejects_schema_drift(export_app):
    client, engine = export_app
    seed(engine)
    with engine.begin() as connection:
        connection.execute(
            Base.metadata.tables["transactions"]
            .update()
            .values(amount_cents=9_223_372_036_854_775_000)
        )
    _, _, sheets = contents(client.get("/api/export/excel"))
    assert values(sheets["D_transactions"])["F2"] == "9223372036854775000"
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE future_table (id INTEGER PRIMARY KEY)"))
    response = client.get("/api/export/excel")
    assert response.status_code == 422
    assert "future_table" in response.json()["detail"]


@pytest.mark.parametrize("note", ["a" * 32768, "forbidden\x00character"])
def test_export_rejects_unrepresentable_text_instead_of_truncating(export_app, note):
    client, engine = export_app
    seed(engine)
    with engine.begin() as connection:
        connection.execute(
            Base.metadata.tables["companies"].update().values(notes=note)
        )
    response = client.get("/api/export/excel")
    assert response.status_code == 422
    assert "Excel" in response.json()["detail"]
