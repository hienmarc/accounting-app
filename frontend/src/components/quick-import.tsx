import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Upload } from "lucide-react";
import { useApi, type Account, type Company } from "../api";
import { prepareImport, type PreparedImport } from "./import-preview";
import { ErrorBox, Loading, Modal } from "./ui";

export function QuickImport({
  companies,
  onReady,
}: {
  companies: ReturnType<typeof useApi<Company[]>>;
  onReady: (draft: PreparedImport) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="button secondary compact"
        onClick={() => setOpen(true)}
      >
        <Upload size={15} /> Importer
      </button>
      {open && (
        <ImportDialog
          companies={companies}
          onReady={onReady}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}

function ImportDialog({
  companies,
  onReady,
  close,
}: {
  companies: ReturnType<typeof useApi<Company[]>>;
  onReady: (draft: PreparedImport) => void;
  close: () => void;
}) {
  const navigate = useNavigate();
  const [companyId, setCompanyId] = useState("");
  const [kind, setKind] = useState<Account["kind"] | "">("");
  const [accountId, setAccountId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const accounts = useApi<Account[]>(
    companyId ? `/companies/${companyId}/accounts` : null,
  );
  const choices = accounts.data?.filter((a) => a.kind === kind);
  const account = choices?.find((a) => a.id === accountId);

  function chooseAccount(id: string) {
    setAccountId(id);
    setFile(null);
    setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!account || !file || busy) return;
    setBusy(true);
    setError("");
    try {
      const preview = await prepareImport(
        companyId,
        account.kind,
        file,
        account,
      );
      await navigate({
        to: "/company-imports/$companyId",
        params: { companyId },
        search: { kind: account.kind, accountId: account.id },
      });
      onReady({ file, account, preview });
      close();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Importer un relevé" onClose={busy ? () => {} : close}>
      <form className="form" onSubmit={submit}>
        <label>
          Entreprise
          <select
            aria-label="Entreprise"
            required
            disabled={busy}
            value={companyId}
            onChange={(e) => {
              setCompanyId(e.target.value);
              setKind("");
              chooseAccount("");
            }}
          >
            <option value="">Choisir une entreprise</option>
            {companies.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {!companies.data && !companies.error && <Loading />}
        {companies.data?.length === 0 && (
          <p className="helper">
            Créez une entreprise pour importer un relevé.
          </p>
        )}
        {companyId && (
          <label>
            Type d’import
            <select
              aria-label="Type d’import"
              required
              disabled={busy}
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as Account["kind"] | "");
                chooseAccount("");
              }}
            >
              <option value="">Choisir le type d’import</option>
              <option value="checking">Relevé de compte bancaire</option>
              <option value="credit_card">
                Carte de crédit — import simple
              </option>
            </select>
          </label>
        )}
        {kind && !choices && !accounts.error && <Loading />}
        {kind &&
          choices &&
          (choices.length ? (
            <label>
              Compte
              <select
                aria-label="Compte"
                required
                value={accountId}
                disabled={busy}
                onChange={(e) => chooseAccount(e.target.value)}
              >
                <option value="">Choisir un compte</option>
                {choices.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.identifiers ? ` · ${a.identifiers}` : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="helper">
              Aucun compte de ce type dans cette entreprise.
            </p>
          ))}
        {account && (
          <label className="upload-zone" key={account.id}>
            <Upload size={24} />
            <strong>{file?.name || "Choisir un fichier CSV"}</strong>
            <input
              aria-label="Fichier CSV"
              type="file"
              required
              disabled={busy}
              accept=".csv,text/csv"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setError("");
              }}
            />
          </label>
        )}
        <ErrorBox
          message={error || companies.error || (companyId && accounts.error)}
        />
        <div className="form-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={close}
          >
            Annuler
          </button>
          {account && file && (
            <button type="submit" className="button" disabled={busy}>
              {busy ? "Analyse en cours…" : "OK"}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
