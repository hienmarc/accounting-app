"""Add optional expense amount conditions to category rules."""

import sqlalchemy as sa

from alembic import op

revision = "b58e204ac701"
down_revision = "9e6d3a12f4bc"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("category_rules", sa.Column("amount_operator", sa.String(3)))
    op.add_column("category_rules", sa.Column("amount_cents", sa.BigInteger()))


def downgrade():
    # Older versions would match every description for an empty pattern.
    op.execute(
        "UPDATE category_rules SET enabled = false WHERE amount_operator IS NOT NULL"
    )
    op.drop_column("category_rules", "amount_cents")
    op.drop_column("category_rules", "amount_operator")
