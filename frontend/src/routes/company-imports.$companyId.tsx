import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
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
  type Preview,
  type BulkImportPreview,
  type BulkImportResult,
  type ExpenseCategory,
  type CsvColumnsPreview,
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
  archived: "Compte archivé",
  already_imported: "Déjà importé",
};
const columnFields = [
  ["date", "Date", true],
  ["description", "Description", true],
  ["amount", "Montant signé", false],
  ["debit", "Débit", false],
  ["credit", "Crédit", false],
  ["category", "Catégorie", false],
  ["card_label", "Libellé de carte ou sous-compte", false],
  ["notes", "Notes", false],
] as const;
type ColumnField = (typeof columnFields)[number][0];
type ColumnMapping = Record<ColumnField, string>;
const emptyColumnMapping: ColumnMapping = {
  date: "",
  description: "",
  amount: "",
  debit: "",
  credit: "",
  category: "",
  card_label: "",
  notes: "",
};
function CompanyImportPage() {
  const { companyId } = Route.useParams(),
    company = useApi<Company>(`/companies/${companyId}`),
    categories = useApi<ExpenseCategory[]>("/categories"),
    accounts = useApi<Account[]>(`/companies/${companyId}/accounts`);
  const search = Route.useSearch();
  const [kind, setKind] = useState(search.kind || "checking"),
    [format, setFormat] = useState<"bank" | "custom">("bank"),
    [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState<BulkImportPreview | null>(null),
    [result, setResult] = useState<BulkImportResult | null>(null),
    [columns, setColumns] = useState<string[] | null>(null),
    [sampleRows, setSampleRows] = useState<string[][]>([]),
    [columnMapping, setColumnMapping] =
      useState<ColumnMapping>(emptyColumnMapping),
    [customAccountId, setCustomAccountId] = useState(search.accountId || "");
  const [creditAccountId, setCreditAccountId] = useState(
    search.kind === "credit_card" ? search.accountId || "" : "",
  );
  const creditAccount = accounts.data?.find(
    (a) => a.id === creditAccountId && a.kind === "credit_card" && !a.archived,
  );
  const customAccount = accounts.data?.find(
    (a) => a.id === customAccountId && a.kind === kind && !a.archived,
  );
  const columnMappingValid =
    Boolean(columnMapping.date && columnMapping.description) &&
    (Boolean(columnMapping.amount) &&
    !columnMapping.debit &&
    !columnMapping.credit
      ? true
      : !columnMapping.amount &&
        Boolean(columnMapping.debit && columnMapping.credit));
  const [accountMappings, setAccountMappings] = useState<
    Record<string, string>
  >({});
  const [selected, setSelected] = useState<string[]>([]),
    [defaultCategoryId, setDefaultCategoryId] = useState(""),
    [overrides, setOverrides] = useState<Record<string, string>>({}),
    [confirmed, setConfirmed] = useState(false),
    [allowDuplicates, setAllowDuplicates] = useState(false),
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
    duplicates = rows.filter((t) => t.possible_duplicate).length;
  function reset() {
    setPreview(null);
    setResult(null);
    setConfirmed(false);
    setOverrides({});
    setSelected([]);
    setAccountMappings({});
    setColumns(null);
    setSampleRows([]);
    setColumnMapping(emptyColumnMapping);
    setError("");
  }
  async function inspect(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    if (format !== "custom") {
      reset();
    } else {
      setPreview(null);
      setResult(null);
      setConfirmed(false);
      setError("");
    }
    setBusy(true);
    const form = new FormData();
    form.append("file", file);
    try {
      let next: BulkImportPreview;
      if (format === "custom") {
        if (!customAccount)
          throw new Error("Choisissez un compte actif du type sélectionné.");
        if (!columns) {
          const found = await api<CsvColumnsPreview>(
            `/accounts/${customAccount.id}/imports/preview?kind=${kind}&custom_csv=true`,
            { method: "POST", body: form },
          );
          setColumns(found.columns);
          setSampleRows(found.sample_rows);
          return;
        }
        if (!columnMappingValid)
          throw new Error(
            "Associez la date, la description et un montant ou les colonnes débit et crédit.",
          );
        form.append(
          "column_mapping",
          JSON.stringify(
            Object.fromEntries(
              Object.entries(columnMapping).map(([field, column]) => [
                field,
                column === "" ? null : Number(column),
              ]),
            ),
          ),
        );
        const simple = await api<Preview>(
          `/accounts/${customAccount.id}/imports/preview?kind=${kind}&custom_csv=true`,
          { method: "POST", body: form },
        );
        next = {
          filename: simple.filename,
          groups: [
            {
              source_identifier: "custom-csv",
              account: customAccount,
              status: simple.already_imported ? "already_imported" : "ready",
              transactions: simple.transactions,
            },
          ],
        };
      } else if (kind === "credit_card") {
        if (!creditAccount)
          throw new Error("Choisissez un compte de carte de crédit actif.");
        const simple = await api<Preview>(
          `/accounts/${creditAccount.id}/imports/preview?kind=credit_card`,
          { method: "POST", body: form },
        );
        next = {
          filename: simple.filename,
          groups: [
            {
              source_identifier: "credit-card",
              account: creditAccount,
              status: simple.already_imported ? "already_imported" : "ready",
              transactions: simple.transactions,
            },
          ],
        };
      } else {
        next = await api<BulkImportPreview>(
          `/companies/${companyId}/imports/preview?kind=checking`,
          { method: "POST", body: form },
        );
      }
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
          preview.groups.map((g) => [
            g.source_identifier,
            g.account?.archived ? "" : g.account?.id || "",
          ]),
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
      if (format === "custom") {
        if (!customAccount)
          throw new Error("Choisissez un compte actif du type sélectionné.");
        form.append(
          "column_mapping",
          JSON.stringify(
            Object.fromEntries(
              Object.entries(columnMapping).map(([field, column]) => [
                field,
                column === "" ? null : Number(column),
              ]),
            ),
          ),
        );
        const imported = await api<{ id: string; transaction_count: number }>(
          `/accounts/${customAccount.id}/imports?kind=${kind}&custom_csv=true&allow_possible_duplicates=${allowDuplicates}&allow_uncategorized=${missing > 0}`,
          { method: "POST", body: form },
        );
        setResult({
          imports: [{ ...imported, account_id: customAccount.id }],
          account_count: 1,
          transaction_count: imported.transaction_count,
        });
      } else if (kind === "credit_card") {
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
        preview.groups.map((g) => [
          g.source_identifier,
          g.account?.archived ? "" : g.account?.id || "",
        ]),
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
            <HelpTip text="Sélectionnez le format adapté, chargez le CSV puis vérifiez l’aperçu. Pour les chèques, chaque sous-compte du fichier peut être associé à un compte; pour une carte, choisissez le compte de destination." />
          </h1>
          <p>
            {format === "custom"
              ? "Associez les colonnes de votre CSV aux champs de transaction et choisissez un compte de destination."
              : kind === "checking"
                ? "Répartissez les sous-comptes d’un relevé chèques vers les comptes de l’entreprise."
                : "Importez les transactions de votre carte dans un compte de crédit choisi."}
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
              Format du CSV
              <select
                aria-label="Format du CSV"
                disabled={busy}
                value={format}
                onChange={(e) => {
                  setFormat(e.target.value as "bank" | "custom");
                  reset();
                }}
              >
                <option value="bank">Format bancaire reconnu</option>
                <option value="custom">Associer les colonnes d’un CSV</option>
              </select>
            </label>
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
                <option value="checking">Relevé de compte chèques</option>
                <option value="credit_card">
                  Carte de crédit — import simple
                </option>
              </select>
            </label>
            {format === "custom" ? (
              <label>
                Compte de destination
                <select
                  aria-label="Compte de destination"
                  value={customAccountId}
                  disabled={busy}
                  required
                  onChange={(e) => {
                    setCustomAccountId(e.target.value);
                    reset();
                  }}
                >
                  <option value="">Choisir un compte</option>
                  {accounts.data
                    ?.filter((a) => a.kind === kind && !a.archived)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                        {a.identifiers ? ` · ${a.identifiers}` : ""}
                      </option>
                    ))}
                </select>
              </label>
            ) : (
              kind === "credit_card" && (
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
                      ?.filter((a) => a.kind === "credit_card" && !a.archived)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                          {a.identifiers ? ` · ${a.identifiers}` : ""}
                        </option>
                      ))}
                  </select>
                </label>
              )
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
            {format === "custom"
              ? "Les champs obligatoires sont la date, la description et un montant signé ou les colonnes débit/crédit. Pour une carte, un montant positif correspond à un achat; pour les chèques, à un dépôt. Les colonnes catégorie, libellé et notes sont facultatives."
              : kind === "checking"
                ? "Les numéros de compte-souscompte proposent les affectations ; vous pouvez les modifier. Seuls les comptes chèques de cette entreprise sont proposés."
                : "Format carte fourni ou CSV simple avec en-tête date,description,montant (montant positif = achat). Seuls les comptes de carte de crédit sont proposés."}{" "}
            Les règles proposent les catégories ; la catégorie de secours
            s’applique si aucune règle ne correspond.{" "}
            <Link to="/categories">Gérer les catégories et règles</Link>.
          </p>
          <label className="upload-zone">
            <Upload size={26} />
            <strong>{file?.name || "Choisir un relevé CSV"}</strong>
            <span>
              {format === "custom"
                ? "Choisissez un compte de destination pour ce fichier."
                : kind === "checking"
                  ? "Un fichier peut alimenter plusieurs comptes chèques."
                  : "Un fichier sera importé dans la carte de crédit sélectionnée."}
            </span>
            <input
              aria-label={
                format === "custom"
                  ? "CSV à associer"
                  : kind === "checking"
                    ? "Relevé multi-comptes CSV"
                    : "Relevé de carte de crédit CSV"
              }
              required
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
              !file ||
              busy ||
              company.data?.archived ||
              (format === "custom"
                ? !customAccount
                : kind === "credit_card" && !creditAccount) ||
              (format === "custom" && Boolean(columns) && !columnMappingValid)
            }
          >
            {busy
              ? "Analyse en cours…"
              : format === "custom"
                ? columns
                  ? "Analyser les transactions"
                  : "Lire les colonnes"
                : kind === "credit_card"
                  ? "Afficher l’aperçu"
                  : "Afficher les affectations"}
            <ArrowRight size={16} />
          </button>
        </form>
      </section>
      {format === "custom" && columns && (
        <section className="panel bulk-upload">
          <h2>Associer les colonnes du fichier</h2>
          <p className="helper">
            Choisissez une colonne pour chaque champ. Une seule colonne de
            montant ou les deux colonnes débit et crédit sont requises.
          </p>
          <div className="bulk-options">
            {columnFields.map(([field, label, required]) => (
              <label key={field}>
                {label}
                {required && " (obligatoire)"}
                <select
                  aria-label={`Colonne ${label}`}
                  disabled={busy}
                  value={columnMapping[field]}
                  onChange={(e) => {
                    setColumnMapping((current) => ({
                      ...current,
                      [field]: e.target.value,
                    }));
                    setPreview(null);
                    setResult(null);
                    setSelected([]);
                    setConfirmed(false);
                  }}
                >
                  <option value="">Ne pas associer</option>
                  {columns.map((column, index) => (
                    <option key={index} value={index}>
                      {column} · colonne {index + 1}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {sampleRows.length > 0 && (
            <div className="table-wrap preview-table">
              <table>
                <thead>
                  <tr>
                    {columns.map((column, index) => (
                      <th key={index}>
                        {column} · {index + 1}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sampleRows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {columns.map((_, index) => (
                        <td key={index}>{row[index] || ""}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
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
                <h2>
                  {kind === "checking" && format !== "custom"
                    ? "Affectations du relevé"
                    : format === "custom"
                      ? "Aperçu du CSV personnalisé"
                      : "Aperçu de la carte de crédit"}
                </h2>
                <p>
                  {kind === "checking" && format !== "custom"
                    ? `${preview.groups.length} sous-compte(s) détecté(s) · `
                    : ""}
                  {rows.length} transaction(s) sélectionnée(s)
                </p>
              </div>
            </div>
            {preview.groups.some((g) => g.status !== "ready") && (
              <div className="warning">
                <AlertTriangle size={18} />
                <p>
                  Choisissez un compte de destination pour les groupes sans
                  correspondance. Les groupes sans compte, archivés ou déjà
                  importés ne seront pas enregistrés.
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
                      {format === "custom"
                        ? "CSV personnalisé"
                        : kind === "checking"
                          ? group.source_identifier
                          : "Carte de crédit"}
                    </strong>
                    <ArrowRight size={14} />
                  </label>
                  {kind === "checking" && format !== "custom" ? (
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
                          ?.filter((a) => a.kind === kind && !a.archived)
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
                <details open={group.status === "ready"}>
                  <summary>{group.transactions.length} transaction(s)</summary>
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
                        {group.transactions.map((t) => (
                          <tr key={t.line}>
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
                                      title={`${t.category_rule.operator} : ${t.category_rule.pattern}`}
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
