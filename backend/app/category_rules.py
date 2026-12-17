"""Simple, case-insensitive description rules; no SQL or user regex execution."""

from fnmatch import fnmatchcase


def like_pattern(pattern):
    parts = []
    index = 0
    while index < len(pattern):
        char = pattern[index]
        escaped = char == "\\" and index + 1 < len(pattern)
        if escaped:
            index += 1
            char = pattern[index]
        if not escaped and char == "%":
            parts.append("*")
        elif not escaped and char == "_":
            parts.append("?")
        else:
            parts.append({"*": "[*]", "?": "[?]", "[": "[[]"}.get(char, char))
        index += 1
    return "".join(parts)


def rule_matches(description, operator, pattern):
    description, pattern = description.casefold(), pattern.casefold()
    if operator == "contains":
        return pattern in description
    if operator == "startsWith":
        return description.startswith(pattern)
    if operator == "endsWith":
        return description.endswith(pattern)
    if operator == "like":
        return fnmatchcase(description, like_pattern(pattern))
    return False


def first_match(description, rules):
    return next(
        (
            r
            for r in rules
            if r.enabled and rule_matches(description, r.operator, r.pattern)
        ),
        None,
    )


def suggest_categories(repo, rows):
    rules = repo.category_rules()
    categories = {
        category.name.casefold(): category.id for category in repo.categories()
    }
    result = {}
    for row in rows:
        rule = first_match(row.description, rules) if row.kind == "expense" else None
        source_category_id = (
            categories.get(row.source_category.strip().casefold())
            if row.kind == "expense"
            else None
        )
        result[row.line] = {
            "suggested_category_id": (
                rule.category_id if rule else source_category_id or ""
            ),
            "category_rule": {
                "id": rule.id,
                "operator": rule.operator,
                "pattern": rule.pattern,
            }
            if rule
            else None,
        }
    return result
