import { ruleLabel } from "../rule-conditions";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PendingImport, prepareImport } from "../components/import-preview";
import { useContext, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Upload,
  ArrowRight,
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import {
  api,
  useApi,
  money,
  dateLabel,
  kindLabel,
  type Company,
  type Account,
  type BulkImportPreview,
  type BulkImportResult,
  type BulkImportGroup,
  type ExpenseCategory,
} from "../api";
import { ErrorBox, HelpTip } from "../components/ui";
import {
  CategorySelect,
  resolvedCategory,
  confirmUncategorized,
} from "../components/import-categories";
export const Route = createFileRoute("/company-imports/$companyId")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { kind?: "checking" | "credit_card"; accountId?: string } => ({
    accountId:
      typeof search.accountId === "string" ? search.accountId : undefined,
    kind:
      search.kind === "credit_card"
        ? "credit_card"
        : search.kind === "checking"
          ? "checking"
          : undefined,
  }),
  component: CompanyImportPage,
});
const statusLabels = {
  ready: "Prêt à importer",
  unmatched: "Compte introuvable",
  ambiguous: "Identifiant ambigu",
  already_imported: "Déjà importé",
};
function CompanyImportPage() {
  const { companyId } = Route.useParams(),
    company = useApi<Company>(`/companies/${companyId}`),
    categories = useApi<ExpenseCategory[]>("/categories"),
    accounts = useApi<Account[]>(`/companies/${companyId}/accounts`);
  const search = Route.useSearch();
  const [kind, setKind] = useState(search.kind || "checking"),
    [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState<BulkImportPreview | null>(null),
    [result, setResult] = useState<BulkImportResult | null>(null),
    [creditAccountId, setCreditAccountId] = useState(
      search.kind === "credit_card" ? search.accountId || "" : "",
    );
  const creditAccount = accounts.data?.find(
    (a) => a.id === creditAccountId && a.kind === "credit_card",
  );
  const [accountMappings, setAccountMappings] = useState<
    Record<string, string>
  >({});
  const [selected, setSelected] = useState<string[]>([]),
    [defaultCategoryId, setDefaultCategoryId] = useState(""),
    [overrides, setOverrides] = useState<Record<string, string>>({}),
    [confirmed, setConfirmed] = useState(false),
    [allowDuplicates, setAllowDuplicates] = useState(false),
    [showAllTransactions, setShowAllTransactions] = useState<
      Record<string, boolean>
    >({}),
    [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(
      {},
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const chosen =
    preview?.groups.filter((g) => selected.includes(g.source_identifier)) || [];
  const rows = chosen.flatMap((g) => g.transactions),
    missing = rows.filter(
      (t) =>
        t.kind === "expense" &&
        !resolvedCategory(t, overrides, defaultCategoryId),
    ).length,
    duplicates = rows.filter((t) => t.possible_duplicate).length,
    repeated = rows.filter((t) => t.repeated_in_file).length;
  const needsReview = (transaction: (typeof rows)[number]) =>
    transaction.possible_duplicate ||
    transaction.repeated_in_file ||
    (transaction.kind === "expense" &&
      !resolvedCategory(transaction, overrides, defaultCategoryId));
  const reviewCount = new Set(rows.filter(needsReview).map((t) => t.line)).size;
  const unresolvedGroups =
    preview?.groups.filter((group) => group.status !== "ready").length || 0;
  const reviewTransactions = (group: BulkImportGroup) =>
    group.transactions.filter(needsReview);
  const displayedTransactions = (group: BulkImportGroup) => {
    const flagged = reviewTransactions(group);
    const showAll =
      showAllTransactions[group.source_identifier] ?? flagged.length === 0;
    return showAll || flagged.length === 0 ? group.transactions : flagged;
  };
  const pending = useContext(PendingImport);
  const [target, setTarget] = useState("");
  const previewHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (target) {
      previewHeading.current?.focus({ preventScroll: true });
      previewHeading.current?.scrollIntoView({ block: "start" });
    }
  }, [target, file]);
  useEffect(() => {
    const draft = pending?.draft;
    if (!draft || draft.account.company_id !== companyId) return;
    const { account, file, preview } = draft;
    reset();
    setKind(account.kind);
    setCreditAccountId(account.kind === "credit_card" ? account.id : "");
    setFile(file);
    setPreview(preview);
    setDefaultCategoryId("");
    setTarget(account.name);
    setSelected(
      preview.groups
        .filter((g) => g.status === "ready" && g.account?.id === account.id)
        .map((g) => g.source_identifier),
    );
    pending.setDraft(null);
  }, [pending, companyId]);

  function reset() {
    setAllowDuplicates(false);
    setTarget("");
    setPreview(null);
    setResult(null);
    setConfirmed(false);
    setOverrides({});
    setSelected([]);
    setAccountMappings({});
    setShowAllTransactions({});
    setCollapsedGroups({});
    setError("");
  }
  async function inspect(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    reset();
    setBusy(true);
    try {
      const contextualAccount = accounts.data?.find(
        (account) => account.id === search.accountId && account.kind === kind,
      );
      const next = await prepareImport(
        companyId,
        kind,
        file,
        kind === "credit_card" ? creditAccount : contextualAccount,
      );
      setPreview(next);
      setSelected(
        next.groups
          .filter((g) => g.status === "ready")
          .map((g) => g.source_identifier),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!file || !preview || !confirmUncategorized(missing)) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.append("file", file);
    form.append(
      "account_mappings",
      JSON.stringify(
        Object.fromEntries(
          preview.groups.map((g) => [g.source_identifier, g.account?.id || ""]),
        ),
      ),
    );
    form.append("source_identifiers", JSON.stringify(selected));
    form.append("default_category_id", defaultCategoryId);
    form.append(
      "categories",
      JSON.stringify(
        Object.fromEntries(
          rows
            .filter((t) => t.kind === "expense")
            .map((t) => [
              String(t.line),
              resolvedCategory(t, overrides, defaultCategoryId),
            ]),
        ),
      ),
    );
    try {
      if (kind === "credit_card") {
        if (!creditAccount)
          throw new Error("Choisissez un compte de carte de crédit actif.");
        const imported = await api<{ id: string; transaction_count: number }>(
          `/accounts/${creditAccount.id}/imports?kind=credit_card&allow_possible_duplicates=${allowDuplicates}&allow_uncategorized=${missing > 0}`,
          { method: "POST", body: form },
        );
        setResult({
          imports: [{ ...imported, account_id: creditAccount.id }],
          account_count: 1,
          transaction_count: imported.transaction_count,
        });
      } else {
        setResult(
          await api<BulkImportResult>(
            `/companies/${companyId}/imports?kind=checking&allow_possible_duplicates=${allowDuplicates}&allow_uncategorized=${missing > 0}`,
            { method: "POST", body: form },
          ),
        );
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function assignAccount(source: string, accountId: string) {
    if (!file || !preview) return;
    const mappings = {
      ...Object.fromEntries(
        preview.groups.map((g) => [g.source_identifier, g.account?.id || ""]),
      ),
      ...accountMappings,
      [source]: accountId,
    };
    setBusy(true);
    setError("");
    setConfirmed(false);
    setAllowDuplicates(false);
    const form = new FormData();
    form.append("file", file);
    form.append("account_mappings", JSON.stringify(mappings));
    try {
      const next = await api<BulkImportPreview>(
        `/companies/${companyId}/imports/preview?kind=${kind}`,
        { method: "POST", body: form },
      );
      setPreview(next);
      setAccountMappings(mappings);
      setShowAllTransactions({});
      setCollapsedGroups({});
      setSelected((current) =>
        next.groups
          .filter(
            (g) =>
              g.status === "ready" &&
              (current.includes(g.source_identifier) ||
                g.account?.id === accountId),
          )
          .map((g) => g.source_identifier),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function toggle(source: string) {
    const accountId = preview?.groups.find(
      (g) => g.source_identifier === source,
    )?.account?.id;
    const siblings = preview?.groups
      .filter((g) => g.status === "ready" && g.account?.id === accountId)
      .map((g) => g.source_identifier) || [source];
    setSelected((values) =>
      values.includes(source)
        ? values.filter((v) => !siblings.includes(v))
        : [...new Set([...values, ...siblings])],
    );
    setConfirmed(false);
    setAllowDuplicates(false);
  }

  return (
    <>
      <div className="breadcrumb">
        <Link to="/">Entreprises</Link>
        <span>/</span>
        <Link to="/companies/$companyId" params={{ companyId }}>
          {company.data?.name || "Entreprise"}
        </Link>
        <span>/</span>Importer un relevé
      </div>
      <Link
        to="/companies/$companyId"
        params={{ companyId }}
        className="back-link page-back"
      >
        <ArrowLeft size={16} />
        Retour au tableau de bord
      </Link>
      <div className="page-heading">
        <div>
          <div className="eyebrow">IMPORT BANCAIRE</div>
          <h1>
            Importer un relevé
            <HelpTip text="Choisissez le type de relevé et le fichier CSV, puis vérifiez l’aperçu. Les relevés bancaires peuvent contenir plusieurs sous-comptes; pour une carte, sélectionnez le compte de destination." />
          </h1>
          <p>
            {kind === "checking"
              ? "Importez un relevé bancaire et vérifiez les comptes associés à chaque sous-compte."
              : "Importez les transactions de votre carte dans le compte de crédit choisi."}
          </p>
        </div>
      </div>
      <ErrorBox
        message={error || company.error || categories.error || accounts.error}
      />
      <section className="panel bulk-upload">
        <form className="form" onSubmit={inspect}>
          <div className="bulk-options">
            <label>
              Type d’import
              <select
                aria-label="Type d’import"
                disabled={busy}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as Account["kind"]);
                  reset();
                }}
              >
                <option value="checking">Relevé de compte bancaire</option>
                <option value="credit_card">
                  Carte de crédit — import simple
                </option>
              </select>
            </label>
            {kind === "credit_card" && (
              <label>
                Compte de carte de crédit
                <select
                  aria-label="Compte de carte de crédit"
                  value={creditAccountId}
                  disabled={busy}
                  required
                  onChange={(e) => {
                    setCreditAccountId(e.target.value);
                    reset();
                  }}
                >
                  <option value="">Choisir une carte de crédit</option>
                  {accounts.data
                    ?.filter((a) => a.kind === "credit_card")
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                        {a.identifiers ? ` · ${a.identifiers}` : ""}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              Catégorie de secours pour les dépenses
              <CategorySelect
                categories={categories.data || []}
                value={defaultCategoryId}
                disabled={busy || Boolean(result)}
                onChange={setDefaultCategoryId}
                label="Catégorie de secours"
              />
            </label>
          </div>
          <p className="helper">
            {kind === "checking"
              ? "Les sous-comptes détectés sont associés aux comptes bancaires de l’entreprise. Vérifiez ou modifiez chaque association dans l’aperçu."
              : "Choisissez le compte de crédit qui recevra les transactions."}{" "}
            Les règles proposent les catégories ; la catégorie de secours
            s’applique si aucune règle ne correspond.{" "}
            <Link to="/categories">Gérer les catégories et règles</Link>.
          </p>
          <label className="upload-zone">
            <Upload size={26} />
            <strong>{file?.name || "Choisir un relevé CSV"}</strong>
            <span>
              {kind === "checking"
                ? "Un fichier peut alimenter plusieurs comptes bancaires."
                : "Le fichier sera importé dans la carte de crédit sélectionnée."}
            </span>
            <input
              aria-label={
                kind === "checking"
                  ? "Relevé multi-comptes CSV"
                  : "Relevé de carte de crédit CSV"
              }
              key={target}
              required={!file}
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                reset();
              }}
            />
          </label>
          <button
            className="button"
            disabled={
              !file || busy || (kind === "credit_card" && !creditAccount)
            }
          >
            {busy
              ? "Analyse en cours…"
              : kind === "credit_card"
                ? "Afficher l’aperçu"
                : "Afficher les affectations"}
            <ArrowRight size={16} />
          </button>
        </form>
      </section>
      {result ? (
        <section className="panel import-success">
          <CheckCircle2 size={28} />
          <h2>Import terminé</h2>
          <p>
            {result.transaction_count} transactions enregistrées dans{" "}
            {result.account_count} compte(s).
          </p>
          <div className="actions">
            {result.imports.map((batch) => (
              <Link
                className="button secondary"
                key={batch.id}
                to="/accounts/$accountId"
                params={{ accountId: batch.account_id }}
                search={{
                  month: preview?.groups
                    .find((g) => g.account?.id === batch.account_id)
                    ?.transactions[0].date.slice(0, 7),
                }}
              >
                {preview?.groups.find((g) => g.account?.id === batch.account_id)
                  ?.account?.name || "Ouvrir le compte"}
              </Link>
            ))}
          </div>
        </section>
      ) : (
        preview && (
          <>
            <div className="section-heading">
              <div>
                <h2 ref={previewHeading} tabIndex={-1}>
                  {kind === "checking"
                    ? "Affectations du relevé"
                    : "Aperçu de la carte de crédit"}
                </h2>
                <p>
                  {kind === "checking"
                    ? `${preview.groups.length} sous-compte(s) détecté(s) · `
                    : ""}
                  {rows.length} transaction(s) sélectionnée(s) · {reviewCount} à
                  vérifier
                </p>
              </div>
            </div>
            <section className="panel import-review-summary" role="status">
              <strong>
                {reviewCount || unresolvedGroups
                  ? "Vérifications requises"
                  : "Aucune exception détectée"}
              </strong>
              <p>
                {duplicates > 0 && `${duplicates} doublon(s) possible(s). `}
                {repeated > 0 && `${repeated} répétition(s) dans le fichier. `}
                {missing > 0 && `${missing} dépense(s) sans catégorie. `}
                {unresolvedGroups > 0 &&
                  `${unresolvedGroups} groupe(s) sans affectation valide ou déjà importé(s). `}
                Les lignes à vérifier sont affichées en premier. Vous pouvez
                replier manuellement les groupes; tous restent accessibles.
              </p>
            </section>
            {target && preview.groups.length > 1 && (
              <p className="helper">
                Seuls les sous-comptes prêts à importer vers « {target} » sont
                présélectionnés. Vérifiez les affectations ci-dessous.
              </p>
            )}
            {!!preview.unmatched_cards?.length && (
              <div className="warning" role="alert">
                <AlertTriangle size={18} />
                <p>
                  Les numéros suivants du relevé ne correspondent pas aux
                  identifiants de la carte sélectionnée :{" "}
                  {preview.unmatched_cards.join(", ")}. Vérifiez le compte de
                  destination avant d’importer.
                </p>
              </div>
            )}
            {preview.groups.some((g) => g.status !== "ready") && (
              <div className="warning">
                <AlertTriangle size={18} />
                <p>
                  Choisissez un compte de destination pour les groupes sans
                  correspondance. Les groupes sans compte ou déjà importés ne
                  seront pas enregistrés.
                </p>
              </div>
            )}
            {preview.groups.map((group) => (
              <section
                className="panel import-group"
                key={group.source_identifier}
              >
                <div className="group-heading">
                  <label className="check">
                    <input
                      type="checkbox"
                      aria-label={`Importer ${group.source_identifier}`}
                      checked={selected.includes(group.source_identifier)}
                      disabled={busy || group.status !== "ready"}
                      onChange={() => toggle(group.source_identifier)}
                    />
                    <strong>
                      {kind === "checking"
                        ? group.source_identifier
                        : "Carte de crédit"}
                    </strong>
                    <ArrowRight size={14} />
                  </label>
                  {kind === "checking" ? (
                    <label className="group-destination">
                      Compte dans l’application
                      <select
                        aria-label={`Compte de destination pour ${group.source_identifier}`}
                        disabled={busy}
                        value={group.account?.id || ""}
                        onChange={(e) =>
                          void assignAccount(
                            group.source_identifier,
                            e.target.value,
                          )
                        }
                      >
                        <option value="">Choisir un compte</option>
                        {accounts.data
                          ?.filter((a) => a.kind === kind)
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                              {a.identifiers ? ` · ${a.identifiers}` : ""}
                            </option>
                          ))}
                      </select>
                    </label>
                  ) : (
                    <span>{group.account?.name}</span>
                  )}
                  <span
                    className={`badge ${group.status === "ready" ? "income" : "neutral"}`}
                  >
                    {statusLabels[group.status]}
                  </span>
                </div>
                <details
                  open={!collapsedGroups[group.source_identifier]}
                  onToggle={(event) => {
                    const isOpen = event.currentTarget.open;
                    setCollapsedGroups((current) => {
                      const collapsed = !isOpen;
                      return current[group.source_identifier] === collapsed
                        ? current
                        : {
                            ...current,
                            [group.source_identifier]: collapsed,
                          };
                    });
                  }}
                >
                  <summary>
                    {group.transactions.length} transaction(s)
                    {reviewTransactions(group).length > 0 &&
                      ` · ${reviewTransactions(group).length} à vérifier`}
                  </summary>
                  {reviewTransactions(group).length > 0 && (
                    <button
                      type="button"
                      className="button secondary compact"
                      onClick={() =>
                        setShowAllTransactions((current) => ({
                          ...current,
                          [group.source_identifier]:
                            !current[group.source_identifier],
                        }))
                      }
                    >
                      {showAllTransactions[group.source_identifier]
                        ? "Afficher seulement les lignes à vérifier"
                        : `Afficher les ${group.transactions.length - reviewTransactions(group).length} autres transactions`}
                    </button>
                  )}
                  <div className="table-wrap preview-table">
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Description</th>
                          <th>Nature</th>
                          <th className="number">Montant</th>
                          <th>Catégorie</th>
                          <th>Contrôle</th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayedTransactions(group).map((t) => (
                          <tr
                            key={t.line}
                            className={
                              needsReview(t) ? "import-review-row" : undefined
                            }
                          >
                            <td className="nowrap">{dateLabel(t.date)}</td>
                            <td>{t.description}</td>
                            <td>
                              <span className={`badge ${t.kind}`}>
                                {kindLabel(t.kind)}
                              </span>
                            </td>
                            <td className="number">
                              {money(t.amount_cents, company.data?.currency)}
                            </td>
                            <td>
                              {t.kind === "expense" ? (
                                <>
                                  <CategorySelect
                                    categories={categories.data || []}
                                    value={resolvedCategory(
                                      t,
                                      overrides,
                                      defaultCategoryId,
                                    )}
                                    label={`Catégorie ligne ${t.line}`}
                                    disabled={busy || group.status !== "ready"}
                                    onChange={(value) =>
                                      setOverrides((values) => ({
                                        ...values,
                                        [String(t.line)]: value,
                                      }))
                                    }
                                  />
                                  {t.category_rule && (
                                    <small
                                      className="block muted"
                                      title={ruleLabel(t.category_rule)}
                                    >
                                      Proposée par une règle · modifiable
                                    </small>
                                  )}
                                  {t.source_category && (
                                    <small className="block muted">
                                      Catégorie du relevé : {t.source_category}
                                    </small>
                                  )}
                                </>
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                            <td>
                              {t.possible_duplicate
                                ? "Doublon possible"
                                : t.repeated_in_file
                                  ? "Répétée dans le fichier"
                                  : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </section>
            ))}
            <section className="panel bulk-confirm">
              {missing > 0 && (
                <div className="warning">
                  <AlertTriangle size={18} />
                  <p>
                    {missing} dépense(s) sans catégorie. Une confirmation vous
                    sera demandée avant l’enregistrement.
                  </p>
                </div>
              )}
              {duplicates > 0 && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={allowDuplicates}
                    onChange={(e) => setAllowDuplicates(e.target.checked)}
                  />
                  Je souhaite conserver les {duplicates} doublons possibles.
                </label>
              )}
              <label className="check">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                J’ai vérifié les comptes de destination et les transactions
                sélectionnées.
              </label>
              <button
                className="button"
                disabled={
                  busy ||
                  !rows.length ||
                  !confirmed ||
                  (duplicates > 0 && !allowDuplicates)
                }
                onClick={save}
              >
                {busy
                  ? "Import en cours…"
                  : `Importer ${rows.length} transactions`}
              </button>
            </section>
          </>
        )
      )}
    </>
  );
}
