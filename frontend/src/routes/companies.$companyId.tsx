import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowDownLeft,
  ArrowUpRight,
  ChartNoAxesCombined,
  FileWarning,
  Plus,
  Pencil,
  Paperclip,
  Upload,
} from "lucide-react";
import {
  useApi,
  currentMonth,
  money,
  dateLabel,
  type Company,
  type Dashboard,
  type Transaction,
  kindLabel,
} from "../api";
import {
  AccountCard,
  AccountForm,
  CompanyForm,
  Empty,
  ErrorBox,
  Loading,
  HelpTip,
  Modal,
} from "../components/ui";
import { TransactionDocuments } from "../components/documents";
import { FinancialCharts } from "../components/financial-charts";
import { useExportViewDefaults } from "../components/export-view";
import { useLocalStorageState } from "../hooks/use-local-storage-state";
export const Route = createFileRoute("/companies/$companyId")({
  component: CompanyPage,
});
type PeriodMode = "month" | "range" | "all";

type CompanyFilters = {
  month: string;
  mode: PeriodMode;
  start: string;
  end: string;
  range: { start: string; end: string } | null;
  onlyMissing: boolean;
};

function isCompanyFilters(value: unknown): value is CompanyFilters {
  if (!value || typeof value !== "object") return false;
  const filters = value as Record<string, unknown>;
  const range = filters.range;
  return (
    typeof filters.month === "string" &&
    /^\d{4}-\d{2}$/.test(filters.month) &&
    (filters.mode === "month" ||
      filters.mode === "range" ||
      filters.mode === "all") &&
    typeof filters.start === "string" &&
    typeof filters.end === "string" &&
    (range === null ||
      (typeof range === "object" &&
        range !== null &&
        typeof (range as Record<string, unknown>).start === "string" &&
        typeof (range as Record<string, unknown>).end === "string")) &&
    typeof filters.onlyMissing === "boolean"
  );
}

function CompanyPage() {
  const { companyId } = Route.useParams();
  const [filters, setFilters] = useLocalStorageState(
    `accounting-app:company-filters:${companyId}`,
    {
      month: currentMonth(),
      mode: "month" as PeriodMode,
      start: `${currentMonth()}-01`,
      end: new Date().toLocaleDateString("sv-SE"),
      range: null,
      onlyMissing: false,
    },
    isCompanyFilters,
  );
  const { month, mode, start, end, range, onlyMissing } = filters;
  const [rangeError, setRangeError] = useState("");
  const [modal, setModal] = useState<"company" | "account" | null>(null),
    [expense, setExpense] = useState<Transaction | null>(null);
  const query =
    mode === "all"
      ? ""
      : mode === "range" && range
        ? `?start_date=${range.start}&end_date=${range.end}`
        : `?month=${month}`;
  const company = useApi<Company>(`/companies/${companyId}`),
    dashboard = useApi<Dashboard>(`/companies/${companyId}/dashboard${query}`);
  const c = company.data,
    d = dashboard.data;
  const periodLabel =
    mode === "all"
      ? "Tous les mois"
      : mode === "range" && range
        ? `Du ${dateLabel(range.start)} au ${dateLabel(range.end)} inclus`
        : new Date(`${month}-01T12:00:00`).toLocaleDateString("fr-CA", {
            month: "long",
            year: "numeric",
          });
  const expenses = (d?.expenses || []).filter(
    (t) => !onlyMissing || !t.document_count,
  );
  function saved() {
    setModal(null);
    company.reload();
    dashboard.reload();
  }
  useExportViewDefaults({
    path: `/companies/${companyId}`,
    mode: mode === "range" && !range ? "month" : mode,
    month,
    start: range?.start,
    end: range?.end,
  });
  function applyRange(e: FormEvent) {
    e.preventDefault();
    if (!start || !end || start > end) {
      setRangeError(
        "Choisissez une date de début antérieure ou égale à la date de fin.",
      );
      return;
    }
    setRangeError("");
    setFilters((current) => ({
      ...current,
      range: { start: current.start, end: current.end },
    }));
  }
  function changeMode(value: PeriodMode) {
    setFilters((current) => ({ ...current, mode: value }));
    setRangeError("");
    if (value === "range" && !range) {
      const nextStart = `${month}-01`;
      const nextEnd = new Date(
        Number(month.slice(0, 4)),
        Number(month.slice(5, 7)),
        0,
      ).toLocaleDateString("sv-SE");
      setFilters((current) => ({
        ...current,
        start: nextStart,
        end: nextEnd,
        range: { start: nextStart, end: nextEnd },
      }));
    }
  }
  return (
    <>
      <div className="breadcrumb">
        <Link to="/">Entreprises</Link>
        <span>/</span>
        {c?.name || "Entreprise"}
      </div>
      <Link to="/" className="back-link page-back">
        <ArrowLeft size={16} />
        Retour aux entreprises
      </Link>
      <div className="page-heading">
        <div>
          <div className="eyebrow">TABLEAU DE BORD</div>
          <h1>
            {c?.name || "Votre entreprise"}
            {c?.archived && <span className="badge neutral">Archivée</span>}
            <HelpTip text="Les revenus et dépenses du tableau de bord proviennent des transactions importées. Les transferts sont exclus; la différence n’est pas un solde bancaire." />
          </h1>
          <p>
            Les mouvements et justificatifs de votre entreprise sur la période
            choisie.
          </p>
        </div>
        <button
          className="button secondary"
          onClick={() => setModal("company")}
          disabled={!c}
        >
          <Pencil size={16} />
          Modifier
        </button>
      </div>
      <section
        className="panel dashboard-period"
        aria-label="Période du tableau de bord"
      >
        <label>
          Période
          <select
            aria-label="Période du tableau de bord"
            value={mode}
            onChange={(e) => changeMode(e.target.value as PeriodMode)}
          >
            <option value="month">Un mois</option>
            <option value="range">Plage de dates</option>
            <option value="all">Tous les mois</option>
          </select>
        </label>
        {mode === "month" && (
          <label>
            Mois
            <input
              aria-label="Mois du tableau de bord"
              type="month"
              required
              value={month}
              onChange={(e) => {
                if (e.target.value)
                  setFilters((current) => ({
                    ...current,
                    month: e.target.value,
                  }));
              }}
            />
          </label>
        )}
        {mode === "range" && (
          <form onSubmit={applyRange} className="date-range">
            <label>
              Du
              <input
                aria-label="Date de début"
                type="date"
                required
                value={start}
                max={end || undefined}
                onChange={(e) =>
                  setFilters((current) => ({
                    ...current,
                    start: e.target.value,
                  }))
                }
              />
            </label>
            <label>
              Au inclus
              <input
                aria-label="Date de fin"
                type="date"
                required
                value={end}
                min={start || undefined}
                onChange={(e) =>
                  setFilters((current) => ({
                    ...current,
                    end: e.target.value,
                  }))
                }
              />
            </label>
            <button className="button secondary" type="submit">
              Appliquer
            </button>
          </form>
        )}
        <span className="period-label">{periodLabel}</span>
      </section>
      <ErrorBox message={rangeError || company.error || dashboard.error} />
      {!d && !dashboard.error ? (
        <Loading />
      ) : (
        d && (
          <>
            <div className="stats-grid">
              {[
                {
                  label: "Revenus",
                  amount: d.income_cents,
                  Icon: ArrowDownLeft,
                  color: "green",
                },
                {
                  label: "Dépenses",
                  amount: d.expense_cents,
                  Icon: ArrowUpRight,
                  color: "orange",
                },
                {
                  label: "Différence de la période",
                  amount: d.net_cents,
                  Icon: ChartNoAxesCombined,
                  color: "blue",
                },
              ].map((s) => (
                <div className="stat-card" key={s.label}>
                  <div className="stat-top">
                    <span>{s.label}</span>
                    <s.Icon className={s.color} size={19} />
                  </div>
                  <strong>{money(s.amount, c?.currency)}</strong>
                  <small>Hors transferts et paiements de carte</small>
                </div>
              ))}
              <div className="stat-card">
                <div className="stat-top">
                  <span>Justificatifs manquants</span>
                  <FileWarning size={19} className="orange" />
                </div>
                <strong>
                  {d.missing_documents}
                  <span className="stat-unit">
                    {" "}
                    dépense{d.missing_documents > 1 ? "s" : ""}
                  </span>
                </strong>
                <small>
                  Sur {d.transaction_count} transactions sur la période
                </small>
              </div>
            </div>
            <FinancialCharts
              data={d.charts}
              currency={c?.currency || "CAD"}
              periodLabel={periodLabel}
            />
            <div className="section-heading">
              <div>
                <h2>
                  Comptes et cartes{" "}
                  <span className="count">{d.accounts.length}</span>
                </h2>
                <p>Consultez les transactions ou importez un relevé.</p>
              </div>
              <div className="actions">
                {!c?.archived && (
                  <Link
                    className="button secondary"
                    to="/company-imports/$companyId"
                    params={{ companyId }}
                  >
                    <Upload size={16} />
                    Importer un relevé
                  </Link>
                )}
                <button
                  className="button"
                  disabled={c?.archived}
                  onClick={() => setModal("account")}
                >
                  <Plus size={17} />
                  Ajouter un compte
                </button>
              </div>
            </div>
            {d.accounts.length ? (
              <div className="accounts-grid">
                {d.accounts.map((a) => (
                  <AccountCard key={a.id} account={a} />
                ))}
              </div>
            ) : (
              <Empty title="Ajoutez votre premier compte">
                Compte chèques ou carte de crédit : chaque relevé sera rattaché
                au compte que vous choisissez.
              </Empty>
            )}
            <div className="section-heading">
              <div>
                <h2>
                  Toutes les transactions{" "}
                  <span className="count">{d.transactions.length}</span>
                </h2>
                <p>Tous les comptes de l’entreprise · {periodLabel}</p>
              </div>
            </div>
            <section className="panel">
              {d.transactions.length ? (
                <div className="table-wrap">
                  <table aria-label="Toutes les transactions de l’entreprise">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Description</th>
                        <th>Compte</th>
                        <th>Catégorie</th>
                        <th>Nature</th>
                        <th className="number">Montant</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.transactions.map((t) => (
                        <tr key={t.id}>
                          <td className="nowrap">{dateLabel(t.date)}</td>
                          <td>
                            <Link
                              className="transaction-link"
                              to="/transactions/$transactionId"
                              params={{ transactionId: t.id }}
                            >
                              {t.description}
                            </Link>
                            {t.card_label && (
                              <small className="block muted">
                                {t.card_label}
                              </small>
                            )}
                          </td>
                          <td>
                            {d.accounts.find((a) => a.id === t.account_id)
                              ?.name || "Compte"}
                          </td>
                          <td>
                            {t.category || (
                              <span className="muted">À catégoriser</span>
                            )}
                          </td>
                          <td>
                            <span className={`badge ${t.kind}`}>
                              {kindLabel(t.kind)}
                            </span>
                          </td>
                          <td className={`number amount ${t.kind}`}>
                            {t.kind === "expense"
                              ? "−"
                              : t.kind === "income"
                                ? "+"
                                : ""}
                            {money(t.amount_cents, c?.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty title="Aucune transaction sur cette période">
                  Importez des relevés ou changez la période sélectionnée.
                </Empty>
              )}
            </section>
            <div className="section-heading">
              <div>
                <h2>
                  Dépenses et justificatifs{" "}
                  <span className="count">{expenses.length}</span>
                </h2>
                <p>
                  Joignez vos reçus et factures directement à chaque dépense.
                </p>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={onlyMissing}
                  onChange={(e) =>
                    setFilters((current) => ({
                      ...current,
                      onlyMissing: e.target.checked,
                    }))
                  }
                />
                Sans justificatif uniquement
              </label>
            </div>
            <section className="panel">
              {expenses.length ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Dépense</th>
                        <th>Compte</th>
                        <th className="number">Montant</th>
                        <th>Justificatifs</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expenses.map((t) => (
                        <tr key={t.id}>
                          <td className="nowrap">{dateLabel(t.date)}</td>
                          <td>
                            <Link
                              className="transaction-link"
                              to="/transactions/$transactionId"
                              params={{ transactionId: t.id }}
                            >
                              {t.description}
                            </Link>
                          </td>
                          <td>
                            {
                              d.accounts.find((a) => a.id === t.account_id)
                                ?.name
                            }
                          </td>
                          <td className="number">
                            {money(t.amount_cents, c?.currency)}
                          </td>
                          <td>
                            {t.document_count ? (
                              <span className="inline">
                                <Paperclip size={14} />
                                {t.document_count}
                              </span>
                            ) : (
                              <span className="missing">Manquant</span>
                            )}
                          </td>
                          <td>
                            <button
                              className="button secondary compact"
                              aria-label={`Justificatifs de ${t.description}`}
                              onClick={() => setExpense(t)}
                            >
                              <Paperclip size={14} />
                              {t.document_count
                                ? "Gérer"
                                : "Joindre un justificatif"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title={
                    onlyMissing
                      ? "Aucun justificatif manquant"
                      : "Aucune dépense sur cette période"
                  }
                >
                  {onlyMissing
                    ? "Toutes les dépenses de la période ont un justificatif."
                    : "Changez la période ou importez des transactions dans un compte."}
                </Empty>
              )}
            </section>
            <div className="note">
              Les montants affichés sont calculés à partir des transactions
              importées. Ils ne représentent pas le solde bancaire réel.
            </div>
          </>
        )
      )}
      {modal && (
        <Modal
          title={
            modal === "company" ? "Modifier l’entreprise" : "Nouveau compte"
          }
          onClose={() => setModal(null)}
        >
          {modal === "company" && c ? (
            <CompanyForm
              initial={c}
              onSaved={saved}
              onClose={() => setModal(null)}
            />
          ) : (
            <AccountForm
              companyId={companyId}
              onSaved={saved}
              onClose={() => setModal(null)}
            />
          )}
        </Modal>
      )}
      {expense && (
        <Modal
          title="Justificatifs de la dépense"
          onClose={() => setExpense(null)}
        >
          <p className="expense-context">
            {expense.description} · {money(expense.amount_cents, c?.currency)}
          </p>
          <TransactionDocuments
            transactionId={expense.id}
            locked={Boolean(
              c?.archived ||
              d?.accounts.find((a) => a.id === expense.account_id)?.archived,
            )}
            onChanged={dashboard.reload}
          />
        </Modal>
      )}
    </>
  );
}
