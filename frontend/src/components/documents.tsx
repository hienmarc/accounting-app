import { useState } from "react";
import {
  Download,
  ExternalLink,
  FileText,
  Paperclip,
  Trash2,
  Upload,
} from "lucide-react";
import { api, useApi, type TransactionDetail } from "../api";
import { ErrorBox, Loading } from "./ui";

export function TransactionDocuments({
  transactionId,
  locked,
  onChanged,
}: {
  transactionId: string;
  locked: boolean;
  onChanged: () => void;
}) {
  const transaction = useApi<TransactionDetail>(
    `/transactions/${transactionId}`,
  );
  if (transaction.error) return <ErrorBox message={transaction.error} />;
  if (!transaction.data) return <Loading />;
  return (
    <DocumentsPanel
      transaction={transaction.data}
      locked={locked}
      onChanged={() => {
        transaction.reload();
        onChanged();
      }}
    />
  );
}

export function DocumentsPanel({
  transaction,
  locked,
  onChanged,
}: {
  transaction: TransactionDetail;
  locked: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  async function upload(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    let added = 0;
    try {
      for (const file of files) {
        const form = new FormData();
        form.append("file", file);
        await api(`/transactions/${transaction.id}/documents`, {
          method: "POST",
          body: form,
        });
        added++;
      }
      setNotice(
        `${added} justificatif${added > 1 ? "s" : ""} ajouté${added > 1 ? "s" : ""}.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      onChanged();
    }
  }
  async function remove(id: string) {
    if (!window.confirm("Supprimer définitivement ce justificatif ?")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/documents/${id}`, { method: "DELETE" });
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel documents-panel">
      <div className="section-heading">
        <h2>
          <Paperclip size={18} />
          Justificatifs{" "}
          <span className="count">{transaction.documents.length}</span>
        </h2>
      </div>
      <p className="muted">
        Associez les reçus et factures à cette transaction.
      </p>
      <ErrorBox message={error} />
      <label className={`upload-zone ${busy || locked ? "disabled" : ""}`}>
        <Upload size={25} />
        <strong>Ajouter des justificatifs</strong>
        <span>PDF, JPEG, PNG, WebP · 20 Mo par fichier</span>
        <input
          aria-label="Ajouter des justificatifs"
          type="file"
          multiple
          disabled={busy || locked}
          accept=".pdf,.jpg,.jpeg,.png,.webp"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = "";
            void upload(files);
          }}
        />
      </label>
      {busy && (
        <p className="muted" role="status">
          Traitement en cours…
        </p>
      )}
      {notice && (
        <p className="success" role="status">
          {notice}
        </p>
      )}
      <div className="document-list">
        {transaction.documents.map((d) => (
          <div className="document" key={d.id}>
            <FileText size={23} />
            <div className="grow">
              <a
                href={`/api/documents/${d.id}/file`}
                target="_blank"
                rel="noreferrer"
              >
                {d.filename}
                <ExternalLink size={12} />
              </a>
              <small className="block muted">
                {Math.ceil(d.size / 1024)} Ko ·{" "}
                {new Date(d.created_at).toLocaleDateString("fr-CA")}
              </small>
            </div>
            <a
              className="icon-button"
              aria-label={`Télécharger ${d.filename}`}
              href={`/api/documents/${d.id}/file?download=true`}
            >
              <Download size={17} />
            </a>
            <button
              className="icon-button red"
              aria-label={`Supprimer ${d.filename}`}
              disabled={busy || locked}
              onClick={() => remove(d.id)}
            >
              <Trash2 size={17} />
            </button>
          </div>
        ))}
      </div>
      {!transaction.documents.length && (
        <p className="note">Aucun justificatif joint pour le moment.</p>
      )}
      {locked && (
        <p className="note">
          Réactivez le compte et l’entreprise pour modifier les justificatifs.
        </p>
      )}
    </section>
  );
}
