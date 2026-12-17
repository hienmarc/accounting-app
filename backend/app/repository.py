"""SQLAlchemy repository. Routes/services never build SQL or depend on SQLite."""

from sqlalchemy import MetaData, Table, func, inspect, select, update
from sqlalchemy.orm import Session

from .models import (
    Account,
    Base,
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
                columns = list(table.columns.keys())
                model_table = Base.metadata.tables.get(name)
                if model_table is not None:
                    model_columns = list(model_table.columns.keys())
                    if set(columns) == set(model_columns):
                        columns = model_columns
                rows = (
                    connection.execute(
                        select(table).order_by(*table.primary_key.columns)
                    )
                    .mappings()
                    .all()
                )
                result[name] = {
                    "columns": columns,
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
            select(Company).order_by(Company.name)
        ).all()

    def delete_company(self, company):
        accounts = self.session.scalars(
            select(Account).where(Account.company_id == company.id)
        ).all()
        account_ids = [account.id for account in accounts]
        imports = self.session.scalars(
            select(ImportBatch).where(ImportBatch.account_id.in_(account_ids))
        ).all()
        transactions = self.session.scalars(
            select(Transaction).where(Transaction.account_id.in_(account_ids))
        ).all()
        transaction_ids = [transaction.id for transaction in transactions]
        documents = self.session.scalars(
            select(Document).where(Document.transaction_id.in_(transaction_ids))
        ).all()
        transfer_links = self.session.scalars(
            select(TransferLink).where(
                (TransferLink.outgoing_transaction_id.in_(transaction_ids))
                | (TransferLink.incoming_transaction_id.in_(transaction_ids))
            )
        ).all()

        storage_keys = [
            item.storage_key for item in [*imports, *documents]
        ]
        for item in [*transfer_links, *documents]:
            self.remove(item)
        self.session.flush()
        for item in transactions:
            self.remove(item)
        self.session.flush()
        for item in imports:
            self.remove(item)
        self.session.flush()
        for item in accounts:
            self.remove(item)
        self.session.flush()
        self.remove(company)
        return storage_keys

    def accounts(self, company_id=None):
        stmt = select(Account).order_by(Account.name, Account.id)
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
