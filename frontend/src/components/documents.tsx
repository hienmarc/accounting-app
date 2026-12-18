import { useState } from "react";
import { Download, FileText, Paperclip, Trash2, Upload } from "lucide-react";
import { api, useApi, type TransactionDetail } from "../api";
import { ErrorBox, Loading } from "./ui";

export function TransactionDocuments({
  transactionId,
  onChanged,
}: {
  transactionId: string;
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
      onChanged={() => {
        transaction.reload();
        onChanged();
      }}
    />
  );
}

export function DocumentsPanel({
  transaction,
  onChanged,
}: {
  transaction: TransactionDetail;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [previewId, setPreviewId] = useState<string | null>(null);
  const preview = transaction.documents.find((d) => d.id === previewId);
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
      <label className={`upload-zone ${busy ? "disabled" : ""}`}>
        <Upload size={25} />
        <strong>Ajouter des justificatifs</strong>
        <span>PDF, JPEG, PNG, WebP · 20 Mo par fichier</span>
        <input
          aria-label="Ajouter des justificatifs"
          type="file"
          multiple
          disabled={busy}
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
              <button
                type="button"
                className="document-preview-button"
                aria-expanded={previewId === d.id}
                onClick={() => setPreviewId(previewId === d.id ? null : d.id)}
              >
                {d.filename}
              </button>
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
              disabled={busy}
              onClick={() => remove(d.id)}
            >
              <Trash2 size={17} />
            </button>
          </div>
        ))}
      </div>
      {preview && (
        <div className="document-preview">
          <div className="document-preview-heading">
            <strong>Aperçu : {preview.filename}</strong>
            <button type="button" onClick={() => setPreviewId(null)}>
              Fermer l’aperçu
            </button>
          </div>
          {preview.content_type === "application/pdf" ? (
            <iframe
              title={`Aperçu de ${preview.filename}`}
              src={`/api/documents/${preview.id}/file`}
            />
          ) : preview.content_type.startsWith("image/") ? (
            <img
              src={`/api/documents/${preview.id}/file`}
              alt={`Aperçu de ${preview.filename}`}
            />
          ) : (
            <p>Ce format ne peut pas être affiché en aperçu.</p>
          )}
        </div>
      )}
      {!transaction.documents.length && (
        <p className="note">Aucun justificatif joint pour le moment.</p>
      )}
    </section>
  );
}
