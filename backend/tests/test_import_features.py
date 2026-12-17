import json

import pytest
from test_workflow import card_csv, checking_statement
from test_workflow import setup as setup

from app.category_rules import rule_matches
from app.storage import LocalStorage


def post_bulk(c, company, content, sources, **kwargs):
    return c.post(
        f"/api/companies/{company['id']}/imports",
        params=kwargs,
        files={"file": ("releve.csv", content)},
        data={"source_identifiers": json.dumps(sources)},
    )


def test_identifiers_and_multi_account_import(setup):
    c, company, _, _ = setup
    accounts = []
    for source in ("EOP", "ET1"):
        response = c.post(
            f"/api/companies/{company['id']}/accounts",
            json={
                "name": source,
                "kind": "checking",
                "identifiers": f"1234567-{source.lower()}",
            },
        )
        assert response.status_code == 201, response.text
        assert response.json()["identifiers"] == f"1234567-{source}"
        accounts.append(response.json())
    assert (
        c.post(
            f"/api/companies/{company['id']}/accounts",
            json={"name": "Doublon", "kind": "checking", "identifiers": "1234567-EOP"},
        ).status_code
        == 409
    )
    assert (
        c.post(
            f"/api/companies/{company['id']}/accounts",
            json={
                "name": "Invalide",
                "kind": "checking",
                "identifiers": "1234567 / EOP",
            },
        ).status_code
        == 422
    )
    assert (
        c.post(
            f"/api/companies/{company['id']}/accounts",
            json={
                "name": "Invalide",
                "kind": "credit_card",
                "identifiers": "VISA 1234",
            },
        ).status_code
        == 422
    )
    content = checking_statement()
    preview = c.post(
        f"/api/companies/{company['id']}/imports/preview",
        files={"file": ("releve.csv", content)},
    ).json()
    assert [g["source_identifier"] for g in preview["groups"]] == [
        "1234567-EOP",
        "1234567-ET1",
    ]
    assert all(g["status"] == "ready" for g in preview["groups"])
    assert [g["account"]["id"] for g in preview["groups"]] == [
        a["id"] for a in accounts
    ]
    sources = [g["source_identifier"] for g in preview["groups"]]
    blocked = post_bulk(c, company, content, sources)
    assert blocked.status_code == 409 and "sans catégorie" in blocked.json()["detail"]
    assert all(
        c.get(f"/api/accounts/{a['id']}/transactions").json() == [] for a in accounts
    )
    imported = post_bulk(c, company, content, sources, allow_uncategorized=True)
    assert imported.status_code == 201, imported.text
    assert (imported.json()["account_count"], imported.json()["transaction_count"]) == (
        2,
        8,
    )
    assert [
        len(c.get(f"/api/accounts/{a['id']}/transactions").json()) for a in accounts
    ] == [5, 3]
    again = c.post(
        f"/api/companies/{company['id']}/imports/preview",
        files={"file": ("releve.csv", content)},
    ).json()
    assert all(g["status"] == "already_imported" for g in again["groups"])


def test_custom_csv_column_mapping_imports_checking_transactions(setup):
    c, company, _, _ = setup
    checking = c.post(
        f"/api/companies/{company['id']}/accounts",
        json={"name": "Compte courant", "kind": "checking"},
    ).json()
    content = (
        "Date;Description;Débit;Crédit;Catégorie;Notes\n"
        "2026-03-02;Café du coin;12.50;;Télécom;Reçu à classer\n"
        "2026-03-03;Dépôt client;;250.00;;Facture 104\n"
    ).encode()
    preview_url = (
        f"/api/accounts/{checking['id']}/imports/preview?kind=checking&custom_csv=true"
    )
    columns = c.post(
        preview_url, files={"file": ("autre-institution.csv", content)}
    ).json()
    assert columns["columns"] == [
        "Date",
        "Description",
        "Débit",
        "Crédit",
        "Catégorie",
        "Notes",
    ]
    assert columns["sample_rows"][0][1] == "Café du coin"
    mapping = {
        "date": 0,
        "description": 1,
        "debit": 2,
        "credit": 3,
        "category": 4,
        "notes": 5,
    }
    preview = c.post(
        preview_url,
        files={"file": ("autre-institution.csv", content)},
        data={"column_mapping": json.dumps(mapping)},
    )
    assert preview.status_code == 200, preview.text
    transactions = preview.json()["transactions"]
    assert [
        (row["description"], row["amount_cents"], row["kind"]) for row in transactions
    ] == [
        ("Café du coin", 1250, "expense"),
        ("Dépôt client", 25000, "income"),
    ]
    assert transactions[0]["suggested_category_id"] == next(
        category["id"]
        for category in c.get("/api/categories").json()
        if category["name"] == "Télécom"
    )
    imported = c.post(
        f"/api/accounts/{checking['id']}/imports"
        "?kind=checking&custom_csv=true&allow_uncategorized=false",
        files={"file": ("autre-institution.csv", content)},
        data={"column_mapping": json.dumps(mapping)},
    )
    assert imported.status_code == 201, imported.text
    saved = c.get(f"/api/accounts/{checking['id']}/transactions").json()
    saved_cafe = next(row for row in saved if row["description"] == "Café du coin")
    assert saved_cafe["notes"] == "Reçu à classer"
    assert saved_cafe["category"] == "Télécom"
    assert (
        c.post(
            preview_url,
            files={"file": ("autre-institution.csv", content)},
            data={"column_mapping": json.dumps({"date": 0, "description": 1})},
        ).status_code
        == 422
    )


def test_custom_csv_column_mapping_supports_credit_cards(setup):
    c, _, card, _ = setup
    content = b"Posted,Merchant,Charge\n2026-04-10,Hotel,89.40\n"
    mapping = {"date": 0, "description": 1, "amount": 2}
    preview = c.post(
        f"/api/accounts/{card['id']}/imports/preview?kind=credit_card&custom_csv=true",
        files={"file": ("card.csv", content)},
        data={"column_mapping": json.dumps(mapping)},
    )
    assert preview.status_code == 200, preview.text
    row = preview.json()["transactions"][0]
    assert row["kind"] == "expense"
    assert row["amount_cents"] == 8940
    imported = c.post(
        f"/api/accounts/{card['id']}/imports"
        "?kind=credit_card&custom_csv=true&allow_uncategorized=true",
        files={"file": ("card.csv", content)},
        data={"column_mapping": json.dumps(mapping)},
    )
    assert imported.status_code == 201, imported.text


def test_unknown_sources_not_assigned_and_card_aliases_share_one_batch(setup):
    c, company, card, _ = setup
    other = c.post("/api/companies", json={"name": "Autre entreprise"}).json()
    c.post(
        f"/api/companies/{other['id']}/accounts",
        json={"name": "EOP ailleurs", "kind": "checking", "identifiers": "1234567-EOP"},
    )
    content = checking_statement()
    p = c.post(
        f"/api/companies/{company['id']}/imports/preview",
        files={"file": ("r.csv", content)},
    ).json()
    assert all(g["status"] == "unmatched" and g["account"] is None for g in p["groups"])
    assert (
        post_bulk(
            c, company, content, ["1234567-EOP"], allow_uncategorized=True
        ).status_code
        == 409
    )
    assert (
        c.put(
            f"/api/accounts/{card['id']}",
            json={"name": "Visa", "kind": "credit_card", "identifiers": "8000,8035"},
        ).status_code
        == 200
    )
    p = c.post(
        f"/api/companies/{company['id']}/imports/preview?kind=credit_card",
        files={"file": ("r.csv", card_csv())},
    ).json()
    assert [g["source_identifier"] for g in p["groups"]] == ["8000", "8035"]
    r = post_bulk(
        c,
        company,
        card_csv(),
        ["8000", "8035"],
        kind="credit_card",
        allow_uncategorized=True,
    )
    assert r.status_code == 201, r.text
    assert r.json()["account_count"] == 1 and r.json()["transaction_count"] == 3
    assert len(c.get(f"/api/accounts/{card['id']}/imports").json()) == 1


def test_multi_account_failure_rolls_back_database_and_original_files(
    setup, monkeypatch
):
    c, company, _, settings = setup
    accounts = [
        c.post(
            f"/api/companies/{company['id']}/accounts",
            json={"name": code, "kind": "checking", "identifiers": f"1234567-{code}"},
        ).json()
        for code in ("EOP", "ET1")
    ]
    original = LocalStorage.put
    calls = 0

    def broken(self, key, content):
        nonlocal calls
        calls += 1
        if calls == 2:
            raise OSError("simulated storage failure")
        return original(self, key, content)

    monkeypatch.setattr(LocalStorage, "put", broken)
    with pytest.raises(OSError, match="simulated"):
        post_bulk(
            c,
            company,
            checking_statement(),
            ["1234567-EOP", "1234567-ET1"],
            allow_uncategorized=True,
        )
    assert all(
        c.get(f"/api/accounts/{a['id']}/transactions").json() == [] for a in accounts
    )
    assert list(settings.storage_dir.glob("statements/**/*.csv")) == []


def test_global_categories_rules_overrides_and_warning(setup):
    c, company, card, _ = setup
    cats = {cat["name"]: cat for cat in c.get("/api/categories").json()}
    tel, fourn = cats["Télécom"], cats["Fournitures"]
    assert c.post("/api/categories", json={"name": "télécom"}).status_code == 409
    assert c.post("/api/categories", json={"name": "Sans catégorie"}).status_code == 422
    rule = c.post(
        "/api/category-rules",
        json={
            "category_id": tel["id"],
            "operator": "contains",
            "pattern": "fournisseur",
            "priority": 10,
        },
    ).json()
    later = c.post(
        "/api/category-rules",
        json={
            "category_id": fourn["id"],
            "operator": "startsWith",
            "pattern": "FOURNISSEUR",
            "priority": 20,
        },
    ).json()
    tested = c.post(
        "/api/category-rules/test", json={"description": "FOURNISSEUR MONTREAL"}
    ).json()
    assert tested["match"]["id"] == rule["id"]
    assert c.delete(f"/api/categories/{tel['id']}").status_code == 409
    preview = c.post(
        f"/api/accounts/{card['id']}/imports/preview",
        files={"file": ("r.csv", card_csv())},
    ).json()
    expense_rows = [r for r in preview["transactions"] if r["kind"] == "expense"]
    assert all(r["suggested_category_id"] == tel["id"] for r in expense_rows)
    overrides = {
        str(expense_rows[0]["line"]): fourn["id"],
        str(expense_rows[1]["line"]): "",
    }
    url = f"/api/accounts/{card['id']}/imports"
    data = {"categories": json.dumps(overrides)}
    assert (
        c.post(url, files={"file": ("r.csv", card_csv())}, data=data).status_code == 409
    )
    result = c.post(
        url,
        params={"allow_uncategorized": True},
        files={"file": ("r.csv", card_csv())},
        data=data,
    )
    assert result.status_code == 201, result.text
    txs = c.get(f"/api/accounts/{card['id']}/transactions").json()
    assert sorted(t["category"] for t in txs if t["kind"] == "expense") == [
        "",
        "Fournitures",
    ]
    # A category is reusable by another company and renames propagate globally.
    other = c.post("/api/companies", json={"name": "Autre société"}).json()
    account = c.post(
        f"/api/companies/{other['id']}/accounts",
        json={"name": "Chèques", "kind": "checking", "identifiers": "00001-EOP"},
    ).json()
    c.post(
        f"/api/accounts/{account['id']}/imports",
        files={
            "file": ("r.csv", b"date,description,montant\n2026-01-01,Autre achat,-10\n")
        },
        data={"default_category_id": tel["id"]},
    )
    assert (
        c.get(f"/api/accounts/{account['id']}/transactions").json()[0]["category"]
        == "Télécom"
    )
    assert (
        c.put(
            f"/api/categories/{tel['id']}", json={"name": "Télécommunications"}
        ).status_code
        == 200
    )
    assert (
        c.get(f"/api/accounts/{account['id']}/transactions").json()[0]["category"]
        == "Télécommunications"
    )
    assert (
        c.put(
            f"/api/category-rules/{rule['id']}",
            json={
                "category_id": tel["id"],
                "operator": "contains",
                "pattern": "fournisseur",
                "priority": 10,
                "enabled": False,
            },
        ).status_code
        == 200
    )
    assert (
        c.post(
            "/api/category-rules/test", json={"description": "FOURNISSEUR MONTREAL"}
        ).json()["match"]["id"]
        == later["id"]
    )


@pytest.mark.parametrize(
    "operator,pattern,text,expected",
    [
        ("contains", "fizz", "FIZZ (TX INCL)", True),
        ("startsWith", "FIZZ", "A FIZZ", False),
        ("startsWith", "fizz", "FIZZ QC", True),
        ("endsWith", "qc", "FIZZ QC", True),
        ("endsWith", "qc", "QC FIZZ", False),
        ("like", "%FIZZ%QC", "achat fizz montreal qc", True),
        ("like", "F_ZZ", "FIZZ", True),
        ("like", "F_ZZ", "FIIZZ", False),
        ("like", r"100\%", "100%", True),
        ("like", "F*ZZ", "FIZZ", False),
        ("like", "F*ZZ", "F*ZZ", True),
        ("like", "F[ZZ", "F[ZZ", True),
    ],
)
def test_rule_operators(operator, pattern, text, expected):
    assert rule_matches(text, operator, pattern) is expected


def test_explicit_subaccount_mapping_imports_two_destinations(setup):
    c, company, card, _ = setup
    accounts = [
        c.post(
            f"/api/companies/{company['id']}/accounts",
            json={"name": name, "kind": "checking", "identifiers": identifier},
        ).json()
        for name, identifier in [("Principal", "11111-EOP"), ("Épargne", "22222-ET1")]
    ]
    content = checking_statement()
    mappings = {"1234567-EOP": accounts[0]["id"], "1234567-ET1": accounts[1]["id"]}
    preview_url = f"/api/companies/{company['id']}/imports/preview"
    initial = c.post(preview_url, files={"file": ("r.csv", content)}).json()
    assert all(g["status"] == "unmatched" for g in initial["groups"])
    preview = c.post(
        preview_url,
        files={"file": ("r.csv", content)},
        data={"account_mappings": json.dumps(mappings)},
    )
    assert preview.status_code == 200, preview.text
    assert [g["account"]["id"] for g in preview.json()["groups"]] == [
        a["id"] for a in accounts
    ]
    assert all(g["status"] == "ready" for g in preview.json()["groups"])
    result = c.post(
        f"/api/companies/{company['id']}/imports",
        params={"allow_uncategorized": True},
        files={"file": ("r.csv", content)},
        data={
            "source_identifiers": json.dumps(list(mappings)),
            "account_mappings": json.dumps(mappings),
        },
    )
    assert result.status_code == 201, result.text
    assert (result.json()["account_count"], result.json()["transaction_count"]) == (
        2,
        8,
    )
    assert [
        len(c.get(f"/api/accounts/{a['id']}/transactions").json()) for a in accounts
    ] == [5, 3]
    assert [
        c.get(f"/api/accounts/{a['id']}").json()["identifiers"] for a in accounts
    ] == ["11111-EOP", "22222-ET1"]
    other = c.post("/api/companies", json={"name": "Autre société"}).json()
    foreign = c.post(
        f"/api/companies/{other['id']}/accounts",
        json={"name": "Ailleurs", "kind": "checking"},
    ).json()
    for invalid in [
        {"1234567-EOP": foreign["id"]},
        {"1234567-EOP": card["id"]},
        {"source-inconnue": accounts[0]["id"]},
    ]:
        assert (
            c.post(
                preview_url,
                files={"file": ("r.csv", content)},
                data={"account_mappings": json.dumps(invalid)},
            ).status_code
            == 422
        )
    assert (
        c.post(
            preview_url,
            files={"file": ("r.csv", content)},
            data={"account_mappings": "[]"},
        ).status_code
        == 422
    )


def test_import_type_guards_on_preview_and_confirmation(setup):
    c, company, card, _ = setup
    checking = c.post(
        f"/api/companies/{company['id']}/accounts",
        json={
            "name": "Chèques types",
            "kind": "checking",
            "identifiers": "1234567-EOP",
        },
    ).json()
    for account, declared_kind, content in [
        (checking, "credit_card", card_csv()),
        (card, "checking", checking_statement()),
        (checking, "checking", card_csv()),
        (card, "credit_card", checking_statement()),
        (checking, "credit_card", b"date,description,montant\n2026-01-01,Achat,10\n"),
        (card, "checking", b"date,description,montant\n2026-01-01,Achat,-10\n"),
    ]:
        for suffix in ("/preview", ""):
            result = c.post(
                f"/api/accounts/{account['id']}/imports{suffix}",
                params={"kind": declared_kind, "allow_uncategorized": True},
                files={"file": ("r.csv", content)},
            )
            assert result.status_code == 422, result.text
    assert c.get(f"/api/accounts/{checking['id']}/transactions").json() == []
    assert c.get(f"/api/accounts/{card['id']}/transactions").json() == []
    # The explicit credit-card mode still accepts an actual credit-card statement.
    preview = c.post(
        f"/api/accounts/{card['id']}/imports/preview?kind=credit_card",
        files={"file": ("r.csv", card_csv())},
    )
    assert preview.status_code == 200, preview.text
    imported = c.post(
        f"/api/accounts/{card['id']}/imports",
        params={"kind": "credit_card", "allow_uncategorized": True},
        files={"file": ("r.csv", card_csv())},
    )
    assert imported.status_code == 201, imported.text
