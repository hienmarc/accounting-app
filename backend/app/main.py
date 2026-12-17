import csv
import hashlib
import io
import json
import re
from contextlib import asynccontextmanager
from datetime import date, timedelta
from pathlib import Path
from typing import Literal
from zipfile import ZIP_DEFLATED, ZipFile

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from sqlalchemy.exc import IntegrityError

from .analytics import summarize_charts
from .categories import CategoryError, category_name, import_categories
from .category_rules import first_match, suggest_categories
from .config import Settings
from .csv_import import (
    ImportError,
    csv_columns,
    parse_column_mapping,
    parse_csv,
    parse_mapped_csv,
)
from .database import Database
from .excel_export import (
    ExcelExportError,
    ExcelSelectionNotFound,
    ExcelTemplateValidationError,
    data_only_template,
    data_sheet_schema,
    fill_custom_template,
    fill_template,
    select_export_data,
    validate_template,
)
from .excel_templates import ExcelTemplateStore
from .identifiers import identifier_list, source_identifier
from .models import (
    Account,
    CategoryRule,
    Company,
    Document,
    ExpenseCategory,
    ImportBatch,
    Transaction,
    uid,
)
from .repository import Repository, export_snapshot
from .schemas import (
    AccountInput,
    CategoryInput,
    CategoryRuleInput,
    CompanyInput,
    RuleTestInput,
    TransactionUpdate,
    TransferPairInput,
)
from .statement_import import (
    ImportProblem,
    commit_import,
    parse_account_mappings,
    plan_import,
)
from .storage import LocalStorage, safe_filename
from .transfers import TransferError, TransferService, direction


def create_app(settings: Settings | None = None):
    settings = settings or Settings()
    database = Database(settings.database_url)
    storage = LocalStorage(settings.storage_dir)
    excel_templates = ExcelTemplateStore(storage)

    @asynccontextmanager
    async def lifespan(app):
        yield
        database.engine.dispose()

    app = FastAPI(
        title="Compta — tenue de livres", version="0.2.0", lifespan=lifespan
    )
    app.state.database = database
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type"],
    )

    def repository():
        with database.session() as session:
            try:
                yield Repository(session)
                session.commit()
            except Exception:
                session.rollback()
                raise

    def require(repo, model, id):
        obj = repo.get(model, id)
        if obj is None:
            raise HTTPException(404, "Élément introuvable")
        return obj

    def writable_account(repo, account_id):
        account = require(repo, Account, account_id)
        company = require(repo, Company, account.company_id)
        if account.archived or company.archived:
            raise HTTPException(
                409, "Réactivez l’entreprise et le compte avant de les modifier."
            )
        return account

    def period(month):
        if month is None:
            return None, None
        if not re.fullmatch(r"\d{4}-\d{2}", month):
            raise HTTPException(422, "Mois attendu : AAAA-MM")
        try:
            year, m = map(int, month.split("-"))
            start = date(year, m, 1)
            end = date(year + (m == 12), m % 12 + 1, 1)
            return start, end
        except ValueError:
            raise HTTPException(422, "Mois invalide") from None

    def company_data(c):
        return {
            k: getattr(c, k) for k in ("id", "name", "currency", "notes", "archived")
        }

    def account_data(a):
        return {
            k: getattr(a, k)
            for k in ("id", "company_id", "name", "kind", "identifiers", "archived")
        }

    def transaction_data(t, count=0):
        return {
            "id": t.id,
            "account_id": t.account_id,
            "import_id": t.import_id,
            "date": t.date.isoformat(),
            "description": t.description,
            "amount_cents": t.amount_cents,
            "bank_amount_cents": t.bank_amount_cents,
            "card_label": t.card_label,
            "kind": t.kind,
            "category": t.category,
            "notes": t.notes,
            "document_count": count,
        }

    def document_data(d):
        return {
            "id": d.id,
            "filename": d.filename,
            "content_type": d.content_type,
            "size": d.size,
            "created_at": d.created_at.isoformat(),
        }

    async def upload_bytes(file):
        try:
            content = await file.read(settings.max_upload_bytes + 1)
        finally:
            await file.close()
        if not content:
            raise HTTPException(422, "Le fichier est vide.")
        if len(content) > settings.max_upload_bytes:
            raise HTTPException(413, "Fichier trop volumineux (maximum 20 Mo).")
        return content

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    @app.get("/api/export/excel")
    def export_excel(
        company_id: str | None = None,
        year: int | None = Query(default=None, ge=1900, le=9998),
        account_ids: list[str] | None = Query(default=None),
        month: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        template_id: str | None = None,
    ):
        if year is not None:
            if month is not None or start_date is not None or end_date is not None:
                raise HTTPException(422, "Choisissez une seule période d’export.")
            start_date, end_date = date(year, 1, 1), date(year, 12, 31)
        if month is not None:
            if start_date is not None or end_date is not None:
                raise HTTPException(422, "Choisissez un mois ou une plage de dates.")
            start_date, end = period(month)
            end_date = end - timedelta(days=1)
        if (start_date is None) != (end_date is None):
            raise HTTPException(422, "Indiquez une date de début et une date de fin.")
        if start_date is not None and start_date > end_date:
            raise HTTPException(
                422, "La date de début doit précéder ou égaler la date de fin."
            )
        try:
            snapshot = export_snapshot(database.engine)
            selected_snapshot = select_export_data(
                snapshot,
                company_id,
                account_ids,
                start_date,
                end_date,
            )
            if template_id is None:
                excel_content = fill_template(
                    snapshot,
                    company_id=company_id,
                    account_ids=account_ids,
                    start_date=start_date,
                    end_date=end_date,
                )
            else:
                try:
                    template = excel_templates.get(template_id)
                except KeyError:
                    raise HTTPException(404, "Modèle Excel introuvable.") from None
                excel_content = fill_custom_template(
                    snapshot,
                    template["path"].read_bytes(),
                    company_id=company_id,
                    account_ids=account_ids,
                    start_date=start_date,
                    end_date=end_date,
                )
        except ExcelSelectionNotFound as error:
            raise HTTPException(404, str(error)) from error
        except ExcelExportError as error:
            raise HTTPException(422, str(error)) from error
        except ExcelTemplateValidationError as error:
            raise HTTPException(422, str(error)) from error
        export_name = f"Compta_export_{date.today().isoformat()}"
        archive = io.BytesIO()
        documents = selected_snapshot.get("documents", {}).get("rows", [])
        manifest = selected_snapshot["supporting_documents"]["rows"]
        if len(documents) != len(manifest):
            raise RuntimeError("Les justificatifs et leur manifeste sont incohérents.")
        with ZipFile(archive, "w", compression=ZIP_DEFLATED) as bundle:
            bundle.writestr(f"{export_name}.xlsx", excel_content)
            for document, entry in zip(documents, manifest, strict=True):
                document_path = storage.path(document["storage_key"])
                if not document_path.is_file():
                    raise HTTPException(
                        404, "Une pièce justificative est absente du stockage."
                    )
                bundle.write(document_path, entry["relative_path"])
        return Response(
            archive.getvalue(),
            media_type="application/zip",
            headers={
                "Content-Disposition": (
                    f'attachment; filename="{export_name}.zip"'
                ),
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )

    @app.get("/api/export/options")
    def export_options(repo=Depends(repository)):
        return {
            "companies": [company_data(c) for c in repo.companies()],
            "accounts": [account_data(a) for a in repo.accounts()],
        }

    @app.get("/api/export/templates")
    def list_excel_templates():
        return {
            "templates": [
                {
                    key: value
                    for key, value in template.items()
                    if key != "path"
                }
                for template in excel_templates.list()
            ],
            "data_sheets": list(data_sheet_schema()),
        }

    @app.get("/api/export/templates/starter")
    def download_excel_template_starter():
        return Response(
            data_only_template(),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "Content-Disposition": (
                    'attachment; filename="Compta_modele_de_template.xlsx"'
                ),
                "Cache-Control": "no-store",
            },
        )

    @app.post("/api/export/templates", status_code=201)
    async def upload_excel_template(file: UploadFile = File(...)):
        filename = safe_filename(file.filename or "")
        if Path(filename).suffix.lower() != ".xlsx":
            await file.close()
            raise HTTPException(422, "Choisissez un fichier Excel .xlsx.")
        content = await upload_bytes(file)
        try:
            validate_template(content)
        except ExcelTemplateValidationError as error:
            raise HTTPException(422, str(error)) from error
        template = excel_templates.add(filename, content)
        return {
            key: value for key, value in template.items() if key != "path"
        }

    @app.get("/api/export/templates/{template_id}/file")
    def download_excel_template(template_id: str):
        try:
            template = excel_templates.get(template_id)
        except KeyError:
            raise HTTPException(404, "Modèle Excel introuvable.") from None
        return FileResponse(
            template["path"],
            filename=template["name"],
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

    @app.delete("/api/export/templates/{template_id}", status_code=204)
    def delete_excel_template(template_id: str):
        try:
            excel_templates.delete(template_id)
        except KeyError:
            raise HTTPException(404, "Modèle Excel introuvable.") from None
        return Response(status_code=204)

    @app.get("/api/categories")
    def categories(repo=Depends(repository)):
        usage = repo.category_usage()
        return [
            {"id": c.id, "name": c.name, "transaction_count": usage.get(c.name, 0)}
            for c in repo.categories()
        ]

    def unique_category(repo, name, exclude_id=None):
        if any(
            c.id != exclude_id and c.name.casefold() == name.casefold()
            for c in repo.categories()
        ):
            raise HTTPException(409, "Une catégorie avec ce nom existe déjà.")

    @app.post("/api/categories", status_code=201)
    def create_category(data: CategoryInput, repo=Depends(repository)):
        unique_category(repo, data.name)
        c = repo.add(ExpenseCategory(name=data.name))
        return {"id": c.id, "name": c.name, "transaction_count": 0}

    @app.put("/api/categories/{id}")
    def update_category(id: str, data: CategoryInput, repo=Depends(repository)):
        c = require(repo, ExpenseCategory, id)
        unique_category(repo, data.name, id)
        count = repo.category_usage().get(c.name, 0)
        repo.rename_category(c.name, data.name)
        c.name = data.name
        return {"id": c.id, "name": c.name, "transaction_count": count}

    @app.delete("/api/categories/{id}", status_code=204)
    def delete_category(id: str, repo=Depends(repository)):
        c = require(repo, ExpenseCategory, id)
        if any(rule.category_id == id for rule in repo.category_rules()):
            raise HTTPException(
                409,
                "Cette catégorie est utilisée par des règles. Modifiez ou supprimez ces règles avant de la supprimer.",
            )
        if repo.category_usage().get(c.name, 0):
            raise HTTPException(
                409,
                "Cette catégorie est utilisée. Réaffectez ses transactions avant de la supprimer.",
            )
        repo.remove(c)
        return Response(status_code=204)

    def rule_data(rule, repo):
        category = require(repo, ExpenseCategory, rule.category_id)
        return {
            "id": rule.id,
            "category_id": rule.category_id,
            "category_name": category.name,
            "operator": rule.operator,
            "pattern": rule.pattern,
            "priority": rule.priority,
            "enabled": rule.enabled,
        }

    @app.get("/api/category-rules")
    def category_rules(repo=Depends(repository)):
        return [rule_data(rule, repo) for rule in repo.category_rules()]

    @app.post("/api/category-rules", status_code=201)
    def create_category_rule(data: CategoryRuleInput, repo=Depends(repository)):
        require(repo, ExpenseCategory, data.category_id)
        rule = repo.add(CategoryRule(**data.model_dump()))
        return rule_data(rule, repo)

    @app.put("/api/category-rules/{id}")
    def update_category_rule(
        id: str, data: CategoryRuleInput, repo=Depends(repository)
    ):
        rule = require(repo, CategoryRule, id)
        require(repo, ExpenseCategory, data.category_id)
        for key, value in data.model_dump().items():
            setattr(rule, key, value)
        return rule_data(rule, repo)

    @app.delete("/api/category-rules/{id}", status_code=204)
    def delete_category_rule(id: str, repo=Depends(repository)):
        repo.remove(require(repo, CategoryRule, id))
        return Response(status_code=204)

    @app.post("/api/category-rules/test")
    def test_category_rule(data: RuleTestInput, repo=Depends(repository)):
        match = first_match(data.description, repo.category_rules())
        return {"match": rule_data(match, repo) if match else None}

    @app.get("/api/companies")
    def companies(repo=Depends(repository)):
        return [company_data(c) for c in repo.companies()]

    @app.post("/api/companies", status_code=201)
    def create_company(data: CompanyInput, repo=Depends(repository)):
        return company_data(repo.add(Company(**data.model_dump())))

    @app.get("/api/companies/{id}")
    def company(id: str, repo=Depends(repository)):
        return company_data(require(repo, Company, id))

    @app.put("/api/companies/{id}")
    def update_company(id: str, data: CompanyInput, repo=Depends(repository)):
        c = require(repo, Company, id)
        if data.currency != c.currency and any(
            repo.transactions(account_id=a.id) for a in repo.accounts(id)
        ):
            raise HTTPException(
                409, "La devise ne peut plus être modifiée après un import."
            )
        for k, v in data.model_dump().items():
            setattr(c, k, v)
        return company_data(c)

    @app.get("/api/companies/{id}/accounts")
    def accounts(id: str, repo=Depends(repository)):
        require(repo, Company, id)
        return [account_data(a) for a in repo.accounts(id)]

    def unique_identifiers(repo, company_id, data, exclude_id=None):
        requested = set(identifier_list(data.identifiers, data.kind))
        for account in repo.accounts(company_id):
            if (
                account.id != exclude_id
                and account.kind == data.kind
                and requested.intersection(
                    identifier_list(account.identifiers, account.kind)
                )
            ):
                raise HTTPException(
                    409,
                    f"Cet identifiant est déjà utilisé par le compte « {account.name} ».",
                )

    @app.post("/api/companies/{id}/accounts", status_code=201)
    def create_account(id: str, data: AccountInput, repo=Depends(repository)):
        if require(repo, Company, id).archived:
            raise HTTPException(409, "Cette entreprise est archivée.")
        unique_identifiers(repo, id, data)
        return account_data(repo.add(Account(company_id=id, **data.model_dump())))

    @app.get("/api/accounts/{id}")
    def account(id: str, repo=Depends(repository)):
        return account_data(require(repo, Account, id))

    @app.put("/api/accounts/{id}")
    def update_account(id: str, data: AccountInput, repo=Depends(repository)):
        a = require(repo, Account, id)
        if require(repo, Company, a.company_id).archived:
            raise HTTPException(409, "Cette entreprise est archivée.")
        if data.kind != a.kind and repo.transactions(account_id=id):
            raise HTTPException(
                409, "Le type de compte ne peut plus être modifié après un import."
            )
        unique_identifiers(repo, a.company_id, data, exclude_id=id)
        for k, v in data.model_dump().items():
            setattr(a, k, v)
        return account_data(a)

    @app.get("/api/companies/{id}/dashboard")
    def dashboard(
        id: str,
        month: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        repo=Depends(repository),
    ):
        require(repo, Company, id)
        if month is not None and (start_date is not None or end_date is not None):
            raise HTTPException(
                422, "Choisissez un mois ou une plage de dates, pas les deux."
            )
        if (start_date is None) != (end_date is None):
            raise HTTPException(422, "Indiquez une date de début et une date de fin.")
        if start_date is not None and end_date is not None:
            if start_date > end_date:
                raise HTTPException(
                    422, "La date de début doit précéder ou égaler la date de fin."
                )
            try:
                start, end = start_date, end_date + timedelta(days=1)
            except OverflowError:
                raise HTTPException(422, "Date de fin trop éloignée.") from None
        else:
            start, end = period(month)
        txs = repo.transactions(company_id=id, start=start, end=end)
        counts = repo.document_counts([t.id for t in txs])
        income = sum(t.amount_cents for t in txs if t.kind == "income")
        expenses = sum(t.amount_cents for t in txs if t.kind == "expense")
        return {
            "income_cents": income,
            "expense_cents": expenses,
            "net_cents": income - expenses,
            "charts": summarize_charts(txs, start, end),
            "transaction_count": len(txs),
            "transactions": [
                transaction_data(t, counts.get(t.id, 0)) for t in txs
            ],
            "expenses": [
                transaction_data(t, counts.get(t.id, 0))
                for t in txs
                if t.kind == "expense"
            ],
            "missing_documents": sum(
                t.kind == "expense" and counts.get(t.id, 0) == 0 for t in txs
            ),
            "accounts": [
                {
                    **account_data(a),
                    "transaction_count": sum(t.account_id == a.id for t in txs),
                }
                for a in repo.accounts(id)
            ],
        }

    @app.get("/api/accounts/{id}/transactions")
    def transactions(id: str, month: str | None = None, repo=Depends(repository)):
        require(repo, Account, id)
        start, end = period(month)
        txs = repo.transactions(account_id=id, start=start, end=end)
        counts = repo.document_counts([t.id for t in txs])
        return [transaction_data(t, counts.get(t.id, 0)) for t in txs]

    @app.get("/api/transactions/{id}")
    def transaction(id: str, repo=Depends(repository)):
        t = require(repo, Transaction, id)
        docs = repo.documents(id)
        return {
            **transaction_data(t, len(docs)),
            "documents": [document_data(d) for d in docs],
            "raw_data": t.raw_data,
        }

    @app.put("/api/transactions/{id}")
    def update_transaction(id: str, data: TransactionUpdate, repo=Depends(repository)):
        t = require(repo, Transaction, id)
        writable_account(repo, t.account_id)
        if data.kind != "transfer" and repo.transfer_link(id):
            raise HTTPException(
                409, "Dissociez d’abord ce transfert avant de changer sa nature."
            )
        try:
            data.category = category_name(repo, data.category)
        except CategoryError as exc:
            raise HTTPException(exc.status_code, str(exc)) from exc
        for k, v in data.model_dump().items():
            setattr(t, k, v)
        return transaction_data(t, len(repo.documents(id)))

    def transfer_entry(t, repo):
        return {
            "transaction": transaction_data(t, len(repo.documents(t.id))),
            "account": account_data(require(repo, Account, t.account_id)),
        }

    @app.get("/api/transactions/{id}/transfer")
    def transfer_details(id: str, repo=Depends(repository)):
        t = require(repo, Transaction, id)
        account = require(repo, Account, t.account_id)
        link = repo.transfer_link(id)
        linked = None
        if link:
            other_id = (
                link.incoming_transaction_id
                if link.outgoing_transaction_id == id
                else link.outgoing_transaction_id
            )
            linked = {
                "id": link.id,
                **transfer_entry(require(repo, Transaction, other_id), repo),
            }
        return {
            "direction": direction(t, account),
            "linked": linked,
            "candidates": [
                transfer_entry(candidate, repo)
                for candidate in TransferService(repo).candidates(t)
            ],
        }

    @app.post("/api/transactions/{id}/transfer", status_code=201)
    def pair_transfer(id: str, data: TransferPairInput, repo=Depends(repository)):
        first = require(repo, Transaction, id)
        second = require(repo, Transaction, data.counterpart_id)
        writable_account(repo, first.account_id)
        writable_account(repo, second.account_id)
        try:
            link = TransferService(repo).pair(first, second)
            repo.session.commit()
        except TransferError as exc:
            raise HTTPException(422, str(exc)) from exc
        except IntegrityError:
            repo.session.rollback()
            raise HTTPException(
                409, "Une de ces transactions est déjà associée."
            ) from None
        return {
            "id": link.id,
            "outgoing_transaction_id": link.outgoing_transaction_id,
            "incoming_transaction_id": link.incoming_transaction_id,
        }

    @app.delete("/api/transactions/{id}/transfer", status_code=204)
    def unpair_transfer(id: str, repo=Depends(repository)):
        require(repo, Transaction, id)
        link = repo.transfer_link(id)
        if not link:
            raise HTTPException(404, "Aucun transfert associé.")
        for transaction_id in (
            link.outgoing_transaction_id,
            link.incoming_transaction_id,
        ):
            writable_account(
                repo, require(repo, Transaction, transaction_id).account_id
            )
        repo.remove(link)
        repo.session.commit()
        return Response(status_code=204)

    def importable_company(repo, id):
        company = require(repo, Company, id)
        if company.archived:
            raise HTTPException(409, "Cette entreprise est archivée.")
        return company

    @app.post("/api/companies/{id}/imports/preview")
    async def company_import_preview(
        id: str,
        file: UploadFile = File(...),
        account_mappings: str = Form("{}"),
        kind: Literal["checking", "credit_card"] = "checking",
        repo=Depends(repository),
    ):
        importable_company(repo, id)
        content = await upload_bytes(file)
        try:
            plan, _ = plan_import(
                repo, id, kind, content, parse_account_mappings(account_mappings)
            )
        except (ImportError, ImportProblem) as exc:
            raise HTTPException(getattr(exc, "status_code", 422), str(exc)) from exc
        return {
            "filename": safe_filename(file.filename),
            "groups": [
                {
                    "source_identifier": group["source_identifier"],
                    "account": account_data(group["account"])
                    if group["account"]
                    else None,
                    "status": group["status"],
                    "transactions": group["transactions"],
                }
                for group in plan
            ],
        }

    @app.post("/api/companies/{id}/imports", status_code=201)
    async def company_import(
        id: str,
        file: UploadFile = File(...),
        account_mappings: str = Form("{}"),
        source_identifiers: str = Form(...),
        default_category_id: str = Form(""),
        categories: str = Form("{}"),
        allow_uncategorized: bool = False,
        kind: Literal["checking", "credit_card"] = "checking",
        allow_possible_duplicates: bool = False,
        repo=Depends(repository),
    ):
        importable_company(repo, id)
        content = await upload_bytes(file)
        try:
            selected = json.loads(source_identifiers)
            if not isinstance(selected, list) or any(
                not isinstance(value, str) for value in selected
            ):
                raise ValueError
        except (ValueError, TypeError):
            raise HTTPException(
                422, "La sélection des identifiants est invalide."
            ) from None
        try:
            plan, file_hash = plan_import(
                repo, id, kind, content, parse_account_mappings(account_mappings)
            )
            return commit_import(
                repo,
                storage,
                content,
                file.filename,
                plan,
                file_hash,
                selected,
                allow_possible_duplicates,
                default_category_id,
                categories,
                allow_uncategorized,
            )
        except (ImportError, ImportProblem, CategoryError) as exc:
            raise HTTPException(getattr(exc, "status_code", 422), str(exc)) from exc

    @app.post("/api/accounts/{id}/imports/preview")
    async def preview(
        id: str,
        file: UploadFile = File(...),
        kind: Literal["checking", "credit_card"] | None = None,
        custom_csv: bool = False,
        column_mapping: str | None = Form(None),
        repo=Depends(repository),
    ):
        account = writable_account(repo, id)
        if kind is not None and account.kind != kind:
            raise HTTPException(
                422,
                "Le type d’import ne correspond pas au type du compte de destination.",
            )
        content = await upload_bytes(file)
        try:
            if custom_csv and column_mapping is None:
                return csv_columns(content)
            rows = (
                parse_mapped_csv(
                    content, account.kind, parse_column_mapping(column_mapping)
                )
                if custom_csv and column_mapping is not None
                else parse_csv(content, account.kind)
            )
        except ImportError as exc:
            raise HTTPException(422, str(exc)) from exc
        suggestions = suggest_categories(repo, rows)
        existing = repo.fingerprints(id)
        seen = set()
        public = []
        for row in rows:
            public.append(
                {
                    **row.public(),
                    **suggestions[row.line],
                    "possible_duplicate": row.fingerprint in existing,
                    "repeated_in_file": row.fingerprint in seen,
                }
            )
            seen.add(row.fingerprint)
        cards = sorted({r.card_label for r in rows if r.card_label})
        return {
            "filename": safe_filename(file.filename),
            "already_imported": bool(
                repo.imported_file(id, hashlib.sha256(content).hexdigest())
            ),
            "cards": cards if account.kind == "credit_card" else [],
            "source_accounts": cards if account.kind == "checking" else [],
            "transactions": public,
        }

    @app.post("/api/accounts/{id}/imports", status_code=201)
    async def import_statement(
        id: str,
        file: UploadFile = File(...),
        kind: Literal["checking", "credit_card"] | None = None,
        custom_csv: bool = False,
        column_mapping: str | None = Form(None),
        default_category_id: str = Form(""),
        categories: str = Form("{}"),
        allow_uncategorized: bool = False,
        allow_possible_duplicates: bool = False,
        source_account: str | None = None,
        repo=Depends(repository),
    ):
        account = writable_account(repo, id)
        if kind is not None and account.kind != kind:
            raise HTTPException(
                422,
                "Le type d’import ne correspond pas au type du compte de destination.",
            )
        content = await upload_bytes(file)
        file_hash = hashlib.sha256(content).hexdigest()
        if repo.imported_file(id, file_hash):
            raise HTTPException(409, "Ce fichier a déjà été importé dans ce compte.")
        try:
            if custom_csv and column_mapping is None:
                raise ImportError("Associez les colonnes du CSV avant l’import.")
            rows = (
                parse_mapped_csv(
                    content, account.kind, parse_column_mapping(column_mapping)
                )
                if custom_csv
                else parse_csv(content, account.kind)
            )
        except ImportError as exc:
            raise HTTPException(422, str(exc)) from exc
        if account.kind == "checking" and not custom_csv:
            sources = {r.card_label for r in rows if r.card_label}
            if source_account is not None:
                if source_account not in sources:
                    raise HTTPException(422, "Sous-compte absent de ce relevé.")
                rows = [r for r in rows if r.card_label == source_account]
            elif len(sources) > 1:
                raise HTTPException(
                    422,
                    "Ce relevé contient plusieurs sous-comptes. Sélectionnez celui à importer.",
                )
        identifiers = set(identifier_list(account.identifiers, account.kind))
        if (
            not custom_csv
            and identifiers
            and any(
                source_identifier(row.card_label, account.kind) not in identifiers
                for row in rows
                if row.card_label
            )
        ):
            raise HTTPException(
                422,
                "L’identifiant du relevé ne correspond pas à ce compte. Utilisez l’import multi-comptes depuis l’entreprise.",
            )
        existing = repo.fingerprints(id)
        if not allow_possible_duplicates and any(
            r.fingerprint in existing for r in rows
        ):
            raise HTTPException(
                409,
                "Doublons possibles : vérifiez l’aperçu et confirmez leur conservation.",
            )
        try:
            category_names = import_categories(
                repo, rows, default_category_id, categories, allow_uncategorized
            )
        except CategoryError as exc:
            raise HTTPException(exc.status_code, str(exc)) from exc
        batch_id = uid()
        key = f"statements/entreprise_{account.company_id}/compte_{id}/{batch_id}_{safe_filename(file.filename)}"
        storage.put(key, content)
        try:
            batch = repo.add(
                ImportBatch(
                    id=batch_id,
                    account_id=id,
                    filename=safe_filename(file.filename),
                    file_hash=file_hash,
                    storage_key=key,
                )
            )
            for r in rows:
                repo.add(
                    Transaction(
                        account_id=id,
                        import_id=batch.id,
                        date=date.fromisoformat(r.date),
                        description=r.description,
                        amount_cents=r.amount_cents,
                        bank_amount_cents=r.bank_amount_cents,
                        card_label=r.card_label,
                        kind=r.kind,
                        category=category_names.get(r.line, ""),
                        fingerprint=r.fingerprint,
                        raw_data=r.raw_data,
                        notes=r.notes,
                    )
                )
            repo.session.commit()
        except IntegrityError:
            repo.session.rollback()
            storage.delete(key)
            raise HTTPException(409, "Ce fichier a déjà été importé.") from None
        except Exception:
            repo.session.rollback()
            storage.delete(key)
            raise
        return {"id": batch.id, "transaction_count": len(rows)}

    @app.get("/api/accounts/{id}/imports")
    def imports(id: str, repo=Depends(repository)):
        require(repo, Account, id)
        return [
            {
                "id": b.id,
                "filename": b.filename,
                "created_at": b.created_at.isoformat(),
                "transaction_count": len(repo.import_transactions(b.id)),
            }
            for b in repo.imports(id)
        ]

    @app.get("/api/imports/{id}/file")
    def import_file(id: str, repo=Depends(repository)):
        b = require(repo, ImportBatch, id)
        path = storage.path(b.storage_key)
        if not path.is_file():
            raise HTTPException(404, "Fichier absent du stockage")
        return FileResponse(path, filename=b.filename, media_type="text/csv")

    @app.delete("/api/imports/{id}", status_code=204)
    def undo_import(id: str, repo=Depends(repository)):
        b = require(repo, ImportBatch, id)
        writable_account(repo, b.account_id)
        rows = repo.import_transactions(id)
        if any(repo.transfer_link(t.id) for t in rows):
            raise HTTPException(
                409,
                "Cet import contient des transferts associés. Dissociez-les avant d’annuler l’import.",
            )
        if repo.document_counts([t.id for t in rows]):
            raise HTTPException(
                409,
                "Cet import contient des justificatifs. Retirez-les explicitement avant d’annuler l’import.",
            )
        for t in rows:
            repo.remove(t)
        repo.session.flush()
        key = b.storage_key
        repo.remove(b)
        repo.session.commit()
        storage.delete(key)
        return Response(status_code=204)

    @app.post("/api/transactions/{id}/documents", status_code=201)
    async def add_document(
        id: str, file: UploadFile = File(...), repo=Depends(repository)
    ):
        t = require(repo, Transaction, id)
        a = writable_account(repo, t.account_id)
        content = await upload_bytes(file)
        filename = safe_filename(file.filename)
        ext = Path(filename).suffix.lower()
        types = {
            ".pdf": ("application/pdf", content.startswith(b"%PDF-")),
            ".png": ("image/png", content.startswith(b"\x89PNG\r\n\x1a\n")),
            ".jpg": ("image/jpeg", content.startswith(b"\xff\xd8\xff")),
            ".jpeg": ("image/jpeg", content.startswith(b"\xff\xd8\xff")),
            ".webp": (
                "image/webp",
                content.startswith(b"RIFF") and content[8:12] == b"WEBP",
            ),
        }
        if ext not in types or not types[ext][1]:
            raise HTTPException(
                422,
                "Formats acceptés : PDF, PNG, JPEG et WebP. Le contenu doit correspondre à l’extension.",
            )
        doc_id = uid()
        key = f"documents/entreprise_{a.company_id}/compte_{a.id}/transaction_{id}/{doc_id}_{filename}"
        storage.put(key, content)
        try:
            doc = repo.add(
                Document(
                    id=doc_id,
                    transaction_id=id,
                    filename=filename,
                    content_type=types[ext][0],
                    size=len(content),
                    storage_key=key,
                )
            )
            repo.session.commit()
        except Exception:
            repo.session.rollback()
            storage.delete(key)
            raise
        return document_data(doc)

    @app.get("/api/documents/{id}/file")
    def document_file(id: str, download: bool = False, repo=Depends(repository)):
        d = require(repo, Document, id)
        path = storage.path(d.storage_key)
        if not path.is_file():
            raise HTTPException(404, "Fichier absent du stockage")
        return FileResponse(
            path,
            filename=d.filename,
            media_type=d.content_type,
            content_disposition_type="attachment" if download else "inline",
            headers={"X-Content-Type-Options": "nosniff"},
        )

    @app.delete("/api/documents/{id}", status_code=204)
    def remove_document(id: str, repo=Depends(repository)):
        d = require(repo, Document, id)
        t = require(repo, Transaction, d.transaction_id)
        writable_account(repo, t.account_id)
        key = d.storage_key
        repo.remove(d)
        repo.session.commit()
        storage.delete(key)
        return Response(status_code=204)

    @app.get("/api/accounts/{id}/export")
    def export(id: str, month: str | None = None, repo=Depends(repository)):
        require(repo, Account, id)
        start, end = period(month)
        rows = repo.transactions(account_id=id, start=start, end=end)
        stream = io.StringIO()
        writer = csv.writer(stream)
        writer.writerow(
            ["date", "description", "montant", "nature", "categorie", "notes", "carte"]
        )

        def safe_cell(value):
            # Prevent spreadsheet formula execution from imported descriptions/notes.
            return (
                "'" + value
                if value.lstrip().startswith(("=", "+", "-", "@"))
                else value
            )

        for t in rows:
            amount = f"{t.amount_cents // 100}.{t.amount_cents % 100:02d}"
            writer.writerow(
                [
                    t.date.isoformat(),
                    safe_cell(t.description),
                    amount,
                    t.kind,
                    safe_cell(t.category),
                    safe_cell(t.notes),
                    safe_cell(t.card_label),
                ]
            )
        return Response(
            "\ufeff" + stream.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="transactions.csv"'},
        )

    return app


app = create_app()
