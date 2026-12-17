import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Copy,
  Download,
  FileSpreadsheet,
  Trash2,
  Upload,
} from "lucide-react";
import {
  api,
  useApi,
  type ExcelTemplate,
  type ExcelTemplateLibrary,
} from "../api";
import { Empty, ErrorBox, HelpTip, Loading } from "../components/ui";

export const Route = createFileRoute("/excel-templates")({
  component: ExcelTemplatesPage,
});

function templatePrompt(dataSheets: ExcelTemplateLibrary["data_sheets"]) {
  const schema = dataSheets
    .map(
      ({ sheet_name, table_name, columns }, index) =>
        `${index + 1}. Onglet \`${sheet_name}\` — tableau \`${table_name}\`\n   Colonnes : ${columns.join(", ")}`,
    )
    .join("\n\n");
  return `Je joins en pièce jointe le template Excel de base de l’application Compta. À partir de ce fichier, crée un nouveau modèle Excel personnalisé que je pourrai téléverser dans Compta, puis retourne le fichier final au format .xlsx.

Objectif du modèle :
[Décris ici le rapport ou le tableau de bord souhaité.]

Style souhaité :
[Décris ici les couleurs, la mise en page et le niveau de détail.]

Contraintes importantes :
- Conserve tous les onglets DATA \`D_*\`, leurs noms, les noms de tableaux, les en-têtes et l’ordre des colonnes indiqués ci-dessous. Ne supprime, ne renomme et n’ajoute aucun onglet \`D_*\`.
- Les en-têtes restent sur la première ligne. Ne modifie pas la structure des tableaux DATA et n’y ajoute pas de données fictives : Compta les remplira lors de l’export.
- Tu peux ajouter des onglets de présentation, des formules et des graphiques. Base-les sur les tableaux \`raw_*\` des onglets DATA.
- Pour créer un lien vers un justificatif compatible avec macOS et Windows, construis une URI de fichier absolue à partir du dossier réel du classeur avec \`CELL("filename",A1)\`, puis ajoute le chemin relatif du tableau \`raw_supporting_documents[relative_path]\` dans une formule \`HYPERLINK\`. L’export est un ZIP contenant le classeur et le dossier \`justificatifs/\`. Après extraction, garde ce dossier à côté du classeur pour que les liens fonctionnent.
- N’ajoute pas de macros, de liens ou de connexions vers des fichiers ou services externes.
- Vérifie que le classeur final s’ouvre correctement et retourne le fichier, pas seulement des instructions.

Schéma DATA obligatoire :
${schema}`;
}

function ExcelTemplatesPage() {
  const library = useApi<ExcelTemplateLibrary>("/export/templates");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const toastTimeout = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (toastTimeout.current !== null)
        window.clearTimeout(toastTimeout.current);
    },
    [],
  );

  async function copyPrompt() {
    if (!library.data) return;
    try {
      await navigator.clipboard.writeText(
        templatePrompt(library.data.data_sheets),
      );
      setError("");
      setToast(
        "Prompt copié. Utilisez-le avec un AI en joignant le fichier Excel téléchargé via « Télécharger le modèle de départ ».",
      );
      if (toastTimeout.current !== null)
        window.clearTimeout(toastTimeout.current);
      toastTimeout.current = window.setTimeout(() => setToast(""), 6000);
    } catch {
      setError(
        "Impossible de copier le prompt. Vérifiez l’accès au presse-papiers et réessayez.",
      );
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      await api<ExcelTemplate>("/export/templates", {
        method: "POST",
        body: form,
      });
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      library.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(template: ExcelTemplate) {
    if (!window.confirm(`Supprimer le modèle « ${template.name} » ?`)) return;
    setBusy(true);
    setError("");
    try {
      await api(`/export/templates/${template.id}`, { method: "DELETE" });
      library.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="breadcrumb">Espace de travail / Modèles Excel</div>
      <Link to="/" className="back-link page-back">
        <ArrowLeft size={16} />
        Retour aux entreprises
      </Link>
      <div className="page-heading">
        <div>
          <div className="eyebrow">PERSONNALISATION DES EXPORTS</div>
          <h1>
            Modèles Excel
            <HelpTip text="Téléchargez le modèle de départ, puis créez votre classeur en conservant tous les onglets D_*, les tableaux raw_* et leurs colonnes dans l’ordre indiqué ci-dessous. Vous pouvez ajouter vos propres onglets, formules et graphiques. Ajoutez ensuite le fichier .xlsx ici : il sera vérifié et conservé sur cet ordinateur. Vous pourrez le choisir lors d’un export Excel; l’export contient le classeur et, au besoin, les justificatifs dans un ZIP." />
          </h1>
          <p>
            Ajoutez vos classeurs et choisissez un modèle au moment de chaque
            export.
          </p>
        </div>
        <div className="actions">
          <a
            className="button secondary"
            href="/api/export/templates/starter"
            download
          >
            <Download size={16} />
            Télécharger le modèle de départ
          </a>
          <button
            type="button"
            className={`button secondary${library.data && !library.error ? " copy-prompt-button" : ""}`}
            disabled={!library.data || Boolean(library.error)}
            onClick={copyPrompt}
          >
            <Copy size={16} />
            Copier modèle de prompt
          </button>
        </div>
      </div>
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
      <ErrorBox message={error || library.error} />
      {library.error && (
        <button
          type="button"
          className="button secondary"
          onClick={library.reload}
        >
          Réessayer le chargement des modèles
        </button>
      )}
      <section className="panel template-upload">
        <form className="form" onSubmit={upload}>
          <h2>Ajouter un modèle</h2>
          <label className="upload-zone">
            <FileSpreadsheet size={25} />
            <strong>{file?.name || "Choisir un classeur .xlsx"}</strong>
            <span>
              Format .xlsx, 20 Mo maximum. Le classeur sera vérifié avant d’être
              ajouté à votre bibliothèque.
            </span>
            <input
              ref={fileInput}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              required
              disabled={busy}
              onChange={(event) => {
                setError("");
                setFile(event.target.files?.[0] || null);
              }}
            />
          </label>
          <div className="form-actions">
            <button className="button" type="submit" disabled={!file || busy}>
              <Upload size={16} />
              {busy ? "Enregistrement…" : "Valider et ajouter"}
            </button>
          </div>
        </form>
      </section>
      <section className="template-instructions">
        <div className="section-heading">
          <div>
            <h2>Format obligatoire des onglets DATA</h2>
            <p>
              Gardez les noms d’onglets, de tableaux et les colonnes dans cet
              ordre. Les en-têtes doivent être sur la première ligne.
            </p>
          </div>
        </div>
        {library.error ? null : !library.data ? (
          <Loading />
        ) : (
          <div className="panel table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Onglet</th>
                  <th>Tableau Excel</th>
                  <th>Colonnes requises, dans cet ordre</th>
                </tr>
              </thead>
              <tbody>
                {library.data.data_sheets.map((sheet) => (
                  <tr key={sheet.sheet_name}>
                    <td>
                      <code>{sheet.sheet_name}</code>
                    </td>
                    <td>
                      <code>{sheet.table_name}</code>
                    </td>
                    <td className="template-columns">
                      {sheet.columns.join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="note">
          Chaque onglet DATA doit contenir un tableau Excel (Insertion →
          Tableau) portant le nom indiqué. Le modèle de départ téléchargeable
          contient uniquement ces onglets et leurs tableaux vides. Créez vos
          onglets de présentation en complément; ils seront conservés dans le
          fichier exporté.
        </p>
        <p className="note">
          L’export est un ZIP contenant le classeur et les pièces dans
          <code> justificatifs/</code>. L’onglet{" "}
          <code>D_supporting_documents</code> relie leur nom, leur chemin
          relatif et l’identifiant de transaction. Dans un onglet Journal, créez
          une URI de fichier absolue, compatible avec macOS et Windows, à partir
          du dossier du classeur avec <code> CELL("filename")</code>, puis
          ajoutez
          <code> raw_supporting_documents[relative_path]</code> dans une formule
          <code> HYPERLINK</code>. Après extraction, gardez le classeur et le
          dossier <code>justificatifs/</code> côte à côte pour que les liens
          fonctionnent.
        </p>
      </section>
      <div className="section-heading">
        <div>
          <h2>
            Mes modèles{" "}
            <span className="count">{library.data?.templates.length || 0}</span>
          </h2>
          <p>Les modèles restent stockés localement sur cet ordinateur.</p>
        </div>
      </div>
      {library.error ? null : !library.data ? (
        <Loading />
      ) : library.data.templates.length ? (
        <section className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Ajouté le</th>
                  <th>Taille</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {library.data.templates.map((template) => (
                  <tr key={template.id}>
                    <td>{template.name}</td>
                    <td className="nowrap">
                      {new Date(template.created_at).toLocaleString("fr-CA")}
                    </td>
                    <td className="nowrap">
                      {new Intl.NumberFormat("fr-CA").format(template.size)} o
                    </td>
                    <td>
                      <div className="actions">
                        <a
                          className="button secondary compact"
                          href={`/api/export/templates/${template.id}/file`}
                        >
                          <Download size={14} />
                          Télécharger
                        </a>
                        <button
                          className="button danger compact"
                          disabled={busy}
                          aria-label={`Supprimer le modèle ${template.name}`}
                          onClick={() => remove(template)}
                        >
                          <Trash2 size={14} />
                          Supprimer
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <Empty title="Aucun modèle personnalisé">
          Téléchargez le modèle de départ, créez un classeur à partir de ses
          onglets DATA, puis ajoutez-le ici.
        </Empty>
      )}
    </>
  );
}
