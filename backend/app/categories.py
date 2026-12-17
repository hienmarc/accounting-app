"""Shared expense categories and explicit acknowledgement of uncategorized imports."""

import json

from .category_rules import suggest_categories


class CategoryError(ValueError):
    def __init__(self, message, status_code=422):
        super().__init__(message)
        self.status_code = status_code


def category_name(repo, value):
    value = " ".join(value.split())
    if not value or value.casefold() == "sans catégorie".casefold():
        return ""
    match = next(
        (c for c in repo.categories() if c.name.casefold() == value.casefold()), None
    )
    if not match:
        raise CategoryError(
            "Cette catégorie n’existe pas. Créez-la dans la page Catégories."
        )
    return match.name


def import_categories(
    repo, rows, default_category_id, overrides_json, allow_uncategorized
):
    try:
        overrides = json.loads(overrides_json)
        if not isinstance(overrides, dict) or any(
            not isinstance(key, str) or not isinstance(value, str)
            for key, value in overrides.items()
        ):
            raise ValueError
    except (ValueError, TypeError):
        raise CategoryError("La sélection des catégories est invalide.") from None
    categories = {c.id: c.name for c in repo.categories()}
    for value in [default_category_id, *overrides.values()]:
        if value and value not in categories:
            raise CategoryError(
                "Une catégorie sélectionnée n’existe plus. Actualisez l’aperçu."
            )
    suggestions = suggest_categories(repo, rows)
    names = {}
    for row in rows:
        if row.kind == "expense":
            selected = overrides.get(
                str(row.line),
                suggestions[row.line]["suggested_category_id"] or default_category_id,
            )
            names[row.line] = (
                categories[selected]
                if selected
                else category_name(repo, row.source_category)
            )
    missing = sum(not name for name in names.values())
    if missing and not allow_uncategorized:
        raise CategoryError(
            f"{missing} dépense(s) sans catégorie. Confirmez pour continuer avec « Sans catégorie ».",
            409,
        )
    return names
