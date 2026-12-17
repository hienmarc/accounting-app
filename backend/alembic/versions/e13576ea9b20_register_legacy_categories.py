"""Register existing free-text categories in the global catalogue."""

from uuid import uuid4

import sqlalchemy as sa

from alembic import op

revision = "e13576ea9b20"
down_revision = "268127dd1675"
branch_labels = None
depends_on = None


def upgrade():
    connection = op.get_bind()
    names = (
        connection.execute(
            sa.text("SELECT DISTINCT category FROM transactions WHERE category <> ''")
        )
        .scalars()
        .all()
    )
    known = {
        name.casefold(): name
        for name in connection.execute(
            sa.text("SELECT name FROM expense_categories")
        ).scalars()
    }
    for previous in sorted(names):
        name = " ".join(previous.split())
        if name.casefold() == "sans catégorie".casefold():
            name = ""
        if name:
            canonical = known.get(name.casefold())
            if canonical is None:
                connection.execute(
                    sa.text(
                        "INSERT INTO expense_categories (id,name) VALUES (:id,:name)"
                    ),
                    {"id": str(uuid4()), "name": name},
                )
                known[name.casefold()] = name
            else:
                name = canonical
        if previous != name:
            connection.execute(
                sa.text("UPDATE transactions SET category=:new WHERE category=:old"),
                {"new": name, "old": previous},
            )


def downgrade():
    # Preserve user category definitions and transaction assignments.
    pass
