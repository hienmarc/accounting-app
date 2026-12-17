import { useRef, useState, type FormEvent } from "react";
import { Download } from "lucide-react";
import {
  currentMonth,
  useApi,
  type Company,
  type Account,
  type ExcelTemplateLibrary,
} from "../api";
import { ErrorBox, HelpTip, Loading, Modal } from "./ui";
import { type ExportView, type ExportPeriodMode } from "./export-view";

export type ExportDefaults = ExportView & {
  companyId?: string;
  accountId?: string;
};
type Options = { companies: Company[]; accounts: Account[] };
const monthEnd = (month: string) =>
  new Date(
    Number(month.slice(0, 4)),
    Number(month.slice(5, 7)),
    0,
  ).toLocaleDateString("sv-SE");

export function ExportDialog({
  initial,
  onClose,
}: {
  initial: ExportDefaults;
  onClose: () => void;
}) {
  const { data, error: loadError, reload } = useApi<Options>("/export/options");
  const {
    data: templateLibrary,
    error: templateError,
    reload: reloadTemplates,
  } = useApi<ExcelTemplateLibrary>("/export/templates");
  const [companyId, setCompanyId] = useState(initial.companyId || "");
  const [templateId, setTemplateId] = useState("");
  const [mode, setMode] = useState<ExportPeriodMode>(initial.mode);
  const [month, setMonth] = useState(initial.month || currentMonth());
  const [year, setYear] = useState(
    (initial.month || currentMonth()).slice(0, 4),
  );
  const [start, setStart] = useState(initial.start || `${month}-01`);
  const [end, setEnd] = useState(initial.end || monthEnd(month));
  // null means all eligible accounts, including those loaded after opening.
  const [selected, setSelected] = useState<string[] | null>(
    initial.accountId ? [initial.accountId] : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const accounts = (data?.accounts || []).filter(
    (a) => !companyId || a.company_id === companyId,
  );
  const chosen = selected ?? accounts.map((a) => a.id);
  const allChecked =
    accounts.length > 0 && accounts.every((a) => chosen.includes(a.id));

  function changeMode(next: ExportPeriodMode) {
    if (next === "range" && mode === "month") {
      setStart(`${month}-01`);
      setEnd(monthEnd(month));
    } else if (next === "range" && mode === "year") {
      setStart(`${year}-01-01`);
      setEnd(`${year}-12-31`);
    }
    setMode(next);
  }
  function toggle(id: string, checked: boolean) {
    setSelected(
      checked ? [...chosen, id] : chosen.filter((value) => value !== id),
    );
  }
  function close() {
    if (!pending.current) onClose();
  }

  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !data) return;
    setError("");
    if (accounts.length > 0 && chosen.length === 0) {
      setError("Sélectionnez au moins un compte.");
      return;
    }
    if (mode === "range" && (!start || !end || start > end)) {
      setError(
        "Choisissez une date de début antérieure ou égale à la date de fin.",
      );
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      const params = new URLSearchParams();
      if (companyId) params.set("company_id", companyId);
      if (templateId) params.set("template_id", templateId);
      if (selected !== null)
        chosen.forEach((id) => params.append("account_ids", id));
      if (mode === "month") params.set("month", month);
      if (mode === "year") params.set("year", year);
      if (mode === "range") {
        params.set("start_date", start);
        params.set("end_date", end);
      }
      const response = await fetch(`/api/export/excel?${params}`);
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(
          typeof body?.detail === "string"
            ? body.detail
            : "Impossible de générer l’archive ZIP. Réessayez.",
        );
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download =
        response.headers
          .get("Content-Disposition")
          ?.match(/filename="([^"]+)"/)?.[1] || "Compta_export.zip";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onClose();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Impossible de télécharger l’archive ZIP.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal title="Paramètres de l’export Excel" onClose={close}>
      <form className="form" onSubmit={download}>
        <ErrorBox message={loadError || templateError || error} />
        {loadError && (
          <button type="button" className="button secondary" onClick={reload}>
            Réessayer le chargement
          </button>
        )}
        {templateError && (
          <button
            type="button"
            className="button secondary"
            onClick={reloadTemplates}
          >
            Réessayer le chargement des modèles
          </button>
        )}
        {!data && !loadError && <Loading />}
        {!templateLibrary && !templateError && <Loading />}
        {data && (
          <>
            {templateLibrary && (
              <label>
                Modèle Excel
                <select
                  aria-label="Modèle Excel"
                  value={templateId}
                  disabled={busy}
                  onChange={(event) => setTemplateId(event.target.value)}
                >
                  <option value="">Compta — Standard</option>
                  {templateLibrary.templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </select>
                <span className="helper">
                  Le modèle choisi servira pour cet export.
                </span>
              </label>
            )}
            <p className="helper">
              Le téléchargement inclut le classeur Excel et les justificatifs
              des transactions sélectionnées dans une archive ZIP.{" "}
              <HelpTip text="Après extraction, gardez le dossier justificatifs à côté du classeur. Cet export n’est pas une sauvegarde de la base complète." />
            </p>
            <label>
              Entreprise
              <select
                aria-label="Entreprise"
                value={companyId}
                disabled={busy}
                onChange={(event) => {
                  setCompanyId(event.target.value);
                  setSelected(null);
                  setError("");
                }}
              >
                <option value="">Toutes les entreprises</option>
                {data.companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.archived ? " (archivée)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Période
              <select
                aria-label="Période"
                value={mode}
                disabled={busy}
                onChange={(e) => changeMode(e.target.value as ExportPeriodMode)}
              >
                <option value="all">Toutes les dates</option>
                <option value="month">Un mois</option>
                <option value="year">Une année</option>
                <option value="range">Plage de dates</option>
              </select>
            </label>
            {mode === "month" && (
              <label>
                Mois
                <input
                  type="month"
                  required
                  value={month}
                  disabled={busy}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </label>
            )}
            {mode === "year" && (
              <label>
                Année
                <input
                  type="number"
                  min={1900}
                  max={9998}
                  required
                  value={year}
                  disabled={busy}
                  onChange={(e) => setYear(e.target.value)}
                />
              </label>
            )}
            {mode === "range" && (
              <div className="export-date-range">
                <label>
                  Du
                  <input
                    type="date"
                    required
                    value={start}
                    max={end || undefined}
                    disabled={busy}
                    onChange={(e) => setStart(e.target.value)}
                  />
                </label>
                <label>
                  Au inclus
                  <input
                    type="date"
                    required
                    value={end}
                    min={start || undefined}
                    disabled={busy}
                    onChange={(e) => setEnd(e.target.value)}
                  />
                </label>
              </div>
            )}
            <fieldset className="export-accounts" disabled={busy}>
              <legend>Comptes</legend>
              {accounts.length > 0 ? (
                <>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={allChecked}
                      onChange={(e) =>
                        setSelected(e.target.checked ? null : [])
                      }
                    />
                    Tous les comptes
                  </label>
                  <div className="export-account-list">
                    {accounts.map((a) => (
                      <label className="check" key={a.id}>
                        <input
                          type="checkbox"
                          checked={chosen.includes(a.id)}
                          onChange={(e) => toggle(a.id, e.target.checked)}
                        />
                        <span>
                          {a.name}
                          {a.archived ? " (archivé)" : ""}
                          {!companyId &&
                            ` — ${data.companies.find((c) => c.id === a.company_id)?.name || ""}`}
                        </span>
                      </label>
                    ))}
                  </div>
                </>
              ) : (
                <p className="helper">Aucun compte pour cette sélection.</p>
              )}
            </fieldset>
          </>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={close}
          >
            Annuler
          </button>
          <button
            type="submit"
            className="button"
            disabled={
              busy ||
              !data ||
              !templateLibrary ||
              Boolean(loadError || templateError)
            }
            aria-busy={busy}
          >
            {busy ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <Download size={16} />
            )}
            {busy ? "Export en cours…" : "Télécharger l’archive ZIP"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
