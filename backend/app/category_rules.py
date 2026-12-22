"""Expense rules with case-insensitive descriptions and integer amounts."""

import operator
from fnmatch import fnmatchcase

COMPARISONS = {
    "eq": operator.eq,
    "lt": operator.lt,
    "gt": operator.gt,
    "lte": operator.le,
    "gte": operator.ge,
}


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


def first_match(description, rules, amount_cents=None):
    for rule in rules:
        if not rule.enabled:
            continue
        if rule.pattern and not rule_matches(description, rule.operator, rule.pattern):
            continue
        if rule.amount_operator:
            compare = COMPARISONS[rule.amount_operator]
            if amount_cents is None or not compare(amount_cents, rule.amount_cents):
                continue
        if rule.pattern or rule.amount_operator:
            return rule
    return None


def rule_conditions(rule):
    return {
        "id": rule.id,
        "operator": rule.operator,
        "pattern": rule.pattern,
        "amount_operator": rule.amount_operator,
        "amount_cents": rule.amount_cents,
    }


def suggest_categories(repo, rows):
    rules = repo.category_rules()
    categories = {
        category.name.casefold(): category.id for category in repo.categories()
    }
    result = {}
    for row in rows:
        rule = (
            first_match(row.description, rules, row.amount_cents)
            if row.kind == "expense"
            else None
        )
        source_category_id = (
            categories.get(row.source_category.strip().casefold())
            if row.kind == "expense"
            else None
        )
        result[row.line] = {
            "suggested_category_id": (
                rule.category_id if rule else source_category_id or ""
            ),
            "category_rule": rule_conditions(rule) if rule else None,
        }
    return result
