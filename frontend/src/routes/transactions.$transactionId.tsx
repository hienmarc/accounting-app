import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft } from "lucide-react";
import {
  api,
  json,
  useApi,
  money,
  dateLabel,
  type TransactionDetail,
  type Account,
  type Company,
  type ExpenseCategory,
} from "../api";
import { ErrorBox, HelpTip, Loading } from "../components/ui";
import { DocumentsPanel } from "../components/documents";
import { TransferPanel } from "../components/transfers";
export const Route = createFileRoute("/transactions/$transactionId")({
  component: TransactionPage,
});
function TransactionPage() {
  const { transactionId } = Route.useParams(),
    transaction = useApi<TransactionDetail>(`/transactions/${transactionId}`);
  const t = transaction.data,
    account = useApi<Account>(t ? `/accounts/${t.account_id}` : null),
    company = useApi<Company>(
      account.data ? `/companies/${account.data.company_id}` : null,
    );
  const categories = useApi<ExpenseCategory[]>("/categories");
  const [kind, setKind] = useState("expense"),
    [category, setCategory] = useState(""),
    [notes, setNotes] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false);
  const locked = account.data?.archived || company.data?.archived;
  useEffect(() => {
    if (t) {
      setKind(t.kind);
      setCategory(t.category);
      setNotes(t.notes);
    }
  }, [t?.id]);
  async function save(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    setSaved(false);
    try {
      await api(
        `/transactions/${transactionId}`,
        json("PUT", { kind, category, notes }),
      );
      setSaved(true);
      transaction.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="breadcrumb">
        <Link to="/">Entreprises</Link>
        <span>/</span>
        {t && (
          <Link to="/accounts/$accountId" params={{ accountId: t.account_id }}>
            {account.data?.name || "Compte"}
          </Link>
        )}
        <span>/</span>Transaction
      </div>
      {t && (
        <Link
          className="back-link page-back"
          to="/accounts/$accountId"
          params={{ accountId: t.account_id }}
        >
          <ArrowLeft size={16} />
          Retour aux transactions
        </Link>
      )}
      <ErrorBox message={transaction.error || error} />
      {!t && !transaction.error ? (
        <Loading />
      ) : (
        t && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">DÉTAIL DE LA TRANSACTION</div>
                <h1 className="transaction-title">{t.description}</h1>
                <p>
                  {dateLabel(t.date)} · {account.data?.name}
                  {t.card_label ? ` · ${t.card_label}` : ""}
                </p>
              </div>
              <strong className="transaction-total">
                {money(t.amount_cents, company.data?.currency)}
              </strong>
            </div>
            <div className="transaction-grid">
              <section className="panel detail-form">
                <h2>
                  Informations
                  <HelpTip text="La nature et la catégorie peuvent être corrigées sans changer les données brutes du relevé. Les transferts sont exclus des totaux de revenus et dépenses." />
                </h2>
                <form className="form" onSubmit={save}>
                  <label>
                    Nature
                    <select
                      disabled={locked}
                      value={kind}
                      onChange={(e) => {
                        setKind(e.target.value);
                        setSaved(false);
                      }}
                    >
                      <option value="expense">Dépense</option>
                      <option value="income">Revenu</option>
                      <option value="transfer">
                        Transfert / paiement de carte
                      </option>
                    </select>
                  </label>
                  <label>
                    Catégorie
                    <select
                      aria-label="Catégorie"
                      disabled={locked}
                      value={category}
                      onChange={(e) => {
                        setCategory(e.target.value);
                        setSaved(false);
                      }}
                    >
                      <option value="">Sans catégorie</option>
                      {categories.data?.map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Link to="/categories" className="back-link">
                    Gérer les catégories globales
                  </Link>
                  <label>
                    Notes
                    <textarea
                      disabled={locked}
                      maxLength={5000}
                      value={notes}
                      rows={4}
                      onChange={(e) => {
                        setNotes(e.target.value);
                        setSaved(false);
                      }}
                      placeholder="Contexte, référence, suivi…"
                    />
                  </label>
                  <button className="button" disabled={busy || locked}>
                    {busy ? "Enregistrement…" : "Enregistrer les modifications"}
                  </button>
                  {saved && (
                    <p className="success" role="status">
                      Modifications enregistrées.
                    </p>
                  )}
                </form>
                <details className="raw">
                  <summary>Données bancaires originales</summary>
                  <p>
                    Montant du relevé :{" "}
                    {money(t.bank_amount_cents, company.data?.currency)}
                  </p>
                  <pre>{JSON.stringify(JSON.parse(t.raw_data), null, 2)}</pre>
                </details>
              </section>
              <DocumentsPanel
                transaction={t}
                locked={Boolean(locked)}
                onChanged={transaction.reload}
              />
            </div>
            {t.kind === "transfer" && (
              <TransferPanel
                transactionId={t.id}
                currency={company.data?.currency || "CAD"}
                locked={Boolean(locked)}
                onChanged={transaction.reload}
              />
            )}
          </>
        )
      )}
    </>
  );
}
