import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Download,
  Upload,
  Pencil,
  Search,
  FileText,
  Undo2,
} from "lucide-react";
import {
  api,
  useApi,
  currentMonth,
  type Account,
  type Company,
  type Transaction,
  type Batch,
} from "../api";
import {
  AccountForm,
  Empty,
  ErrorBox,
  Loading,
  Modal,
  TransactionTable,
} from "../components/ui";
import { useExportViewDefaults } from "../components/export-view";
import { useLocalStorageState } from "../hooks/use-local-storage-state";

type AccountFilters = {
  month: string;
  all: boolean;
  query: string;
  kind: string;
  missing: boolean;
};

function isAccountFilters(value: unknown): value is AccountFilters {
  if (!value || typeof value !== "object") return false;
  const filters = value as Record<string, unknown>;
  return (
    typeof filters.month === "string" &&
    /^\d{4}-\d{2}$/.test(filters.month) &&
    typeof filters.all === "boolean" &&
    typeof filters.query === "string" &&
    typeof filters.kind === "string" &&
    typeof filters.missing === "boolean"
  );
}

export const Route = createFileRoute("/accounts/$accountId")({
  validateSearch: (search: Record<string, unknown>): { month?: string } => ({
    month:
      typeof search.month === "string" && /^\d{4}-\d{2}$/.test(search.month)
        ? search.month
        : undefined,
  }),
  component: AccountPage,
});
function AccountPage() {
  const search = Route.useSearch();
  const { accountId } = Route.useParams();
  const [filters, setFilters] = useLocalStorageState(
    `accounting-app:account-filters:${accountId}`,
    {
      month: search.month || currentMonth(),
      all: false,
      query: "",
      kind: "",
      missing: false,
    },
    isAccountFilters,
  );
  const { month, all, query, kind, missing } = filters;
  useEffect(() => {
    if (search.month) {
      setFilters((current) => ({
        ...current,
        month: search.month!,
        all: false,
      }));
    }
  }, [search.month, setFilters]);
  const [editing, setEditing] = useState(false),
    [tab, setTab] = useState<"transactions" | "imports">("transactions"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const account = useApi<Account>(`/accounts/${accountId}`),
    company = useApi<Company>(
      account.data ? `/companies/${account.data.company_id}` : null,
    );
  const transactions = useApi<Transaction[]>(
      `/accounts/${accountId}/transactions${all ? "" : `?month=${month}`}`,
    ),
    batches = useApi<Batch[]>(`/accounts/${accountId}/imports`);
  const a = account.data,
    locked = a?.archived || company.data?.archived;
  useExportViewDefaults({
    path: `/accounts/${accountId}`,
    mode: all ? "all" : "month",
    month,
  });
  const rows = transactions.data?.filter(
    (t) =>
      (!kind || t.kind === kind) &&
      (!missing || (t.kind === "expense" && !t.document_count)) &&
      `${t.description} ${t.category} ${t.card_label}`
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
  );
  async function undo(batch: Batch) {
    if (
      !window.confirm(
        `Annuler l’import « ${batch.filename} » et retirer ses ${batch.transaction_count} transactions ?`,
      )
    )
      return;
    setError("");
    setBusy(true);
    try {
      await api(`/imports/${batch.id}`, { method: "DELETE" });
      batches.reload();
      transactions.reload();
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
        {a && (
          <Link to="/companies/$companyId" params={{ companyId: a.company_id }}>
            {company.data?.name || "Entreprise"}
          </Link>
        )}
        <span>/</span>
        {a?.name || "Compte"}
      </div>
      {a && (
        <Link
          to="/companies/$companyId"
          params={{ companyId: a.company_id }}
          className="back-link page-back"
        >
          <ArrowLeft size={16} />
          Retour à l’entreprise
        </Link>
      )}
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            {a?.kind === "credit_card" ? "CARTE DE CRÉDIT" : "COMPTE CHÈQUES"}
          </div>
          <h1>
            {a?.name || "Votre compte"}
            {a?.archived && <span className="badge neutral">Archivé</span>}
          </h1>
          <p>
            {a?.identifiers || "Transactions et justificatifs de votre compte"}
          </p>
        </div>
        <div className="actions">
          <button
            className="button secondary"
            disabled={!a}
            onClick={() => setEditing(true)}
          >
            <Pencil size={16} />
            Modifier
          </button>
          {!locked && a && (
            <Link
              className="button"
              to="/company-imports/$companyId"
              params={{ companyId: a.company_id }}
              search={{ kind: a.kind, accountId: a.id }}
            >
              <Upload size={16} />
              Importer un relevé
            </Link>
          )}
        </div>
      </div>
      <ErrorBox
        message={account.error || transactions.error || batches.error || error}
      />
      <div className="tabs">
        <button
          className={tab === "transactions" ? "selected" : ""}
          onClick={() => setTab("transactions")}
        >
          Transactions{" "}
          <span className="count">{transactions.data?.length || 0}</span>
        </button>
        <button
          className={tab === "imports" ? "selected" : ""}
          onClick={() => setTab("imports")}
        >
          Historique des imports
        </button>
      </div>
      {tab === "transactions" ? (
        <section className="panel">
          <div className="toolbar">
            <div className="search">
              <Search size={17} />
              <input
                aria-label="Rechercher une transaction"
                placeholder="Description, catégorie, carte…"
                value={query}
                onChange={(e) =>
                  setFilters((current) => ({
                    ...current,
                    query: e.target.value,
                  }))
                }
              />
            </div>
            <select
              aria-label="Filtrer par nature"
              value={kind}
              onChange={(e) =>
                setFilters((current) => ({
                  ...current,
                  kind: e.target.value,
                }))
              }
            >
              <option value="">Toutes les natures</option>
              <option value="income">Revenus</option>
              <option value="expense">Dépenses</option>
              <option value="transfer">Transferts</option>
            </select>
            <input
              type="month"
              aria-label="Mois des transactions"
              disabled={all}
              value={month}
              onChange={(e) => {
                if (e.target.value)
                  setFilters((current) => ({
                    ...current,
                    month: e.target.value,
                  }));
              }}
            />
            <a
              className="button secondary compact"
              href={`/api/accounts/${accountId}/export${all ? "" : `?month=${month}`}`}
            >
              <Download size={16} />
              CSV
            </a>
          </div>
          <div className="filter-row">
            <label className="check">
              <input
                type="checkbox"
                checked={all}
                onChange={(e) =>
                  setFilters((current) => ({
                    ...current,
                    all: e.target.checked,
                  }))
                }
              />
              Tous les mois
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={missing}
                onChange={(e) =>
                  setFilters((current) => ({
                    ...current,
                    missing: e.target.checked,
                  }))
                }
              />
              Dépenses sans justificatif
            </label>
            <span className="muted">{rows?.length || 0} résultat(s)</span>
          </div>
          {!transactions.data && !transactions.error ? (
            <Loading />
          ) : rows?.length ? (
            <TransactionTable rows={rows} currency={company.data?.currency} />
          ) : (
            <Empty title="Aucune transaction à afficher">
              Importez un relevé ou ajustez les filtres et le mois sélectionné.
            </Empty>
          )}
        </section>
      ) : (
        <section className="panel">
          {!batches.data ? (
            <Loading />
          ) : batches.data.length ? (
            <div className="batch-list">
              {batches.data.map((b) => (
                <div className="batch" key={b.id}>
                  <FileText size={21} />
                  <div className="grow">
                    <strong>{b.filename}</strong>
                    <small className="block muted">
                      {b.transaction_count} transactions ·{" "}
                      {new Date(b.created_at).toLocaleString("fr-CA")}
                    </small>
                  </div>
                  <a
                    href={`/api/imports/${b.id}/file`}
                    className="button secondary compact"
                  >
                    <Download size={15} />
                    Original
                  </a>
                  <button
                    disabled={busy || locked}
                    className="button danger compact"
                    onClick={() => undo(b)}
                  >
                    <Undo2 size={15} />
                    Annuler l’import
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="Aucun relevé importé">
              Vos imports et leurs fichiers originaux apparaîtront ici.
            </Empty>
          )}
        </section>
      )}
      {editing && a && (
        <Modal title="Modifier le compte" onClose={() => setEditing(false)}>
          <AccountForm
            companyId={a.company_id}
            initial={a}
            onClose={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              account.reload();
            }}
          />
        </Modal>
      )}
    </>
  );
}
