"""Strict, all-or-nothing CSV parsing. Original cells remain available for auditing."""

import csv
import hashlib
import io
import json
import re
import unicodedata
from dataclasses import asdict, dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation


class ImportError(ValueError):
    pass


@dataclass
class ParsedTransaction:
    date: str
    description: str
    amount_cents: int
    bank_amount_cents: int
    card_label: str
    kind: str
    fingerprint: str
    raw_data: str
    line: int
    source_category: str = ""
    notes: str = ""

    def public(self):
        return asdict(self)


def norm(value):
    return "".join(
        c
        for c in unicodedata.normalize("NFKD", value.lower())
        if not unicodedata.combining(c)
    ).strip()


def cents(value):
    v = value.strip().replace("\u00a0", "").replace(" ", "").replace("$", "")
    if not v:
        return 0
    if "," in v and "." not in v:
        v = v.replace(",", ".")
    else:
        v = v.replace(",", "")
    if v.startswith("(") and v.endswith(")"):
        v = "-" + v[1:-1]
    try:
        amount = Decimal(v)
        if (
            not amount.is_finite()
            or amount != amount.quantize(Decimal("0.01"))
            or abs(amount) > Decimal("9999999999.99")
        ):
            raise InvalidOperation
        return int(amount * 100)
    except (InvalidOperation, ValueError):
        raise ImportError(f"Montant invalide : {value}") from None


def parse_date(value):
    for fmt in ("%Y/%m/%d", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(value.strip(), fmt).date().isoformat()
        except ValueError:
            pass
    raise ImportError(
        f"Date invalide : {value} (attendu AAAA-MM-JJ, AAAA/MM/JJ ou JJ/MM/AAAA)"
    )


def csv_table(content: bytes):
    if b"\x00" in content:
        raise ImportError("Ce fichier n’est pas un CSV texte.")
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = content.decode("cp1252")
    try:
        dialect = csv.Sniffer().sniff(text[:8192], delimiters=",;\t")
        delimiter = dialect.delimiter
    except csv.Error:
        delimiter = ","
    try:
        rows = [
            (i, row)
            for i, row in enumerate(
                csv.reader(io.StringIO(text), delimiter=delimiter, strict=True), 1
            )
            if any(c.strip() for c in row)
        ]
    except csv.Error as exc:
        raise ImportError(f"CSV invalide : {exc}") from exc
    if not rows:
        raise ImportError("Le fichier ne contient aucune transaction.")
    return rows


def parse_column_mapping(value):
    try:
        mapping = json.loads(value)
    except (ValueError, TypeError):
        raise ImportError("L’association des colonnes est invalide.") from None
    fields = {
        "date",
        "description",
        "amount",
        "debit",
        "credit",
        "card_label",
        "category",
        "notes",
    }
    if (
        not isinstance(mapping, dict)
        or set(mapping) - fields
        or any(
            column is not None
            and (not isinstance(column, int) or isinstance(column, bool) or column < 0)
            for column in mapping.values()
        )
    ):
        raise ImportError("L’association des colonnes est invalide.")
    return mapping


def csv_columns(content: bytes):
    rows = csv_table(content)
    return {
        "columns": [
            cell.strip() or f"Colonne {index + 1}"
            for index, cell in enumerate(rows[0][1])
        ],
        "sample_rows": [row for _, row in rows[1:4]],
    }


def parse_mapped_csv(content: bytes, account_kind: str, mapping: dict):
    rows = csv_table(content)
    headers = rows[0][1]
    required = ("date", "description")
    if any(mapping.get(field) is None for field in required):
        raise ImportError("Associez une colonne à la date et à la description.")
    has_amount = mapping.get("amount") is not None
    has_any_split_amount = (
        mapping.get("debit") is not None or mapping.get("credit") is not None
    )
    has_split_amounts = (
        mapping.get("debit") is not None and mapping.get("credit") is not None
    )
    if (has_amount and has_any_split_amount) or (
        not has_amount and not has_split_amounts
    ):
        raise ImportError(
            "Associez soit un montant, soit les deux colonnes débit et crédit."
        )
    columns = [column for column in mapping.values() if column is not None]
    if len(columns) != len(set(columns)):
        raise ImportError("Chaque champ doit être associé à une colonne distincte.")
    if any(column >= len(headers) for column in columns):
        raise ImportError("Une colonne sélectionnée est absente du fichier.")
    data_rows = rows[1:]
    if not data_rows:
        raise ImportError("Le fichier ne contient aucune transaction.")
    result = []
    for line, row in data_rows:
        try:
            values = {
                field: row[column].strip() if column is not None else ""
                for field, column in mapping.items()
            }
            d = parse_date(values["date"])
            description = values["description"]
            if not description:
                raise ImportError("Description manquante")
            if len(description) > 2000:
                raise ImportError("Description ou identifiant de carte trop long")
            if has_amount:
                if not values["amount"]:
                    raise ImportError("Montant manquant")
                bank_amount = cents(values["amount"])
            else:
                if not values["debit"] and not values["credit"]:
                    raise ImportError("Montant manquant")
                debit = cents(values["debit"])
                credit = cents(values["credit"])
                if debit < 0 or credit < 0 or (debit and credit):
                    raise ImportError(
                        "Les colonnes débit et crédit doivent être positives et une seule peut être remplie."
                    )
                bank_amount = (
                    debit - credit if account_kind == "credit_card" else credit - debit
                )
            card = values.get("card_label", "")
            if len(card) > 255 or len(values.get("notes", "")) > 5000:
                raise ImportError("Libellé ou notes trop longs")
            signed = -bank_amount if account_kind == "credit_card" else bank_amount
            kind = "income" if signed >= 0 else "expense"
            label = norm(description)
            if (
                account_kind == "credit_card"
                and bank_amount < 0
                and any(word in label for word in ("paiement", "payment"))
            ):
                kind = "transfer"
            if account_kind == "checking" and (
                label.startswith("virement")
                or (
                    "paiement facture" in label
                    and any(
                        word in label
                        for word in ("visa", "mastercard", "carte de credit")
                    )
                )
            ):
                kind = "transfer"
            fingerprint = hashlib.sha256(
                json.dumps(
                    [d, description, bank_amount, card], ensure_ascii=False
                ).encode()
            ).hexdigest()
            result.append(
                ParsedTransaction(
                    d,
                    description,
                    abs(bank_amount),
                    bank_amount,
                    card,
                    kind,
                    fingerprint,
                    json.dumps(row, ensure_ascii=False),
                    line,
                    values.get("category", ""),
                    values.get("notes", ""),
                )
            )
        except (ImportError, IndexError) as exc:
            raise ImportError(f"Ligne {line} : {exc}") from exc
    if len(result) > 10000:
        raise ImportError("Maximum 10 000 transactions par import.")
    return result


def parse_csv(content: bytes, account_kind: str):
    if b"\x00" in content:
        raise ImportError("Ce fichier n’est pas un CSV texte.")
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = content.decode("cp1252")
    try:
        dialect = csv.Sniffer().sniff(text[:8192], delimiters=",;\t")
        delimiter = dialect.delimiter
    except csv.Error:
        delimiter = ","
    try:
        rows = [
            (i, row)
            for i, row in enumerate(
                csv.reader(io.StringIO(text), delimiter=delimiter, strict=True), 1
            )
            if any(c.strip() for c in row)
        ]
    except csv.Error as exc:
        raise ImportError(f"CSV invalide : {exc}") from exc
    if not rows:
        raise ImportError("Le fichier ne contient aucune transaction.")
    header = [norm(v) for v in rows[0][1]]
    aliases = {
        "date": ("date", "date de transaction", "transaction date"),
        "description": (
            "description",
            "libelle",
            "details",
            "description de la transaction",
        ),
        "amount": ("montant", "amount"),
        "debit": ("debit", "retrait", "retraits"),
        "credit": ("credit", "depot", "depots"),
    }
    columns = {
        k: next((header.index(a) for a in names if a in header), None)
        for k, names in aliases.items()
    }
    generic = columns["date"] is not None and columns["description"] is not None
    if generic:
        if columns["amount"] is None and (
            columns["debit"] is None or columns["credit"] is None
        ):
            raise ImportError(
                "Colonnes attendues : date, description, montant OU date, description, debit, credit."
            )
        rows = rows[1:]
    # Some exports use separate debit/credit columns (12 and 13),
    # while others put a signed amount in column 13 only.
    split_amounts = not generic and any(
        len(row) > 11 and row[11].strip() for _, row in rows
    )
    result = []
    for line, row in rows:
        try:
            if generic:
                d = parse_date(row[columns["date"]])
                description = row[columns["description"]].strip()
                card = ""
                if columns["amount"] is not None:
                    if not row[columns["amount"]].strip():
                        raise ImportError("Montant manquant")
                    bank_amount = cents(row[columns["amount"]])
                else:
                    if (
                        not row[columns["debit"]].strip()
                        and not row[columns["credit"]].strip()
                    ):
                        raise ImportError("Montant manquant")
                    debit, credit = (
                        cents(row[columns["debit"]]),
                        cents(row[columns["credit"]]),
                    )
                    if debit < 0 or credit < 0 or (debit and credit):
                        raise ImportError(
                            "Les colonnes débit et crédit doivent être positives et une seule peut être remplie."
                        )
                    bank_amount = (
                        debit - credit
                        if account_kind == "credit_card"
                        else credit - debit
                    )
            elif len(row) >= 14 and row[1].strip() and row[2].strip():
                if account_kind != "checking":
                    raise ImportError(
                        "Ce relevé de compte chèques doit être importé dans un compte de type chèques."
                    )
                if not row[0].strip():
                    raise ImportError("Titulaire du compte manquant")
                d, description = parse_date(row[3]), row[5].strip()
                card = f"{row[1].strip()} / {row[2].strip()}"
                if not row[7].strip() and not row[8].strip():
                    raise ImportError("Montant manquant")
                debit, credit = cents(row[7]), cents(row[8])
                if debit < 0 or credit < 0 or (debit and credit):
                    raise ImportError(
                        "Débit/crédit invalides : une seule colonne positive est attendue."
                    )
                bank_amount = credit - debit
            else:
                if (
                    len(row) < 13
                    or not row[0].strip()
                    or not re.match(r"^\d{4}/\d{2}/\d{2}$", row[3])
                ):
                    raise ImportError(
                        "Format non reconnu. Utiliser le format de carte fourni ou un CSV avec en-tête date,description,montant."
                    )
                if account_kind != "credit_card":
                    raise ImportError(
                        "Ce relevé de carte doit être importé dans un compte de type carte de crédit."
                    )
                card, d, description = (
                    row[0].strip(),
                    parse_date(row[3]),
                    row[5].strip(),
                )
                if split_amounts:
                    if not row[11].strip() and not row[12].strip():
                        raise ImportError("Montant manquant")
                    debit, credit = cents(row[11]), cents(row[12])
                    if debit and credit:
                        raise ImportError("Débit et crédit remplis sur la même ligne")
                    bank_amount = debit - abs(credit)
                else:
                    if not row[12].strip():
                        raise ImportError("Montant manquant")
                    bank_amount = cents(row[12])
            if not description:
                raise ImportError("Description manquante")
            if len(description) > 2000 or len(card) > 255:
                raise ImportError("Description ou identifiant de carte trop long")
            signed = -bank_amount if account_kind == "credit_card" else bank_amount
            kind = "income" if signed >= 0 else "expense"
            if (
                account_kind == "credit_card"
                and bank_amount < 0
                and any(w in norm(description) for w in ("paiement", "payment"))
            ):
                kind = "transfer"
            label = norm(description)
            if account_kind == "checking" and (
                label.startswith("virement")
                or (
                    "paiement facture" in label
                    and any(
                        word in label
                        for word in ("visa", "mastercard", "carte de credit")
                    )
                )
            ):
                kind = "transfer"
            fp = hashlib.sha256(
                json.dumps(
                    [d, description, bank_amount, card], ensure_ascii=False
                ).encode()
            ).hexdigest()
            result.append(
                ParsedTransaction(
                    d,
                    description,
                    abs(bank_amount),
                    bank_amount,
                    card,
                    kind,
                    fp,
                    json.dumps(row, ensure_ascii=False),
                    line,
                )
            )
        except (ImportError, IndexError) as exc:
            raise ImportError(f"Ligne {line} : {exc}") from exc
    if not result:
        raise ImportError("Le fichier ne contient aucune transaction.")
    if len(result) > 10000:
        raise ImportError("Maximum 10 000 transactions par import.")
    return result
