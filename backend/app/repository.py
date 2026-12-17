"""SQLAlchemy repository. Routes/services never build SQL or depend on SQLite."""

from sqlalchemy import MetaData, Table, func, inspect, select, update
from sqlalchemy.orm import Session

from .models import (
    Account,
    CategoryRule,
    Company,
    Document,
    ExpenseCategory,
    ImportBatch,
    Transaction,
    TransferLink,
)


def export_snapshot(engine):
    """Read every table in one consistent, read-only database snapshot."""
    with engine.connect() as connection:
        if connection.dialect.name == "postgresql":
            connection = connection.execution_options(isolation_level="REPEATABLE READ")
        with connection.begin():
            if connection.dialect.name == "sqlite":
                # sqlite3 legacy transaction mode does not BEGIN for SELECTs.
                connection.exec_driver_sql("BEGIN")
            elif connection.dialect.name == "postgresql":
                connection.exec_driver_sql("SET TRANSACTION READ ONLY")
            metadata = MetaData()
            result = {}
            for name in sorted(inspect(connection).get_table_names()):
                table = Table(name, metadata, autoload_with=connection)
                rows = (
                    connection.execute(
                        select(table).order_by(*table.primary_key.columns)
                    )
                    .mappings()
                    .all()
                )
                result[name] = {
                    "columns": list(table.columns.keys()),
                    "rows": [dict(row) for row in rows],
                }
            return result


class Repository:
    def __init__(self, session: Session):
        self.session = session

    def get(self, model, id):
        return self.session.get(model, id)

    def add(self, obj):
        self.session.add(obj)
        self.session.flush()
        return obj

    def remove(self, obj):
        self.session.delete(obj)

    def companies(self):
        return self.session.scalars(
            select(Company).order_by(Company.archived, Company.name)
        ).all()

    def accounts(self, company_id=None):
        stmt = select(Account).order_by(Account.archived, Account.name, Account.id)
        if company_id is not None:
            stmt = stmt.where(Account.company_id == company_id)
        return self.session.scalars(stmt).all()

    def transactions(self, account_id=None, company_id=None, start=None, end=None):
        stmt = select(Transaction)
        if company_id:
            stmt = stmt.join(Account).where(Account.company_id == company_id)
        if account_id:
            stmt = stmt.where(Transaction.account_id == account_id)
        if start:
            stmt = stmt.where(Transaction.date >= start, Transaction.date < end)
        return self.session.scalars(
            stmt.order_by(Transaction.date.desc(), Transaction.id)
        ).all()

    def documents(self, transaction_id):
        return self.session.scalars(
            select(Document)
            .where(Document.transaction_id == transaction_id)
            .order_by(Document.created_at)
        ).all()

    def document_counts(self, ids):
        if not ids:
            return {}
        return dict(
            self.session.execute(
                select(Document.transaction_id, func.count())
                .where(Document.transaction_id.in_(ids))
                .group_by(Document.transaction_id)
            ).all()
        )

    def imports(self, account_id):
        return self.session.scalars(
            select(ImportBatch)
            .where(ImportBatch.account_id == account_id)
            .order_by(ImportBatch.created_at.desc())
        ).all()

    def imported_file(self, account_id, file_hash):
        return self.session.scalar(
            select(ImportBatch).where(
                ImportBatch.account_id == account_id, ImportBatch.file_hash == file_hash
            )
        )

    def fingerprints(self, account_id):
        return set(
            self.session.scalars(
                select(Transaction.fingerprint).where(
                    Transaction.account_id == account_id
                )
            ).all()
        )

    def import_transactions(self, import_id):
        return self.session.scalars(
            select(Transaction).where(Transaction.import_id == import_id)
        ).all()

    def transfer_link(self, transaction_id):
        return self.session.scalar(
            select(TransferLink).where(
                (TransferLink.outgoing_transaction_id == transaction_id)
                | (TransferLink.incoming_transaction_id == transaction_id)
            )
        )

    def categories(self):
        return self.session.scalars(
            select(ExpenseCategory).order_by(ExpenseCategory.name)
        ).all()

    def category_usage(self):
        return dict(
            self.session.execute(
                select(Transaction.category, func.count()).group_by(
                    Transaction.category
                )
            ).all()
        )

    def rename_category(self, previous, current):
        self.session.execute(
            update(Transaction)
            .where(Transaction.category == previous)
            .values(category=current)
        )

    def category_rules(self):
        return self.session.scalars(
            select(CategoryRule).order_by(
                CategoryRule.priority, CategoryRule.created_at, CategoryRule.id
            )
        ).all()
