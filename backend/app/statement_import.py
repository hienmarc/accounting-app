"""Preview and atomically import a statement into its matching company accounts."""

import hashlib
import json
from collections import defaultdict
from datetime import date

from sqlalchemy.exc import IntegrityError

from .categories import import_categories
from .category_rules import suggest_categories
from .csv_import import parse_csv
from .identifiers import identifier_list, source_identifier
from .models import ImportBatch, Transaction, uid
from .storage import safe_filename


class ImportProblem(ValueError):
    def __init__(self, message, status_code=422):
        super().__init__(message)
        self.status_code = status_code


def parse_account_mappings(value):
    try:
        mappings = json.loads(value)
        if not isinstance(mappings, dict) or any(
            not isinstance(source, str) or not isinstance(account_id, str)
            for source, account_id in mappings.items()
        ):
            raise ValueError
        return mappings
    except (ValueError, TypeError):
        raise ImportProblem("Les affectations des comptes sont invalides.") from None


def plan_import(repo, company_id, kind, content, account_mappings=None):
    rows = parse_csv(content, kind)
    suggestions = suggest_categories(repo, rows)
    groups = defaultdict(list)
    for row in rows:
        source = source_identifier(row.card_label, kind)
        if not source:
            raise ImportProblem(
                "Ce relevé ne fournit pas de numéro de compte et de sous-compte exploitable. Choisissez le format « Relevé de compte chèques » comportant ces identifiants."
            )
        groups[source].append(row)
    accounts = repo.accounts(company_id)
    account_mappings = account_mappings or {}
    if any(source not in groups for source in account_mappings):
        raise ImportProblem(
            "Une affectation référence un sous-compte absent du relevé."
        )
    destinations = {account.id: account for account in accounts}
    for account_id in account_mappings.values():
        if account_id and (
            account_id not in destinations
            or destinations[account_id].kind != kind
            or destinations[account_id].archived
        ):
            raise ImportProblem(
                "Choisissez un compte actif du même type dans cette entreprise."
            )
    file_hash = hashlib.sha256(content).hexdigest()
    plan = []
    fingerprints = {}
    for source, entries in sorted(groups.items()):
        matches = [
            a
            for a in accounts
            if a.kind == kind and source in identifier_list(a.identifiers, kind)
        ]
        if source in account_mappings:
            manual_id = account_mappings[source]
            matches = [destinations[manual_id]] if manual_id else []
        account = matches[0] if len(matches) == 1 else None
        status = (
            "unmatched"
            if not matches
            else "ambiguous"
            if len(matches) > 1
            else "archived"
            if account.archived
            else "already_imported"
            if repo.imported_file(account.id, file_hash)
            else "ready"
        )
        if account and account.id not in fingerprints:
            fingerprints[account.id] = repo.fingerprints(account.id)
        existing = fingerprints.get(account.id, set()) if account else set()
        seen = set()
        public = []
        for row in entries:
            public.append(
                {
                    **row.public(),
                    **suggestions[row.line],
                    "possible_duplicate": row.fingerprint in existing,
                    "repeated_in_file": row.fingerprint in seen,
                }
            )
            seen.add(row.fingerprint)
        plan.append(
            {
                "source_identifier": source,
                "account": account,
                "status": status,
                "rows": entries,
                "transactions": public,
            }
        )
    return plan, file_hash


def commit_import(
    repo,
    storage,
    content,
    filename,
    plan,
    file_hash,
    selected_sources,
    allow_possible_duplicates,
    default_category_id="",
    categories="{}",
    allow_uncategorized=False,
):
    available = {group["source_identifier"]: group for group in plan}
    if not selected_sources or len(set(selected_sources)) != len(selected_sources):
        raise ImportProblem("Sélectionnez au moins un identifiant, sans répétition.")
    selected = []
    for source in selected_sources:
        group = available.get(source)
        if group is None:
            raise ImportProblem(f"Identifiant absent du relevé : {source}")
        if group["status"] != "ready":
            raise ImportProblem(
                f"Le groupe {source} n’est pas importable ({group['status']}).", 409
            )
        if not allow_possible_duplicates and any(
            row["possible_duplicate"] for row in group["transactions"]
        ):
            raise ImportProblem(
                "Doublons possibles : vérifiez l’aperçu et confirmez leur conservation.",
                409,
            )
        selected.append(group)
    selected_ids = set(selected_sources)
    for group in selected:
        siblings = {
            item["source_identifier"]
            for item in plan
            if item["account"]
            and item["account"].id == group["account"].id
            and item["status"] == "ready"
        }
        if not siblings.issubset(selected_ids):
            raise ImportProblem(
                "Les cartes d’un même compte présentes dans ce relevé doivent être importées ensemble."
            )
    category_names = import_categories(
        repo,
        [row for group in selected for row in group["rows"]],
        default_category_id,
        categories,
        allow_uncategorized,
    )
    # Several supplementary credit cards may point to a single account.
    destinations = {}
    for group in selected:
        account = group["account"]
        if account.id not in destinations:
            destinations[account.id] = {"account": account, "rows": []}
        destinations[account.id]["rows"].extend(group["rows"])
    stored = []
    imported = []
    try:
        for destination in destinations.values():
            account, rows = destination["account"], destination["rows"]
            batch_id = uid()
            key = f"statements/entreprise_{account.company_id}/compte_{account.id}/{batch_id}_{safe_filename(filename)}"
            storage.put(key, content)
            stored.append(key)
            repo.add(
                ImportBatch(
                    id=batch_id,
                    account_id=account.id,
                    filename=safe_filename(filename),
                    file_hash=file_hash,
                    storage_key=key,
                )
            )
            for row in rows:
                repo.add(
                    Transaction(
                        account_id=account.id,
                        import_id=batch_id,
                        date=date.fromisoformat(row.date),
                        description=row.description,
                        amount_cents=row.amount_cents,
                        bank_amount_cents=row.bank_amount_cents,
                        card_label=row.card_label,
                        kind=row.kind,
                        category=category_names.get(row.line, ""),
                        fingerprint=row.fingerprint,
                        raw_data=row.raw_data,
                        notes=row.notes,
                    )
                )
            imported.append(
                {
                    "id": batch_id,
                    "account_id": account.id,
                    "transaction_count": len(rows),
                }
            )
        repo.session.commit()
    except Exception as exc:
        repo.session.rollback()
        for key in stored:
            storage.delete(key)
        if isinstance(exc, IntegrityError):
            raise ImportProblem(
                "Un de ces fichiers a déjà été importé. Actualisez l’aperçu.", 409
            ) from exc
        raise
    return {
        "imports": imported,
        "account_count": len(imported),
        "transaction_count": sum(batch["transaction_count"] for batch in imported),
    }
