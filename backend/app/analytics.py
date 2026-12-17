"""Chart summaries use the same filtered ledger entries as dashboard totals."""

from collections import defaultdict
from datetime import date, timedelta


def summarize_charts(transactions, start=None, end=None):
    financial = [t for t in transactions if t.kind in ("income", "expense")]
    daily = start is not None and end is not None and (end - start).days <= 62
    granularity = "day" if daily else "month"
    if not financial:
        return {"granularity": granularity, "timeline": [], "categories": []}

    totals = defaultdict(lambda: {"income_cents": 0, "expense_cents": 0})
    categories = defaultdict(int)
    for t in financial:
        bucket = t.date if daily else t.date.replace(day=1)
        totals[bucket][f"{t.kind}_cents"] += t.amount_cents
        if t.kind == "expense":
            categories[t.category.strip() or "Sans catégorie"] += t.amount_cents

    # Fill gaps so a month without imported movements is shown as zero.
    # Daily series cover the chosen dates; monthly series span actual data.
    cursor = start if daily else min(totals)
    last = end - timedelta(days=1) if daily else max(totals)
    timeline = []
    while cursor <= last:
        amounts = totals[cursor]
        timeline.append({"date": cursor.isoformat(), **amounts})
        if cursor == last:
            break
        cursor = (
            cursor + timedelta(days=1)
            if daily
            else date(cursor.year + (cursor.month == 12), cursor.month % 12 + 1, 1)
        )
    return {
        "granularity": granularity,
        "timeline": timeline,
        "categories": [
            {"category": category, "amount_cents": amount}
            for category, amount in sorted(
                categories.items(), key=lambda item: (-item[1], item[0])
            )
            if amount > 0
        ],
    }
