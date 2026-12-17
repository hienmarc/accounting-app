import csv
import io

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app.config import Settings
from app.csv_import import ImportError, parse_csv
from app.main import create_app
from app.models import Account, Base, Company


@pytest.fixture
def setup(tmp_path):
    settings = Settings(
        database_url=f"sqlite:///{tmp_path}/test.db", storage_dir=tmp_path / "files"
    )
    app = create_app(settings)
    Base.metadata.create_all(app.state.database.engine)
    with TestClient(app) as client:
        company = client.post("/api/companies", json={"name": "Atelier Test"}).json()
        account = client.post(
            f"/api/companies/{company['id']}/accounts",
            json={"name": "Visa affaires", "kind": "credit_card"},
        ).json()
        for name in ("Télécom", "Fournitures"):
            client.post("/api/categories", json={"name": name})
        yield client, company, account, settings


def card_csv():
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([])
    for card, date, label, amount in [
        ("VISA 8000", "2025/12/02", "PAIEMENT CAISSE", "-84.56"),
        ("VISA 8035", "2025/12/19", "FOURNISSEUR MONTREAL", "45.99"),
        ("VISA 8035", "2025/12/29", "FOURNISSEUR MONTREAL", "38.57"),
    ]:
        row = [""] * 14
        row[0], row[3], row[4], row[5] = card, date, "1", label
        row[12 if amount.startswith("-") else 11] = amount
        writer.writerow(row)
    return out.getvalue().encode()


def upload(client, account, content=None, filename="releve.csv"):
    return client.post(
        f"/api/accounts/{account['id']}/imports?allow_uncategorized=true",
        files={"file": (filename, content or card_csv(), "text/csv")},
    )


def test_import_preview_dashboard_duplicate_and_company_isolation(setup):
    c, company, account, _ = setup
    preview = c.post(
        f"/api/accounts/{account['id']}/imports/preview",
        files={"file": ("releve.csv", card_csv())},
    )
    assert preview.status_code == 200
    assert len(preview.json()["cards"]) == 2
    assert c.get(f"/api/accounts/{account['id']}/transactions").json() == []
    result = upload(c, account)
    assert result.status_code == 201, result.text
    assert result.json()["transaction_count"] == 3
    dashboard = c.get(f"/api/companies/{company['id']}/dashboard?month=2025-12").json()
    assert dashboard["expense_cents"] == 8456
    assert dashboard["income_cents"] == 0  # Payment does not become revenue.
    assert dashboard["missing_documents"] == 2
    assert upload(c, account).status_code == 409
    assert (
        c.get(f"/api/companies/{company['id']}/dashboard?month=2026-01").json()[
            "transaction_count"
        ]
        == 0
    )
    second = c.post("/api/companies", json={"name": "Autre entreprise"}).json()
    assert (
        c.get(f"/api/companies/{second['id']}/dashboard?month=2025-12").json()[
            "transaction_count"
        ]
        == 0
    )
    assert (
        c.get(f"/api/accounts/{account['id']}/transactions?month=2025-99").status_code
        == 422
    )


def test_company_icon_can_be_selected_and_updated(setup):
    client, company, _, _ = setup
    assert company["icon"] == "building"

    created = client.post(
        "/api/companies", json={"name": "Boutique Test", "icon": "factory"}
    )
    assert created.status_code == 201
    assert created.json()["icon"] == "factory"

    updated = client.put(
        f"/api/companies/{company['id']}",
        json={"name": company["name"], "icon": "store"},
    )
    assert updated.status_code == 200
    assert updated.json()["icon"] == "store"
    assert client.get(f"/api/companies/{company['id']}").json()["icon"] == "store"

    renamed = client.put(
        f"/api/companies/{company['id']}", json={"name": "Atelier renommé"}
    )
    assert renamed.status_code == 200
    assert renamed.json()["icon"] == "store"
    assert (
        client.put(
            f"/api/companies/{company['id']}",
            json={"name": "Atelier", "icon": "unknown"},
        ).status_code
        == 422
    )


def test_documents_multiple_path_rename_persistence_and_undo(setup):
    c, company, account, settings = setup
    batch = upload(c, account).json()
    t = next(
        t
        for t in c.get(f"/api/accounts/{account['id']}/transactions").json()
        if t["kind"] == "expense"
    )
    content = b"%PDF-1.4\n% test receipt\n%%EOF"
    docs = []
    for name in ("../../recu.pdf", "facture.pdf"):
        r = c.post(
            f"/api/transactions/{t['id']}/documents",
            files={"file": (name, content, "application/pdf")},
        )
        assert r.status_code == 201, r.text
        docs.append(r.json())
    path = (
        settings.storage_dir
        / f"documents/entreprise_{company['id']}/compte_{account['id']}/transaction_{t['id']}"
    )
    assert len(list(path.glob("*.pdf"))) == 2
    assert docs[0]["filename"] == "recu.pdf"
    assert (
        c.post(
            f"/api/transactions/{t['id']}/documents",
            files={"file": ("evil.pdf", b"<script>bad</script>")},
        ).status_code
        == 422
    )
    assert c.get(f"/api/documents/{docs[0]['id']}/file").content == content
    assert c.delete(f"/api/imports/{batch['id']}").status_code == 409
    assert (
        c.put(f"/api/companies/{company['id']}", json={"name": "Renommée"}).status_code
        == 200
    )
    assert c.get(f"/api/documents/{docs[0]['id']}/file").content == content
    # New engine/app on the same database and storage preserves transactions and documents.
    with TestClient(create_app(settings)) as restarted:
        assert (
            len(restarted.get(f"/api/transactions/{t['id']}").json()["documents"]) == 2
        )
    for d in docs:
        assert c.delete(f"/api/documents/{d['id']}").status_code == 204
    assert c.delete(f"/api/imports/{batch['id']}").status_code == 204
    assert c.get(f"/api/accounts/{account['id']}/transactions").json() == []
    assert upload(c, account).status_code == 201


def test_delete_company_removes_related_records_and_files(setup):
    c, company, account, settings = setup
    upload(c, account)
    transaction = c.get(f"/api/accounts/{account['id']}/transactions").json()[0]
    document = c.post(
        f"/api/transactions/{transaction['id']}/documents",
        files={
            "file": (
                "recu.pdf",
                b"%PDF-1.4\n% test receipt\n%%EOF",
                "application/pdf",
            )
        },
    )
    assert document.status_code == 201

    other_company = c.post(
        "/api/companies", json={"name": "Entreprise conservée"}
    ).json()
    response = c.delete(f"/api/companies/{company['id']}")

    assert response.status_code == 204
    assert c.get("/api/companies").json() == [other_company]
    assert c.get(f"/api/companies/{company['id']}").status_code == 404
    assert c.get(f"/api/accounts/{account['id']}").status_code == 404
    assert not list((settings.storage_dir / "statements").rglob("*.csv"))
    assert not list((settings.storage_dir / "documents").rglob("*.pdf"))
    assert c.delete(f"/api/companies/{company['id']}").status_code == 404


def test_checking_csv_and_atomic_rejection(setup):
    c, company, _, _ = setup
    a = c.post(
        f"/api/companies/{company['id']}/accounts",
        json={"name": "Chèques", "kind": "checking"},
    ).json()
    invalid = (
        b"date,description,montant\n2025-12-01,Vente,100.10\ninvalid,Erreur,3.00\n"
    )
    assert upload(c, a, invalid).status_code == 422
    assert c.get(f"/api/accounts/{a['id']}/transactions").json() == []
    valid = b"date;description;debit;credit\n2025-12-01;Vente;;100,10\n2025-12-02;Loyer;20,00;\n"
    assert upload(c, a, valid).status_code == 201
    d = c.get(f"/api/companies/{company['id']}/dashboard?month=2025-12").json()
    assert (d["income_cents"], d["expense_cents"], d["net_cents"]) == (
        10010,
        2000,
        8010,
    )
    assert (
        c.put(
            f"/api/accounts/{a['id']}", json={"name": "Carte", "kind": "credit_card"}
        ).status_code
        == 409
    )
    assert (
        c.put(
            f"/api/companies/{company['id']}",
            json={"name": "Entreprise", "currency": "USD"},
        ).status_code
        == 409
    )


def test_duplicate_candidates_preserved_only_after_confirmation(setup):
    c, _, a, _ = setup
    assert upload(c, a).status_code == 201
    content = card_csv() + b"\n"  # Different file, same transactions.
    p = c.post(
        f"/api/accounts/{a['id']}/imports/preview",
        files={"file": ("autre.csv", content)},
    ).json()
    assert not p["already_imported"]
    assert all(t["possible_duplicate"] for t in p["transactions"])
    assert upload(c, a, content).status_code == 409
    response = c.post(
        f"/api/accounts/{a['id']}/imports?allow_possible_duplicates=true&allow_uncategorized=true",
        files={"file": ("autre.csv", content)},
    )
    assert response.status_code == 201
    assert len(c.get(f"/api/accounts/{a['id']}/transactions").json()) == 6


def test_category_export_and_legacy_archive_flags_are_ignored(setup):
    c, company, a, _ = setup
    upload(c, a)
    t = c.get(f"/api/accounts/{a['id']}/transactions").json()[0]
    assert (
        c.put(
            f"/api/transactions/{t['id']}",
            json={
                "kind": "expense",
                "category": "Télécom",
                "notes": '=HYPERLINK("bad")',
            },
        ).status_code
        == 200
    )
    exported = c.get(f"/api/accounts/{a['id']}/export?month=2025-12")
    assert exported.status_code == 200
    assert "Télécom" in exported.text
    assert "'=HYPERLINK" in exported.text
    with c.app.state.database.engine.begin() as connection:
        connection.execute(
            update(Company).where(Company.id == company["id"]).values(archived=True)
        )
        connection.execute(
            update(Account).where(Account.id == a["id"]).values(archived=True)
        )
    assert "archived" not in c.get(f"/api/companies/{company['id']}").json()
    assert "archived" not in c.get(f"/api/accounts/{a['id']}").json()
    preview = c.post(
        f"/api/accounts/{a['id']}/imports/preview",
        files={"file": ("releve.csv", card_csv())},
    )
    assert preview.status_code == 200
    assert len(c.get(f"/api/accounts/{a['id']}/transactions").json()) == 3


@pytest.mark.parametrize("amount", ["NaN", "Infinity", "0.001", "99999999999999"])
def test_invalid_amounts(amount):
    with pytest.raises(ImportError):
        parse_csv(
            f"date,description,montant\n2025-12-01,Test,{amount}".encode(), "checking"
        )


def test_legacy_signed_card_column():
    row = [""] * 14
    row[0], row[3], row[5], row[12] = "VISA 1234", "2025/12/01", "ACHAT", "12.34"
    parsed = parse_csv((",".join(row)).encode(), "credit_card")
    assert parsed[0].kind == "expense"
    assert parsed[0].amount_cents == 1234


def test_missing_amount_is_not_silently_zero():
    with pytest.raises(ImportError, match="Montant manquant"):
        parse_csv(b"date,description,montant\n2025-12-01,Test,", "checking")


def checking_statement():
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([])
    writer.writerow([])
    entries = [
        ("EOP", "2026/11/05", "Transfert de fonds recu /CLIENT/", "", "6013.05"),
        (
            "EOP",
            "2026/11/05",
            "Paiement facture - AccesD Internet /VISA DESJARDINS QC",
            "38.58",
            "",
        ),
        ("EOP", "2026/11/05", "Virement - AccesD Internet /a ET 1", "7400.00", ""),
        (
            "EOP",
            "2026/11/05",
            "Paiement facture - AccesD Internet /VISA DESJARDINS QC",
            "38.69",
            "",
        ),
        ("EOP", "2026/11/30", "Frais fixes d'utilisation", "5.95", ""),
        ("ET1", "2026/11/05", "Virement - AccesD Internet /de EOP", "", "7400.00"),
        ("ET1", "2026/11/30", "Interet sur ET", "", "80.20"),
        ("ET1", "2026/11/30", "Boni", "", "9.65"),
    ]
    for index, (source, date, description, debit, credit) in enumerate(entries, 1):
        row = [""] * 14
        row[0:6] = [
            "Entreprise fictive",
            "1234567",
            source,
            date,
            str(index),
            description,
        ]
        row[7], row[8], row[13] = debit, credit, "999999.99"
        writer.writerow(row)
    return out.getvalue().encode("utf-8-sig")


def test_checking_statement_subaccounts_and_totals(setup):
    client, company, card, _ = setup
    content = checking_statement()
    eop = client.post(
        f"/api/companies/{company['id']}/accounts",
        json={"name": "EOP", "kind": "checking"},
    ).json()
    et = client.post(
        f"/api/companies/{company['id']}/accounts",
        json={"name": "ET1", "kind": "checking"},
    ).json()
    preview = client.post(
        f"/api/accounts/{eop['id']}/imports/preview",
        files={"file": ("cheques.csv", content)},
    )
    assert preview.status_code == 200, preview.text
    data = preview.json()
    assert data["cards"] == []
    assert data["source_accounts"] == ["1234567 / EOP", "1234567 / ET1"]
    assert len(data["transactions"]) == 8
    assert upload(client, eop, content).status_code == 422
    assert upload(client, card, content).status_code == 422
    assert (
        client.post(
            f"/api/accounts/{eop['id']}/imports",
            params={"source_account": "inconnu"},
            files={"file": ("cheques.csv", content)},
        ).status_code
        == 422
    )
    assert client.get(f"/api/accounts/{eop['id']}/transactions").json() == []
    for account, source, count in [(eop, "EOP", 5), (et, "ET1", 3)]:
        imported = client.post(
            f"/api/accounts/{account['id']}/imports?allow_uncategorized=true",
            params={
                "source_account": f"1234567 / {source}",
                "allow_uncategorized": True,
            },
            files={"file": ("cheques.csv", content)},
        )
        assert imported.status_code == 201, imported.text
        assert imported.json()["transaction_count"] == count
        transactions = client.get(f"/api/accounts/{account['id']}/transactions").json()
        assert all(t["card_label"] == f"1234567 / {source}" for t in transactions)
        assert all(t["amount_cents"] != 99999999 for t in transactions)
    d = client.get(f"/api/companies/{company['id']}/dashboard?month=2026-11").json()
    assert (
        d["transaction_count"],
        d["income_cents"],
        d["expense_cents"],
        d["net_cents"],
    ) == (8, 610290, 595, 609695)
    assert upload(client, eop, content).status_code == 409


def test_checking_statement_invalid_debit_credit_and_single_source():
    rows = list(csv.reader(io.StringIO(checking_statement().decode("utf-8-sig"))))
    single = io.StringIO()
    csv.writer(single).writerows(rows[:7])
    parsed = parse_csv(single.getvalue().encode(), "checking")
    assert len(parsed) == 5
    rows[2][7] = "1.00"  # Both debit and credit on the same line.
    invalid = io.StringIO()
    csv.writer(invalid).writerows(rows)
    with pytest.raises(ImportError, match="Débit/crédit invalides"):
        parse_csv(invalid.getvalue().encode(), "checking")


def test_dashboard_date_range_all_months_and_receipts(setup):
    c, company, _, _ = setup
    account = c.post(
        f"/api/companies/{company['id']}/accounts",
        json={"name": "Dates", "kind": "checking"},
    ).json()
    content = b"date,description,montant\n2025-12-31,Depense debut,-10\n2026-01-01,Revenu,20\n2026-01-31,Depense fin,-30\n2026-02-01,Hors plage,40\n"
    assert upload(c, account, content).status_code == 201
    url = f"/api/companies/{company['id']}/dashboard"
    all_months = c.get(url).json()
    assert (
        all_months["income_cents"],
        all_months["expense_cents"],
        all_months["transaction_count"],
    ) == (6000, 4000, 4)
    params = {"start_date": "2025-12-31", "end_date": "2026-01-31"}
    result = c.get(url, params=params).json()
    assert (
        result["income_cents"],
        result["expense_cents"],
        result["transaction_count"],
    ) == (2000, 4000, 3)
    assert len(result["transactions"]) == 3
    assert {t["kind"] for t in result["transactions"]} == {"income", "expense"}
    assert len(result["expenses"]) == 2
    assert result["missing_documents"] == 2
    expense = next(t for t in result["expenses"] if t["date"] == "2026-01-31")
    assert (
        c.post(
            f"/api/transactions/{expense['id']}/documents",
            files={"file": ("recu.pdf", b"%PDF-1.4\n%%EOF")},
        ).status_code
        == 201
    )
    refreshed = c.get(url, params=params).json()
    assert refreshed["missing_documents"] == 1
    assert (
        next(t for t in refreshed["expenses"] if t["id"] == expense["id"])[
            "document_count"
        ]
        == 1
    )
    single = c.get(
        url, params={"start_date": "2026-01-31", "end_date": "2026-01-31"}
    ).json()
    assert single["transaction_count"] == 1
    monthly = c.get(url, params={"month": "2026-01"}).json()
    assert (monthly["income_cents"], monthly["expense_cents"]) == (2000, 3000)
    for invalid in [
        {"start_date": "2026-02-01", "end_date": "2026-01-01"},
        {"start_date": "2026-01-01"},
        {"end_date": "2026-01-31"},
        {"start_date": "invalide", "end_date": "2026-01-31"},
        {"month": "2026-01", **params},
        {"start_date": "9999-12-31", "end_date": "9999-12-31"},
    ]:
        assert c.get(url, params=invalid).status_code == 422


def test_pair_checking_payment_and_credit_card_payment(setup):
    c, company, card, _ = setup
    checking = c.post(
        f"/api/companies/{company['id']}/accounts",
        json={"name": "Chèques", "kind": "checking"},
    ).json()
    content = b"date,description,montant\n2025-12-01,Paiement facture /VISA,-84.56\n"
    checking_batch = upload(c, checking, content).json()
    upload(c, card)
    outgoing = c.get(f"/api/accounts/{checking['id']}/transactions").json()[0]
    incoming = next(
        t
        for t in c.get(f"/api/accounts/{card['id']}/transactions").json()
        if t["kind"] == "transfer"
    )
    assert outgoing["bank_amount_cents"] < 0 and incoming["bank_amount_cents"] < 0
    url = f"/api/transactions/{outgoing['id']}/transfer"
    suggestions = c.get(url).json()
    assert suggestions["direction"] == "outgoing"
    assert [e["transaction"]["id"] for e in suggestions["candidates"]] == [
        incoming["id"]
    ]
    assert (
        c.get(f"/api/transactions/{incoming['id']}/transfer").json()["direction"]
        == "incoming"
    )
    result = c.post(url, json={"counterpart_id": incoming["id"]})
    assert result.status_code == 201, result.text
    assert result.json()["outgoing_transaction_id"] == outgoing["id"]
    assert result.json()["incoming_transaction_id"] == incoming["id"]
    assert c.get(url).json()["linked"]["transaction"]["id"] == incoming["id"]
    reverse = c.get(f"/api/transactions/{incoming['id']}/transfer").json()
    assert reverse["linked"]["transaction"]["id"] == outgoing["id"]
    assert reverse["candidates"] == []
    assert c.post(url, json={"counterpart_id": incoming["id"]}).status_code == 422
    assert (
        c.put(
            f"/api/transactions/{outgoing['id']}", json={"kind": "expense"}
        ).status_code
        == 409
    )
    assert c.delete(f"/api/imports/{checking_batch['id']}").status_code == 409
    d = c.get(f"/api/companies/{company['id']}/dashboard").json()
    assert (d["transaction_count"], d["expense_cents"], d["income_cents"]) == (
        4,
        8456,
        0,
    )
    assert c.delete(f"/api/transactions/{incoming['id']}/transfer").status_code == 204
    assert c.get(url).json()["linked"] is None
    assert c.get(f"/api/transactions/{incoming['id']}").status_code == 200
    assert c.delete(f"/api/imports/{checking_batch['id']}").status_code == 204


def test_transfer_pair_rejects_invalid_counterpart(setup):
    c, company, card, _ = setup
    upload(c, card)
    rows = c.get(f"/api/accounts/{card['id']}/transactions").json()
    first = next(t for t in rows if t["kind"] == "transfer")
    expense = next(t for t in rows if t["kind"] == "expense")
    url = f"/api/transactions/{first['id']}/transfer"
    assert c.post(url, json={"counterpart_id": first["id"]}).status_code == 422
    assert c.post(url, json={"counterpart_id": expense["id"]}).status_code == 422
    assert c.post(url, json={"counterpart_id": "unknown"}).status_code == 404
    cases = [
        (company["id"], "Virement sortant", "-84.55"),  # Unequal amounts.
        (
            company["id"],
            "Virement entrant",
            "84.56",
        ),  # Same incoming direction as card payment.
        (
            c.post("/api/companies", json={"name": "Autre société"}).json()["id"],
            "Virement sortant",
            "-84.56",
        ),
    ]
    for company_id, description, amount in cases:
        account = c.post(
            f"/api/companies/{company_id}/accounts",
            json={"name": "Test", "kind": "checking"},
        ).json()
        upload(
            c,
            account,
            f"date,description,montant\n2025-12-02,{description},{amount}\n".encode(),
        )
        candidate = c.get(f"/api/accounts/{account['id']}/transactions").json()[0]
        assert c.post(url, json={"counterpart_id": candidate["id"]}).status_code == 422
    assert c.get(url).json()["candidates"] == []


def test_dashboard_charts_follow_period_categories_and_ignore_transfers(setup):
    c, company, card, _ = setup
    upload(c, card)
    url = f"/api/companies/{company['id']}/dashboard"
    monthly = c.get(url, params={"month": "2025-12"}).json()
    charts = monthly["charts"]
    assert charts["granularity"] == "day"
    assert len(charts["timeline"]) == 31
    assert charts["timeline"][0] == {
        "date": "2025-12-01",
        "income_cents": 0,
        "expense_cents": 0,
    }
    assert sum(t["income_cents"] for t in charts["timeline"]) == 0
    assert sum(t["expense_cents"] for t in charts["timeline"]) == 8456
    assert charts["categories"] == [
        {"category": "Sans catégorie", "amount_cents": 8456}
    ]
    expense = next(t for t in monthly["expenses"] if t["amount_cents"] == 4599)
    assert (
        c.put(
            f"/api/transactions/{expense['id']}",
            json={"kind": "expense", "category": " Télécom "},
        ).status_code
        == 200
    )
    updated = c.get(url).json()
    assert updated["charts"]["granularity"] == "month"
    assert updated["charts"]["timeline"] == [
        {"date": "2025-12-01", "income_cents": 0, "expense_cents": 8456}
    ]
    assert updated["charts"]["categories"] == [
        {"category": "Télécom", "amount_cents": 4599},
        {"category": "Sans catégorie", "amount_cents": 3857},
    ]
    single = c.get(
        url, params={"start_date": "2025-12-19", "end_date": "2025-12-19"}
    ).json()["charts"]
    assert single["timeline"] == [
        {"date": "2025-12-19", "income_cents": 0, "expense_cents": 4599}
    ]
    assert c.get(url, params={"month": "2026-01"}).json()["charts"]["timeline"] == []
    assert (
        c.put(
            f"/api/transactions/{expense['id']}", json={"kind": "transfer"}
        ).status_code
        == 200
    )
    reclassified = c.get(url).json()
    assert reclassified["expense_cents"] == 3857
    assert sum(t["expense_cents"] for t in reclassified["charts"]["timeline"]) == 3857


def test_chart_monthly_gaps_and_year_transition(setup):
    c, company, _, _ = setup
    a = c.post(
        f"/api/companies/{company['id']}/accounts",
        json={"name": "Chèques graphiques", "kind": "checking"},
    ).json()
    content = b"date,description,montant\n2025-12-31,Vente,100\n2026-02-01,Achat,-30\n"
    assert upload(c, a, content).status_code == 201
    charts = c.get(f"/api/companies/{company['id']}/dashboard").json()["charts"]
    assert charts["timeline"] == [
        {"date": "2025-12-01", "income_cents": 10000, "expense_cents": 0},
        {"date": "2026-01-01", "income_cents": 0, "expense_cents": 0},
        {"date": "2026-02-01", "income_cents": 0, "expense_cents": 3000},
    ]
