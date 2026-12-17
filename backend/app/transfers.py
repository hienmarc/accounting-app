"""Explicit pairing of two immutable bank entries; never merge or invent entries."""

from .models import Account, TransferLink
from .repository import Repository


class TransferError(ValueError):
    pass


def direction(transaction, account):
    if transaction.bank_amount_cents == 0:
        return None
    incoming = transaction.bank_amount_cents > 0
    if account.kind == "credit_card":
        incoming = not incoming
    return "incoming" if incoming else "outgoing"


class TransferService:
    def __init__(self, repo: Repository):
        self.repo = repo

    def candidates(self, transaction):
        if transaction.kind != "transfer" or self.repo.transfer_link(transaction.id):
            return []
        source = self.repo.get(Account, transaction.account_id)
        side = direction(transaction, source)
        if side is None:
            return []
        result = []
        for candidate in self.repo.transactions(company_id=source.company_id):
            if candidate.account_id == source.id or candidate.kind != "transfer":
                continue
            if candidate.amount_cents != transaction.amount_cents:
                continue
            target = self.repo.get(Account, candidate.account_id)
            if target.archived or direction(candidate, target) == side:
                continue
            if self.repo.transfer_link(candidate.id):
                continue
            result.append(candidate)
        return sorted(
            result, key=lambda t: (abs((t.date - transaction.date).days), t.date, t.id)
        )

    def pair(self, first, second):
        if first.id == second.id:
            raise TransferError(
                "Une transaction ne peut pas être associée à elle-même."
            )
        source = self.repo.get(Account, first.account_id)
        target = self.repo.get(Account, second.account_id)
        if source.id == target.id:
            raise TransferError(
                "Les deux transactions doivent appartenir à des comptes différents."
            )
        if source.company_id != target.company_id:
            raise TransferError("Les comptes doivent appartenir à la même entreprise.")
        if first.kind != "transfer" or second.kind != "transfer":
            raise TransferError(
                "Les deux transactions doivent être classées comme transferts."
            )
        if first.amount_cents <= 0 or first.amount_cents != second.amount_cents:
            raise TransferError(
                "Les deux montants doivent être identiques et non nuls."
            )
        side, other_side = direction(first, source), direction(second, target)
        if side is None or other_side is None or side == other_side:
            raise TransferError(
                "Un transfert sortant doit être associé à un transfert entrant."
            )
        if self.repo.transfer_link(first.id) or self.repo.transfer_link(second.id):
            raise TransferError(
                "Une de ces transactions est déjà associée à un transfert."
            )
        outgoing, incoming = (first, second) if side == "outgoing" else (second, first)
        return self.repo.add(
            TransferLink(
                outgoing_transaction_id=outgoing.id, incoming_transaction_id=incoming.id
            )
        )
