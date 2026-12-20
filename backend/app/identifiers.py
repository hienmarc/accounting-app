"""Canonical identifiers preserve account-number leading zeros."""

import re


def normalize_identifiers(value: str, kind: str) -> str:
    value = value.strip()
    if not value:
        return ""  # Existing/unconfigured accounts remain usable for manual imports.
    if kind == "checking":
        value = value.upper()
        if not re.fullmatch(r"[0-9]+-[A-Z0-9]+", value):
            raise ValueError(
                "Identifiant bancaire attendu : numéro-souscompte, par exemple 345243-EOP."
            )
        return value
    values = re.split(r"[,;\s]+", value)
    if any(not re.fullmatch(r"[0-9]{4}", item) for item in values):
        raise ValueError(
            "Utilisez les 4 derniers chiffres de la carte (plusieurs cartes : séparées par une virgule)."
        )
    return ", ".join(dict.fromkeys(values))


def identifier_list(value: str, kind: str) -> list[str]:
    try:
        normalized = normalize_identifiers(value, kind)
    except ValueError:
        return []  # Do not guess identifiers from legacy free-text account labels.
    return [v.strip() for v in normalized.split(",") if v.strip()]


def source_identifier(label: str, kind: str) -> str:
    if kind == "checking":
        match = re.fullmatch(r"\s*([0-9]+)\s*[/\-]\s*([A-Za-z0-9]+)\s*", label)
        return f"{match[1]}-{match[2].upper()}" if match else ""
    match = re.search(r"([0-9]{4})\s*$", label)
    return match[1] if match else ""
