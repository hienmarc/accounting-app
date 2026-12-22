"""Fill the bundled Excel template without rebuilding its charts or styles.

OOXML is a ZIP of XML parts. Only data cells, table bounds, presentation capacity
and the opening selection change. Formulas remain Excel formulas; Excel performs
the full recalculation on opening. No local Office installation is required.
"""

import io
import posixpath
import re
from copy import deepcopy
from datetime import date, datetime
from functools import lru_cache
from importlib.resources import files
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile

from .storage import safe_filename

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = {"x": MAIN}
ET.register_namespace("x", MAIN)
ET.register_namespace("r", REL)
TEMPLATE = files("app").joinpath("templates/compta_export.xlsx")
TRANSACTIONS = 2000
ACCOUNTS = 200
EXCEL_ROWS = 1_048_576
SUPPORTING_DOCUMENT_COLUMNS = ("filename", "relative_path", "transaction_id")
INVALID_XML = re.compile("[^\x09\x0a\x0d\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]")


class ExcelExportError(ValueError):
    pass


class ExcelSelectionNotFound(LookupError):
    pass


class ExcelTemplateValidationError(ValueError):
    pass


def select_export_data(
    snapshot, company_id, account_ids, start_date, end_date, *, include_files=True
):
    """Keep raw rows in scope and avoid dangling import/document/transfer keys."""
    companies = snapshot.get("companies", {}).get("rows", [])
    if company_id is not None and not any(c["id"] == company_id for c in companies):
        raise ExcelSelectionNotFound("Entreprise introuvable.")
    accounts = snapshot.get("accounts", {}).get("rows", [])
    if account_ids is not None:
        requested = set(account_ids)
        if not requested:
            raise ExcelExportError("Sélectionnez au moins un compte.")
        selected = [a for a in accounts if a["id"] in requested]
        if len(selected) != len(requested):
            raise ExcelSelectionNotFound("Un compte sélectionné est introuvable.")
        if company_id is not None and any(
            a["company_id"] != company_id for a in selected
        ):
            raise ExcelExportError(
                "Les comptes sélectionnés doivent appartenir à l’entreprise choisie."
            )
        accounts = selected
        companies = [
            c for c in companies if c["id"] in {a["company_id"] for a in accounts}
        ]
    if company_id is not None:
        companies = [c for c in companies if c["id"] == company_id]
        accounts = [a for a in accounts if a["company_id"] == company_id]
    ids = {a["id"] for a in accounts}
    txs = [
        t
        for t in snapshot.get("transactions", {}).get("rows", [])
        if t["account_id"] in ids
        and (
            start_date is None
            or start_date.isoformat() <= str(t["date"])[:10] <= end_date.isoformat()
        )
    ]
    tx_ids = {t["id"] for t in txs}
    import_ids = {t["import_id"] for t in txs}
    selected_rows = {"companies": companies, "accounts": accounts, "transactions": txs}
    selected_rows["imports"] = [
        r
        for r in snapshot.get("imports", {}).get("rows", [])
        if r["id"] in import_ids or (start_date is None and r["account_id"] in ids)
    ]
    selected_rows["documents"] = [
        r
        for r in snapshot.get("documents", {}).get("rows", [])
        if r["transaction_id"] in tx_ids
    ]
    selected_rows["supporting_documents"] = {
        "columns": list(SUPPORTING_DOCUMENT_COLUMNS),
        "rows": [
            {
                "filename": document["filename"],
                "relative_path": (
                    supporting_document_path(index, document["filename"])
                    if include_files else ""
                ),
                "transaction_id": document["transaction_id"],
            }
            for index, document in enumerate(selected_rows["documents"], 1)
        ],
    }
    selected_rows["transfer_links"] = [
        r
        for r in snapshot.get("transfer_links", {}).get("rows", [])
        if r["outgoing_transaction_id"] in tx_ids
        and r["incoming_transaction_id"] in tx_ids
    ]
    return {
        name: (
            selected_rows[name]
            if name == "supporting_documents"
            else {**data, "rows": selected_rows.get(name, data["rows"])}
        )
        for name, data in snapshot.items()
    } | {"supporting_documents": selected_rows["supporting_documents"]}


def supporting_document_path(index, filename):
    return f"justificatifs/{index:05d}_{safe_filename(filename)}"


def tag(name):
    return f"{{{MAIN}}}{name}"


def column(index):
    result = ""
    while index:
        index, digit = divmod(index - 1, 26)
        result = chr(65 + digit) + result
    return result


def cell_text(cell, shared_strings=()):
    if cell.get("t") == "inlineStr":
        return "".join(cell.itertext())
    value = cell.findtext("x:v", default="", namespaces=NS)
    if cell.get("t") == "s" and value:
        return shared_strings[int(value)]
    return value


def _shared_strings(archive):
    if "xl/sharedStrings.xml" not in archive.namelist():
        return ()
    root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
    return tuple("".join(item.itertext()) for item in root.findall("x:si", NS))


def write_value(cell, value, source=""):
    """Inline strings keep imported text literal, even when it starts with '='."""
    for child in list(cell):
        cell.remove(child)
    cell.attrib.pop("t", None)
    if value is None:
        return
    if isinstance(value, bool):
        value = int(value)
    if isinstance(value, (date, datetime)):
        value = value.isoformat()
    # Excel cannot store more than 15 significant decimal digits as a number.
    # Preserve the exact raw integer as text instead of silently rounding it.
    if isinstance(value, int) and len(str(abs(value))) > 15:
        value = str(value)
    if isinstance(value, (int, float)):
        ET.SubElement(cell, tag("v")).text = str(value)
        return
    value = str(value)
    if len(value.encode("utf-16-le", errors="surrogatepass")) // 2 > 32767:
        raise ExcelExportError(
            f"Export Excel impossible : {source} dépasse 32 767 caractères."
        )
    if INVALID_XML.search(value):
        raise ExcelExportError(
            f"Export Excel impossible : {source} contient un caractère non pris en charge."
        )
    cell.set("t", "inlineStr")
    inline = ET.SubElement(cell, tag("is"))
    ET.SubElement(
        inline, tag("t"), {"{http://www.w3.org/XML/1998/namespace}space": "preserve"}
    ).text = value


def set_cell(sheet, address, value):
    cell = sheet.find(f".//x:c[@r='{address}']", NS)
    if cell is None:
        raise ExcelExportError(f"Le modèle Excel ne contient pas la cellule {address}.")
    write_value(cell, value)


def relationships(archive, part):
    parent, name = posixpath.split(part)
    rel_path = posixpath.join(parent, "_rels", name + ".rels")
    if rel_path not in archive.namelist():
        return {}
    return {
        r.get("Id"): _relationship_target(parent, r.get("Target"))
        for r in ET.fromstring(archive.read(rel_path))
        if r.get("TargetMode") != "External"
    }


def _relationship_target(parent, target):
    return (
        target.lstrip("/")
        if target.startswith("/")
        else posixpath.normpath(posixpath.join(parent, target))
    )


def _workbook_parts(archive):
    workbook = ET.fromstring(archive.read("xl/workbook.xml"))
    workbook_rels = relationships(archive, "xl/workbook.xml")
    paths = {}
    for sheet in workbook.find("x:sheets", NS):
        name = sheet.get("name")
        relation_id = sheet.get(f"{{{REL}}}id")
        if not name or name in paths or relation_id not in workbook_rels:
            raise ExcelTemplateValidationError(
                "Le classeur contient des onglets ou des liens invalides."
            )
        paths[name] = workbook_rels[relation_id]
    return workbook, paths


def _inspect_data_sheets(archive):
    _, paths = _workbook_parts(archive)
    shared = _shared_strings(archive)
    schemas = {}
    for name, sheet_path in paths.items():
        if not name.startswith("D_"):
            continue
        sheet = ET.fromstring(archive.read(sheet_path))
        header_row = sheet.find("x:sheetData/x:row[@r='1']", NS)
        if header_row is None:
            raise ExcelTemplateValidationError(
                f"L’onglet « {name} » doit avoir ses en-têtes à la première ligne."
            )
        sheet_headers = tuple(
            cell_text(cell, shared)
            for cell in header_row.findall("x:c", NS)
        )
        parts = sheet.findall("x:tableParts/x:tablePart", NS)
        if len(parts) != 1:
            raise ExcelTemplateValidationError(
                f"L’onglet « {name} » doit contenir un seul tableau Excel."
            )
        sheet_rels = relationships(archive, sheet_path)
        table_path = sheet_rels.get(parts[0].get(f"{{{REL}}}id"))
        if not table_path:
            raise ExcelTemplateValidationError(
                f"Le tableau Excel de l’onglet « {name} » est introuvable."
            )
        table = ET.fromstring(archive.read(table_path))
        table_name = table.get("name", "")
        columns = tuple(
            column.get("name", "")
            for column in table.findall("x:tableColumns/x:tableColumn", NS)
        )
        while sheet_headers and not sheet_headers[-1]:
            sheet_headers = sheet_headers[:-1]
        if not columns or sheet_headers != columns:
            raise ExcelTemplateValidationError(
                f"Les en-têtes de l’onglet « {name} » doivent correspondre "
                "aux colonnes de son tableau Excel."
            )
        schemas[name] = {"table_name": table_name, "columns": columns}
    return schemas


@lru_cache(maxsize=1)
def data_sheet_schema():
    with TEMPLATE.open("rb") as stream, ZipFile(stream) as archive:
        schemas = _inspect_data_sheets(archive)
    return tuple(
        {
            "sheet_name": name,
            "table_name": schema["table_name"],
            "columns": schema["columns"],
        }
        for name, schema in schemas.items()
    )


def compatible_columns(sheet, headers, columns):
    # Custom workbooks from before v0.9 keep their original seven columns.
    return headers == columns or (
        sheet == "D_category_rules"
        and (*headers, "amount_operator", "amount_cents") == tuple(columns)
    )


def validate_template(content):
    try:
        with ZipFile(io.BytesIO(content)) as archive:
            infos = archive.infolist()
            if (
                len(infos) > 2000
                or sum(info.file_size for info in infos) > 100 * 1024 * 1024
                or len({info.filename for info in infos}) != len(infos)
            ):
                raise ExcelTemplateValidationError(
                    "Le classeur Excel est trop complexe ou contient des entrées en double."
                )
            if archive.testzip() is not None:
                raise ExcelTemplateValidationError(
                    "Le fichier Excel est endommagé."
                )
            actual = _inspect_data_sheets(archive)
    except ExcelTemplateValidationError:
        raise
    except (
        AttributeError,
        BadZipFile,
        IndexError,
        KeyError,
        NotImplementedError,
        OSError,
        ET.ParseError,
        RuntimeError,
        TypeError,
        ValueError,
    ):
        raise ExcelTemplateValidationError(
            "Le fichier doit être un classeur Excel .xlsx valide avec des onglets DATA."
        ) from None

    expected = {
        schema["sheet_name"]: {
            "table_name": schema["table_name"],
            "columns": schema["columns"],
        }
        for schema in data_sheet_schema()
    }
    missing = expected.keys() - actual.keys()
    extra = actual.keys() - expected.keys()
    if missing or extra:
        details = []
        if missing:
            details.append("onglets manquants : " + ", ".join(sorted(missing)))
        if extra:
            details.append("onglets DATA inconnus : " + ", ".join(sorted(extra)))
        raise ExcelTemplateValidationError(
            "Le classeur ne respecte pas le schéma DATA requis (" + "; ".join(details) + ")."
        )
    for name, required in expected.items():
        current = actual[name]
        if current["table_name"] != required["table_name"]:
            raise ExcelTemplateValidationError(
                f"Le tableau de « {name} » doit se nommer « {required['table_name']} »."
            )
        if not compatible_columns(name, current["columns"], required["columns"]):
            raise ExcelTemplateValidationError(
                f"Les colonnes de « {name} » doivent être exactement : "
                + ", ".join(required["columns"])
                + "."
            )


def data_only_template():
    patches = {}
    with TEMPLATE.open("rb") as stream, ZipFile(stream) as archive:
        workbook, paths = _workbook_parts(archive)
        _inspect_data_sheets(archive)
        shared = _shared_strings(archive)
        schemas = data_sheet_schema()
        first_data_sheet = schemas[0]["sheet_name"]
        sheets_node = workbook.find("x:sheets", NS)
        sheet_rel_ids = {
            sheet.get(f"{{{REL}}}id")
            for sheet in sheets_node
            if sheet.get("name", "").startswith("D_")
        }
        for sheet in list(sheets_node):
            if not sheet.get("name", "").startswith("D_"):
                sheets_node.remove(sheet)
            else:
                sheet.attrib.pop("state", None)
        defined_names = workbook.find("x:definedNames", NS)
        if defined_names is not None:
            workbook.remove(defined_names)
        book_views = workbook.find("x:bookViews", NS)
        if book_views is not None:
            for view in book_views:
                view.set("activeTab", "0")

        rels_path = "xl/_rels/workbook.xml.rels"
        rels = ET.fromstring(archive.read(rels_path))
        for relationship in list(rels):
            if relationship.get("Type", "").endswith("/worksheet") and (
                relationship.get("Id") not in sheet_rel_ids
            ):
                rels.remove(relationship)
        patches["xl/workbook.xml"] = workbook
        patches[rels_path] = rels

        for schema in schemas:
            name = schema["sheet_name"]
            sheet_path = paths[name]
            sheet = ET.fromstring(archive.read(sheet_path))
            sheet_views = sheet.find("x:sheetViews", NS)
            if sheet_views is not None:
                for view in sheet_views:
                    if name == first_data_sheet:
                        view.set("tabSelected", "1")
                    else:
                        view.attrib.pop("tabSelected", None)
            table_part = sheet.find("x:tableParts/x:tablePart", NS)
            table_rels_path = posixpath.join(
                posixpath.dirname(sheet_path),
                "_rels",
                posixpath.basename(sheet_path) + ".rels",
            )
            table_rels = ET.fromstring(archive.read(table_rels_path))
            table_relation = next(
                relation
                for relation in table_rels
                if relation.get("Id") == table_part.get(f"{{{REL}}}id")
            )
            table_path = _relationship_target(
                posixpath.dirname(sheet_path), table_relation.get("Target")
            )
            table = ET.fromstring(archive.read(table_path))
            fill_raw(
                sheet,
                table,
                {"columns": list(schema["columns"]), "rows": []},
                name,
                shared,
            )
            patches[sheet_path] = sheet
            patches[table_rels_path] = table_rels
            patches[table_path] = table

        keep_parts = {
            "[Content_Types].xml",
            "_rels/.rels",
            "xl/workbook.xml",
            rels_path,
        }
        root_rels = ET.fromstring(archive.read("_rels/.rels"))
        for relation in root_rels:
            if relation.get("TargetMode") != "External":
                keep_parts.add(
                    _relationship_target("", relation.get("Target", ""))
                )
        for relation in rels:
            if (
                relation.get("Type", "").endswith("/worksheet")
                and relation.get("Id") not in sheet_rel_ids
            ):
                continue
            if relation.get("TargetMode") != "External":
                keep_parts.add(
                    _relationship_target("xl", relation.get("Target", ""))
                )
        for schema in schemas:
            sheet_path = paths[schema["sheet_name"]]
            keep_parts.add(sheet_path)
            table_rels_path = posixpath.join(
                posixpath.dirname(sheet_path),
                "_rels",
                posixpath.basename(sheet_path) + ".rels",
            )
            keep_parts.add(table_rels_path)
            table_rels = patches[table_rels_path]
            for relation in table_rels:
                if relation.get("TargetMode") != "External":
                    keep_parts.add(
                        _relationship_target(
                            posixpath.dirname(sheet_path), relation.get("Target", "")
                        )
                    )

        content_types = ET.fromstring(archive.read("[Content_Types].xml"))
        for override in list(content_types):
            part_name = override.get("PartName", "").lstrip("/")
            if part_name and part_name not in keep_parts:
                content_types.remove(override)
        patches["[Content_Types].xml"] = content_types

        output = io.BytesIO()
        with ZipFile(output, "w", compression=ZIP_DEFLATED) as result:
            for part in archive.infolist():
                if part.filename not in keep_parts:
                    continue
                payload = (
                    ET.tostring(
                        patches[part.filename], encoding="utf-8", xml_declaration=True
                    )
                    if part.filename in patches
                    else archive.read(part.filename)
                )
                result.writestr(part, payload)
    return output.getvalue()


def resize_table(table, reference):
    table.set("ref", reference)
    auto_filter = table.find("x:autoFilter", NS)
    if auto_filter is not None:
        auto_filter.set("ref", reference)


def fill_raw(sheet, table, source, name, shared_strings=()):
    data = sheet.find("x:sheetData", NS)
    original_rows = list(data)
    if not original_rows:
        raise ExcelTemplateValidationError(
            f"L’onglet « D_{name} » ne contient pas d’en-têtes."
        )
    header = original_rows[0]
    sample = original_rows[1] if len(original_rows) > 1 else header
    expected = [cell_text(c, shared_strings) for c in header]
    if not compatible_columns(f"D_{name}", expected, source["columns"]):
        raise ExcelExportError(
            f"Le modèle Excel doit être mis à jour : colonnes différentes pour {name}."
        )
    styles = [c.get("s") for c in sample]
    for row in list(data)[1:]:
        data.remove(row)
    rows = source["rows"]
    for number, record in enumerate(rows or [{}], 2):
        row = ET.SubElement(data, tag("row"), {"r": str(number)})
        for index, field in enumerate(expected, 1):
            attrs = {"r": f"{column(index)}{number}"}
            if styles[index - 1] is not None:
                attrs["s"] = styles[index - 1]
            cell = ET.SubElement(row, tag("c"), attrs)
            write_value(cell, record.get(field), f"{name}.{field}, ligne {number}")
    resize_table(table, f"A1:{column(len(expected))}{max(2, len(rows) + 1)}")


def grow_presentation(sheet, table, original_capacity, capacity, raw_name, last_column):
    if capacity == original_capacity:
        return
    data = sheet.find("x:sheetData", NS)
    original_last = original_capacity + 6
    sample = data.find(f"x:row[@r='{original_last}']", NS)
    for number in range(original_last + 1, capacity + 7):
        row = deepcopy(sample)
        row.set("r", str(number))
        for cell in row:
            cell.set("r", re.sub(r"\d+$", str(number), cell.get("r")))
            formula = cell.find("x:f", NS)
            if formula is None:
                continue
            # Only the known row references and positional INDEX arguments in
            # the template's last record move. Absolute selector cells stay fixed.
            formula.text = (
                re.sub(
                    rf"(\$?[A-Z]{{1,3}}){original_last}\b",
                    lambda match, number=number: f"{match[1]}{number}",
                    formula.text,
                )
                .replace(f"],{original_capacity})", f"],{number - 6})")
                .replace(
                    f"IF({original_capacity}>ROWS(raw_{raw_name}[id])",
                    f"IF({number - 6}>ROWS(raw_{raw_name}[id])",
                )
            )
        data.append(row)
    resize_table(table, f"B6:{last_column}{capacity + 6}")


def write_formula(cell, formula):
    write_value(cell, None)
    ET.SubElement(cell, tag("f")).text = formula


def monthly_presentation(sheet, first, last, tx_capacity):
    """Build one month per row for the full exported period, across years."""
    data = sheet.find("x:sheetData", NS)
    sample = deepcopy(data.find("x:row[@r='8']", NS))
    total = deepcopy(data.find("x:row[@r='20']", NS))
    note = deepcopy(data.find("x:row[@r='23']", NS))
    for row in list(data):
        if int(row.get("r")) >= 8:
            data.remove(row)
    months = (last.year - first.year) * 12 + last.month - first.month + 1

    def ref(c):
        return f"'Journal'!${c}$7:${c}${tx_capacity + 6}"

    names = (
        "janvier",
        "février",
        "mars",
        "avril",
        "mai",
        "juin",
        "juillet",
        "août",
        "septembre",
        "octobre",
        "novembre",
        "décembre",
    )
    for offset in range(months):
        number = offset + 8
        year, month = divmod(first.year * 12 + first.month - 1 + offset, 12)
        month += 1
        row = deepcopy(sample)
        row.set("r", str(number))
        for cell in row:
            col = re.sub(r"\d+$", "", cell.get("r"))
            cell.set("r", f"{col}{number}")
            write_value(cell, None)
            if col == "B":
                write_value(cell, f"{names[month - 1]} {year}")
            elif col == "I":
                write_formula(cell, f"DATE({year},{month},1)")
            elif col in "CDEFGH":
                criteria = f'{ref("E")},\'Synthèse\'!$C$5,{ref("G")},">="&I{number},{ref("G")},"<"&EDATE(I{number},1)'
                if col in ("C", "D"):
                    kind = "income" if col == "C" else "expense"
                    expression = f'SUMIFS({ref("K")},{criteria},{ref("I")},"{kind}")'
                elif col == "E":
                    expression = f"C{number}-D{number}"
                else:
                    extra = (
                        ""
                        if col == "F"
                        else f',{ref("I")},"transfer"'
                        if col == "G"
                        else f',{ref("I")},"expense",{ref("M")},0'
                    )
                    expression = f"COUNTIFS({criteria}{extra})"
                write_formula(cell, f"IF('Synthèse'!$J$5,{expression},\"\")")
        data.append(row)
    total_row = months + 8
    total.set("r", str(total_row))
    for cell in total:
        col = re.sub(r"\d+$", "", cell.get("r"))
        cell.set("r", f"{col}{total_row}")
        write_value(cell, None)
        if col == "B":
            write_value(cell, "Total de la période")
        elif col in "CDEFGH":
            write_formula(
                cell, f"IF('Synthèse'!$J$5,SUM({col}8:{col}{total_row - 1}),\"\")"
            )
    data.append(total)
    note.set("r", str(total_row + 3))
    for cell in note:
        cell.set("r", re.sub(r"\d+$", str(total_row + 3), cell.get("r")))
    data.append(note)
    return total_row


def fill_template(
    snapshot, company_id=None, account_ids=None, start_date=None, end_date=None,
    *, include_files=True,
):
    snapshot = select_export_data(
        snapshot, company_id, account_ids, start_date, end_date, include_files=include_files
    )
    companies = snapshot.get("companies", {}).get("rows", [])
    if company_id is None and companies:
        company_id = min(companies, key=lambda c: (c["name"], c["id"]))["id"]
    txs = snapshot.get("transactions", {}).get("rows", [])
    accounts = snapshot.get("accounts", {}).get("rows", [])
    dates = [date.fromisoformat(str(t["date"])[:10]) for t in txs]
    first = start_date or (min(dates) if dates else date.today())
    last = end_date or (max(dates) if dates else first)
    if first.year < 1900 or last.year > 9998:
        raise ExcelExportError(
            "La période de présentation Excel doit être comprise entre 1900 et 9998."
        )
    tx_capacity = max(TRANSACTIONS, len(txs))
    account_capacity = max(ACCOUNTS, len(accounts))
    if max(tx_capacity, account_capacity) + 6 > EXCEL_ROWS:
        raise ExcelExportError(
            "L’export dépasse le nombre de lignes pris en charge par Excel."
        )
    if any(len(t["rows"]) + 1 > EXCEL_ROWS for t in snapshot.values()):
        raise ExcelExportError(
            "Une table dépasse le nombre de lignes pris en charge par Excel."
        )

    with TEMPLATE.open("rb") as stream, ZipFile(stream) as archive:
        shared = _shared_strings(archive)
        book = ET.fromstring(archive.read("xl/workbook.xml"))
        book_rels = relationships(archive, "xl/workbook.xml")
        paths = {
            s.get("name"): book_rels[s.get(f"{{{REL}}}id")]
            for s in book.find("x:sheets", NS)
        }
        sheets = {n: ET.fromstring(archive.read(p)) for n, p in paths.items()}
        expected = {n.removeprefix("D_") for n in sheets if n.startswith("D_")}
        unknown = set(snapshot) - expected
        missing = expected - set(snapshot) - {"alembic_version"}
        if unknown or missing:
            raise ExcelExportError(
                "Le modèle Excel doit être mis à jour pour les tables : "
                + ", ".join(sorted(unknown | missing))
            )
        table_paths, tables = {}, {}
        for name, sheet in sheets.items():
            rels = relationships(archive, paths[name])
            for part in sheet.findall("x:tableParts/x:tablePart", NS):
                path = rels[part.get(f"{{{REL}}}id")]
                table_paths[name] = path
                tables[name] = ET.fromstring(archive.read(path))
        for name in expected:
            source = snapshot.get(name, {"columns": ["version_num"], "rows": []})
            fill_raw(
                sheets["D_" + name],
                tables["D_" + name],
                source,
                name,
                shared,
            )

        grow_presentation(
            sheets["Journal"],
            tables["Journal"],
            TRANSACTIONS,
            tx_capacity,
            "transactions",
            "Q",
        )
        grow_presentation(
            sheets["Par compte"],
            tables["Par compte"],
            ACCOUNTS,
            account_capacity,
            "accounts",
            "J",
        )
        # Raw rows already match the requested dates and accounts. The company
        # selector remains available for multi-company exports, without mixing currencies.
        for row in sheets["Journal"].findall("x:sheetData/x:row", NS):
            number = int(row.get("r"))
            if number >= 7:
                document_count = (
                    f"COUNTIFS(raw_supporting_documents[transaction_id],B{number})"
                )
                workbook_directory = (
                    f'LEFT(CELL("filename",A{number}),'
                    f'FIND("[",CELL("filename",A{number}))-1)'
                )
                raw_file_uri = (
                    f'IF(INFO("system")="pcdos",'
                    f'"file:///"&SUBSTITUTE({workbook_directory},CHAR(92),"/"),'
                    f'IF(LEFT({workbook_directory},1)="/",'
                    f'"file://"&{workbook_directory},'
                    f'"file:///Volumes/"&SUBSTITUTE({workbook_directory},":","/")))'
                )
                file_uri = (
                    f'SUBSTITUTE(SUBSTITUTE(SUBSTITUTE({raw_file_uri},'
                    f'"%","%25")," ","%20"),"#","%23")'
                )
                write_formula(
                    row.find(f"x:c[@r='M{number}']", NS),
                    f'IF(B{number}="","",IF({document_count}=0,0,'
                    f'HYPERLINK({file_uri}&'
                    f'INDEX(raw_supporting_documents[relative_path],'
                    f'MATCH(B{number},raw_supporting_documents[transaction_id],0)),'
                    f'{document_count})))'
                    if include_files
                    else f'IF(B{number}="","",{document_count})',
                )
                write_formula(
                    row.find(f"x:c[@r='N{number}']", NS),
                    f'IF(B{number}="","",E{number}=\'Synthèse\'!$C$5)',
                )
        total_row = monthly_presentation(sheets["Mensuel"], first, last, tx_capacity)
        for name in ("Mensuel", "Par compte", "Contrôles"):
            for formula in sheets[name].findall(".//x:f", NS):
                formula.text = (
                    re.sub(
                        rf"('Journal'!\$[A-Z]+\$7:\$[A-Z]+\$){TRANSACTIONS + 6}\b",
                        lambda m: f"{m[1]}{tx_capacity + 6}",
                        formula.text,
                    )
                    .replace(f"G7:G{ACCOUNTS + 6}", f"G7:G{account_capacity + 6}")
                    .replace(f"H7:H{ACCOUNTS + 6}", f"H7:H{account_capacity + 6}")
                )
                if name == "Contrôles":
                    formula.text = formula.text.replace(
                        "'Mensuel'!C20", f"'Mensuel'!C{total_row}"
                    ).replace("'Mensuel'!D20", f"'Mensuel'!D{total_row}")
        for formula in sheets["Synthèse"].findall(".//x:f", NS):
            for raw, old, new in (
                ("transactions", TRANSACTIONS, tx_capacity),
                ("accounts", ACCOUNTS, account_capacity),
            ):
                formula.text = re.sub(
                    rf"(COUNTA\(raw_{raw}\[id\]\)(?:<=|>)){old}\b",
                    lambda m, new=new: f"{m[1]}{new}",
                    formula.text,
                )
        set_cell(sheets["Synthèse"], "C5", company_id)
        set_cell(sheets["Synthèse"], "B2", "Compta — synthèse de l’export")
        set_cell(sheets["Synthèse"], "B6", "Période exportée")
        period_label = (
            f"{start_date.isoformat()} au {end_date.isoformat()}"
            if start_date
            else "Toutes les dates"
        )
        set_cell(sheets["Synthèse"], "C6", period_label)
        set_cell(sheets["Synthèse"], "B12", "Résultats de la période")
        set_cell(sheets["Synthèse"], "B19", "Transactions de la période")
        set_cell(sheets["Synthèse"], "B20", "Transferts de la période")
        set_cell(sheets["Par compte"], "B2", "Résultats par compte")
        set_cell(
            sheets["Synthèse"],
            "B27",
            "Voir START.HERE pour les paramètres et le périmètre de cet export.",
        )
        syn = sheets["Synthèse"]
        syn.find(".//x:c[@r='C6']", NS).set(
            "s", syn.find(".//x:c[@r='C7']", NS).get("s")
        )
        status = syn.find(".//x:c[@r='C9']/x:f", NS)
        status.text = status.text.replace(
            "Modèle vide : charger les données", "Aucune transaction dans la sélection"
        )
        for address, col in (("C14", "C"), ("C15", "D"), ("C19", "F"), ("C20", "G")):
            write_formula(
                syn.find(f".//x:c[@r='{address}']", NS),
                f"IF($J$5,SUM('Mensuel'!{col}8:{col}{total_row - 1}),\"\")",
            )
        write_formula(
            syn.find(".//x:c[@r='J5']", NS),
            f'AND(C5<>"",COUNTIFS(raw_companies[id],C5)=1,COUNTA(raw_transactions[id])<={tx_capacity},COUNTA(raw_accounts[id])<={account_capacity})',
        )
        validations = syn.find("x:dataValidations", NS)
        if validations is not None:
            for validation in list(validations):
                if validation.get("sqref") == "C6":
                    validations.remove(validation)
            validations.set("count", str(len(validations)))
        set_cell(
            sheets["Journal"],
            "B5",
            f"Transactions de la sélection exportée. Capacité : {tx_capacity} transactions. Filtrer les colonnes.",
        )
        set_cell(sheets["Contrôles"], "D7", f"≤ {tx_capacity}")
        set_cell(sheets["Contrôles"], "D8", f"≤ {account_capacity}")
        guide = sheets["START.HERE"]
        set_cell(
            guide,
            "C32",
            f"{tx_capacity} transactions et {account_capacity} comptes, toutes entreprises confondues.",
        )
        set_cell(
            guide,
            "C34",
            f"Étendre les plages Journal finissant à {tx_capacity + 6} dans Mensuel, Par compte et Contrôles.",
        )
        set_cell(
            guide,
            "C35",
            f"Étendre vue_comptes et ses formules. Étendre les plages de Contrôles finissant à {account_capacity + 6}.",
        )
        set_cell(
            guide,
            "C7",
            f"Cet export est limité aux entreprises et comptes sélectionnés. Période : {period_label}.",
        )
        set_cell(
            guide,
            "C8",
            "Le ZIP contient les justificatifs sélectionnés dans justificatifs/. Les chemins sont listés dans D_supporting_documents ; la colonne Justificatifs (#) du Journal ouvre le premier fichier de la transaction."
            if include_files
            else "Le Journal indique le nombre de justificatifs. Les fichiers ne sont pas inclus dans cet export Excel.",
        )
        set_cell(
            guide,
            "C21",
            "Textes littéraux. Les entiers de plus de 15 chiffres sont exportés en texte pour conserver leur précision.",
        )
        set_cell(
            guide,
            "C12",
            "Les présentations couvrent la période exportée. L’entreprise affichée reste sélectionnable en Synthèse C5.",
        )
        set_cell(
            guide,
            "C53",
            "Schéma de Compta. Catégories et règles globales incluses. Liaisons de transferts incluses si leurs deux transactions sont exportées.",
        )
        chart_path = "xl/drawings/charts/chart1.xml"
        chart = ET.fromstring(archive.read(chart_path))
        if total_row == 9:
            chart_ns = "http://schemas.openxmlformats.org/drawingml/2006/chart"
            for marker in chart.findall(f".//{{{chart_ns}}}marker"):
                marker.find(f"{{{chart_ns}}}symbol").set("val", "circle")
                ET.SubElement(marker, f"{{{chart_ns}}}size", {"val": "5"})
        for formula in chart.findall(
            ".//{http://schemas.openxmlformats.org/drawingml/2006/chart}f"
        ):
            formula.text = re.sub(
                r"(\$[BCD]\$)19\b", lambda m: f"{m[1]}{total_row - 1}", formula.text
            )

        # Do not retain the empty template's cached results after inserting data.
        # Excel recalculates all formulas and source-linked charts on opening.
        for sheet in sheets.values():
            for cell in sheet.findall(".//x:c", NS):
                if cell.find("x:f", NS) is not None:
                    cell.attrib.pop("t", None)
                    for value in cell.findall("x:v", NS):
                        cell.remove(value)
            dimension = sheet.find("x:dimension", NS)
            if dimension is not None:
                sheet.remove(dimension)
        calc = book.find("x:calcPr", NS)
        if calc is None:
            calc = ET.SubElement(book, tag("calcPr"))
        calc.attrib.update(calcMode="auto", fullCalcOnLoad="1", forceFullCalc="1")
        patches = {"xl/workbook.xml": book}
        patches[chart_path] = chart
        patches.update({paths[n]: sheet for n, sheet in sheets.items()})
        patches.update({table_paths[n]: table for n, table in tables.items()})
        output = io.BytesIO()
        with ZipFile(output, "w", compression=ZIP_DEFLATED) as result:
            for part in archive.infolist():
                payload = (
                    ET.tostring(
                        patches[part.filename], encoding="utf-8", xml_declaration=True
                    )
                    if part.filename in patches
                    else archive.read(part.filename)
                )
                result.writestr(part, payload)
        return output.getvalue()


def fill_custom_template(
    snapshot, content, company_id=None, account_ids=None, start_date=None, end_date=None,
    *, include_files=True,
):
    validate_template(content)
    snapshot = select_export_data(
        snapshot, company_id, account_ids, start_date, end_date, include_files=include_files
    )
    if any(len(table["rows"]) + 1 > EXCEL_ROWS for table in snapshot.values()):
        raise ExcelExportError(
            "Une table dépasse le nombre de lignes pris en charge par Excel."
        )

    patches = {}
    with ZipFile(io.BytesIO(content)) as archive:
        workbook, paths = _workbook_parts(archive)
        shared = _shared_strings(archive)
        for schema in data_sheet_schema():
            sheet_name = schema["sheet_name"]
            table_name = sheet_name.removeprefix("D_")
            sheet_path = paths[sheet_name]
            sheet = ET.fromstring(archive.read(sheet_path))
            table_part = sheet.find("x:tableParts/x:tablePart", NS)
            table_path = relationships(archive, sheet_path)[
                table_part.get(f"{{{REL}}}id")
            ]
            table = ET.fromstring(archive.read(table_path))
            source = snapshot.get(
                table_name,
                {"columns": list(schema["columns"]), "rows": []},
            )
            fill_raw(sheet, table, source, table_name, shared)
            dimension = sheet.find("x:dimension", NS)
            if dimension is not None:
                sheet.remove(dimension)
            patches[sheet_path] = sheet
            patches[table_path] = table

        calc = workbook.find("x:calcPr", NS)
        if calc is None:
            calc = ET.SubElement(workbook, tag("calcPr"))
        calc.attrib.update(calcMode="auto", fullCalcOnLoad="1", forceFullCalc="1")
        patches["xl/workbook.xml"] = workbook

        output = io.BytesIO()
        with ZipFile(output, "w", compression=ZIP_DEFLATED) as result:
            for part in archive.infolist():
                payload = (
                    ET.tostring(
                        patches[part.filename], encoding="utf-8", xml_declaration=True
                    )
                    if part.filename in patches
                    else archive.read(part.filename)
                )
                result.writestr(part, payload)
    return output.getvalue()
