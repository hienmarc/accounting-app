import io
from datetime import date, datetime, timezone
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.config import Settings
from app.excel_export import TEMPLATE, fill_raw
from app.main import create_app
from app.models import Base
from app.repository import export_snapshot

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
    if response.headers["content-type"] == "application/zip":
        bundle = ZipFile(io.BytesIO(response.content))
        excel_files = [name for name in bundle.namelist() if name.endswith(".xlsx")]
        assert len(excel_files) == 1
        archive = ZipFile(io.BytesIO(bundle.read(excel_files[0])))
    else:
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


def replace_member(content, member_name, replace):
    source = ZipFile(io.BytesIO(content))
    output = io.BytesIO()
    with source, ZipFile(output, "w") as archive:
        for item in source.infolist():
            payload = source.read(item.filename)
            if item.filename == member_name:
                payload = replace(payload)
            archive.writestr(item, payload)
    return output.getvalue()


def replace_all_members(content, replace):
    source = ZipFile(io.BytesIO(content))
    output = io.BytesIO()
    with source, ZipFile(output, "w") as archive:
        for item in source.infolist():
            archive.writestr(item, replace(item.filename, source.read(item.filename)))
    return output.getvalue()


def test_export_snapshot_uses_model_column_order_for_migrated_tables():
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        connection.exec_driver_sql(
            """
            CREATE TABLE companies (
                id VARCHAR(36) PRIMARY KEY,
                name VARCHAR(160) NOT NULL,
                currency VARCHAR(3) NOT NULL,
                notes TEXT NOT NULL,
                archived BOOLEAN NOT NULL,
                icon VARCHAR(32) NOT NULL
            )
            """
        )
        connection.exec_driver_sql(
            "INSERT INTO companies VALUES "
            "('c1', 'Entreprise', 'CAD', '', 1, 'briefcase')"
        )

    company = export_snapshot(engine)["companies"]

    assert company["columns"] == [
        "id",
        "name",
        "currency",
        "notes",
        "icon",
        "archived",
    ]
    assert company["rows"][0]["icon"] == "briefcase"
    assert company["rows"][0]["archived"] is True
    engine.dispose()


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
    storage_path = Path(engine.url.database).parent / "documents/recu.pdf"
    storage_path.parent.mkdir(parents=True, exist_ok=True)
    storage_path.write_bytes(b"%PDF-1.7\nreceipt\n")
    return data


def test_excel_uses_template_and_exports_every_table_without_mutating_db(export_app):
    client, engine = export_app
    seed(engine)
    response = client.get("/api/export/excel")
    bundle = ZipFile(io.BytesIO(response.content))
    archive, book, sheets = contents(response)
    excel_member = next(name for name in bundle.namelist() if name.endswith(".xlsx"))
    assert "attachment;" in response.headers["content-disposition"]
    assert response.headers["content-disposition"].endswith(".zip\"")
    assert response.headers["cache-control"] == "no-store"
    assert len(sheets) == 16
    assert bundle.namelist() == [excel_member, "justificatifs/00001_reçu.pdf"]
    assert bundle.read("justificatifs/00001_reçu.pdf") == b"%PDF-1.7\nreceipt\n"
    for name, table in Base.metadata.tables.items():
        header = sheets[f"D_{name}"].find("x:sheetData/x:row", NS)
        assert [cell_value(c) for c in header] == list(table.columns.keys())
        assert len(sheets[f"D_{name}"].findall("x:sheetData/x:row", NS)) > 1
    assert values(sheets["D_companies"])["A3"] == "c2"
    assert values(sheets["D_companies"])["E3"] == "building"
    assert values(sheets["D_companies"])["F3"] == 1
    raw = values(sheets["D_transactions"])
    assert raw["D2"] == "2025-12-31"
    assert raw["E2"] == '=HYPERLINK("bad")'
    assert raw["F2"] == 12345
    assert raw["G2"] == -12345
    assert raw["K2"] == "Ligne 1\nLigne 2"
    assert raw["M2"] == '["original", null, 0]'
    assert sheets["D_transactions"].findall(".//x:f", NS) == []
    assert values(sheets["D_alembic_version"])["A2"] == "test-revision"
    assert values(sheets["D_supporting_documents"])["A2"] == "reçu.pdf"
    assert (
        values(sheets["D_supporting_documents"])["B2"]
        == "justificatifs/00001_reçu.pdf"
    )
    assert values(sheets["D_supporting_documents"])["C2"] == "t1"
    journal_document_formula = formula(sheets["Journal"], "M8")
    assert "HYPERLINK" in journal_document_formula
    assert "raw_supporting_documents[relative_path]" in journal_document_formula
    assert 'CELL("filename",A8)' in journal_document_formula
    assert 'INFO("system")="pcdos"' in journal_document_formula
    assert '"file:///Volumes/"' in journal_document_formula
    assert "CHAR(92)" in journal_document_formula
    assert '"%20"' in journal_document_formula
    assert "MATCH(B8,raw_supporting_documents[transaction_id],0)" in (
        journal_document_formula
    )
    assert values(sheets["Synthèse"])["C5"] == "c2"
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


def test_export_bundles_duplicate_document_names_at_unique_relative_paths(export_app):
    client, engine = export_app
    seed(engine)
    with engine.begin() as connection:
        connection.execute(
            Base.metadata.tables["documents"].insert(),
            {
                "id": "d2",
                "transaction_id": "t1",
                "filename": "reçu.pdf",
                "content_type": "application/pdf",
                "size": 42,
                "storage_key": "documents/recu-2.pdf",
                "created_at": datetime(2026, 12, 16, 13, 0, tzinfo=timezone.utc),
            },
        )
    second_document = Path(engine.url.database).parent / "documents/recu-2.pdf"
    second_document.write_bytes(b"%PDF-1.7\nsecond receipt\n")

    response = client.get("/api/export/excel")
    bundle = ZipFile(io.BytesIO(response.content))
    _, _, sheets = contents(response)

    assert "justificatifs/00001_reçu.pdf" in bundle.namelist()
    assert "justificatifs/00002_reçu.pdf" in bundle.namelist()
    manifest = sheets["D_supporting_documents"]
    assert values(manifest)["B2"] == "justificatifs/00001_reçu.pdf"
    assert values(manifest)["B3"] == "justificatifs/00002_reçu.pdf"


def test_export_reports_missing_selected_document(export_app):
    client, engine = export_app
    seed(engine)
    (Path(engine.url.database).parent / "documents/recu.pdf").unlink()

    response = client.get("/api/export/excel")

    assert response.status_code == 404
    assert response.json()["detail"] == "Une pièce justificative est absente du stockage."


def test_excel_only_filters_without_requiring_document_files(export_app):
    client, engine = export_app
    seed(engine)
    (Path(engine.url.database).parent / "documents/recu.pdf").unlink()
    response = client.get("/api/export/excel?format=xlsx&account_ids=a0&month=2026-12")
    _, _, sheets = contents(response)
    assert response.headers["content-disposition"].endswith('.xlsx"')
    assert exported_ids(sheets["D_transactions"]) == ["t1", "t2", "t3"]
    assert values(sheets["D_supporting_documents"])["A2"] == "reçu.pdf"
    assert not values(sheets["D_supporting_documents"]).get("B2")
    assert "COUNTIFS" in formula(sheets["Journal"], "M8")
    assert "HYPERLINK" not in formula(sheets["Journal"], "M8")
    assert client.get("/api/export/excel?format=pdf").status_code == 422


def test_fill_raw_resolves_shared_string_headers():
    sheet = ET.fromstring(
        f'<worksheet xmlns="{NS["x"]}"><sheetData><row r="1">'
        '<c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>'
    )
    table = ET.fromstring(
        f'<table xmlns="{NS["x"]}" ref="A1:A1">'
        '<autoFilter ref="A1:A1"/></table>'
    )
    fill_raw(
        sheet,
        table,
        {"columns": ["name"], "rows": []},
        "test",
        ("name",),
    )
    assert table.get("ref") == "A1:A2"


def test_custom_excel_template_upload_validation_and_export(export_app):
    client, engine = export_app
    seed(engine)
    starter = client.get("/api/export/templates/starter")
    _, starter_book, starter_sheets = contents(starter)
    assert set(starter_sheets) == {
        "D_companies",
        "D_accounts",
        "D_imports",
        "D_transactions",
        "D_documents",
        "D_transfer_links",
        "D_expense_categories",
        "D_category_rules",
        "D_alembic_version",
        "D_supporting_documents",
    }
    assert all(
        sheet.get("state") is None
        for sheet in starter_book.find("x:sheets", NS)
    )
    with ZipFile(io.BytesIO(starter.content)) as archive:
        assert len(
            [
                name
                for name in archive.namelist()
                if name.startswith("xl/worksheets/sheet") and name.endswith(".xml")
            ]
        ) == len(starter_sheets)

    def rename_data_sheet(xml):
        workbook = ET.fromstring(xml)
        next(
            sheet
            for sheet in workbook.find("x:sheets", NS)
            if sheet.get("name") == "D_documents"
        ).set("name", "D_wrong")
        return ET.tostring(workbook, encoding="utf-8", xml_declaration=True)

    invalid = replace_member(
        starter.content, "xl/workbook.xml", rename_data_sheet
    )
    rejected = client.post(
        "/api/export/templates",
        files={"file": ("invalide.xlsx", invalid, "application/octet-stream")},
    )
    assert rejected.status_code == 422
    assert "D_documents" in rejected.json()["detail"]

    wrong_columns = replace_all_members(
        starter.content,
        lambda name, payload: payload.replace(b"description", b"details")
        if name.endswith(".xml")
        else payload,
    )
    rejected = client.post(
        "/api/export/templates",
        files={"file": ("colonnes.xlsx", wrong_columns, "application/octet-stream")},
    )
    assert rejected.status_code == 422
    assert "D_transactions" in rejected.json()["detail"]
    assert client.get("/api/export/templates").json()["templates"] == []

    uploaded = client.post(
        "/api/export/templates",
        files={
            "file": (
                "Mon modèle.xlsx",
                starter.content,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert uploaded.status_code == 201
    template = uploaded.json()
    assert template["name"] == "Mon modèle.xlsx"
    library = client.get("/api/export/templates").json()
    assert [item["id"] for item in library["templates"]] == [template["id"]]
    assert library["data_sheets"][0] == {
        "sheet_name": "D_companies",
        "table_name": "raw_companies",
        "columns": ["id", "name", "currency", "notes", "icon", "archived"],
    }

    response = client.get(f"/api/export/excel?template_id={template['id']}")
    _, _, exported_sheets = contents(response)
    standalone = client.get(f"/api/export/excel?template_id={template['id']}&format=xlsx")
    assert standalone.headers["content-disposition"].endswith('.xlsx"')
    assert set(contents(standalone)[2]) == set(starter_sheets)
    assert set(exported_sheets) == set(starter_sheets)
    assert values(exported_sheets["D_transactions"])["A2"] == "t0"
    assert client.get(f"/api/export/templates/{template['id']}/file").status_code == 200
    assert client.delete(f"/api/export/templates/{template['id']}").status_code == 204
    assert client.get(f"/api/export/excel?template_id={template['id']}").status_code == 404

    with TEMPLATE.open("rb") as stream:
        uploaded_full = client.post(
            "/api/export/templates",
            files={"file": ("personnalisé.xlsx", stream.read())},
        )
    assert uploaded_full.status_code == 201
    response = client.get(
        f"/api/export/excel?template_id={uploaded_full.json()['id']}"
    )
    _, _, full_sheets = contents(response)
    assert "Synthèse" in full_sheets
    assert "D_transactions" in full_sheets
    assert values(full_sheets["D_transactions"])["A2"] == "t0"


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


def test_export_options_include_all_companies_and_accounts(export_app):
    client, engine = export_app
    seed(engine)
    response = client.get("/api/export/options")
    assert response.status_code == 200
    assert {r["id"] for r in response.json()["companies"]} == {"c1", "c2"}
    assert {r["id"] for r in response.json()["accounts"]} == {"a0", "a1"}
    assert all("archived" not in row for row in response.json()["companies"])
    assert all("archived" not in row for row in response.json()["accounts"])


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
    assert exported_ids(prior["D_supporting_documents"]) == []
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
