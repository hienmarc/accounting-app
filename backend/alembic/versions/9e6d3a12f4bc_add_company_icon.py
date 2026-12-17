"""Add an icon selection to companies."""

import sqlalchemy as sa

from alembic import op

revision = "9e6d3a12f4bc"
down_revision = "e13576ea9b20"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "companies",
        sa.Column(
            "icon",
            sa.String(length=32),
            server_default="building",
            nullable=False,
        ),
    )


def downgrade():
    op.drop_column("companies", "icon")
