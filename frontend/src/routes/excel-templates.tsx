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
import { ErrorBox, Loading } from "../components/ui";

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
        "Consignes copiées. Collez-les dans votre assistant IA en joignant le fichier Excel de départ.",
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
          <h1>Modèles Excel</h1>
          <p>
            Créez un rapport réutilisable. À chaque export, Compta remplit votre
            modèle avec les données sélectionnées.
          </p>
          <p className="template-shortcut">
            Vous avez déjà un modèle prêt ?{" "}
            <a href="#template-file">Passez directement à l’étape 3</a>
          </p>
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
      <div className="template-workflow">
        <section className="panel template-guide">
          <h2>
            <span>1</span>Téléchargez le classeur de départ
          </h2>
          <p>
            Il contient les onglets de données vides que Compta remplira lors de
            l’export.
          </p>
          <a className="button" href="/api/export/templates/starter" download>
            <Download size={16} /> Télécharger le modèle de départ
          </a>
          <h2>
            <span>2</span>Personnalisez-le dans Excel
          </h2>
          <p>
            Ajoutez vos propres onglets, formules et graphiques. Gardez les
            onglets <code>D_*</code> et leurs tableaux intacts.
          </p>
          <details>
            <summary>Créer le rapport avec une IA (facultatif)</summary>
            <p>
              Copiez les consignes, précisez le rapport souhaité et joignez le
              classeur de départ à votre assistant IA.
            </p>
            <button
              type="button"
              className="button secondary"
              disabled={!library.data || Boolean(library.error)}
              onClick={copyPrompt}
            >
              <Copy size={16} /> Copier les consignes pour l’IA
            </button>
          </details>
        </section>
        <form className="panel template-upload" onSubmit={upload}>
          <h2>
            <span>3</span>Ajoutez votre modèle
          </h2>
          <p>
            Choisissez votre classeur personnalisé. Compta vérifiera sa
            structure avant de l’enregistrer sur cet ordinateur.
          </p>
          <label className="upload-zone">
            <FileSpreadsheet size={25} />
            <strong>{file?.name || "Choisir un classeur .xlsx"}</strong>
            <span>
              {file
                ? "Choisir un autre fichier"
                : "Fichier .xlsx · 20 Mo maximum"}
            </span>
            <input
              id="template-file"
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

          <button className="button" type="submit" disabled={!file || busy}>
            <Upload size={16} />
            {busy && file ? "Vérification…" : "Valider et ajouter"}
          </button>
        </form>
      </div>
      <div className="section-heading">
        <div>
          <h2>
            Mes modèles{" "}
            <span className="count">{library.data?.templates.length || 0}</span>
          </h2>
          <p>
            Pour utiliser un modèle, cliquez sur « Exporter Excel » puis
            choisissez-le dans « Modèle Excel ».
          </p>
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
        <div className="panel template-empty">
          <FileSpreadsheet size={24} />
          <div>
            <strong>Aucun modèle personnalisé</strong>
            <p>Vos modèles apparaîtront ici après validation.</p>
          </div>
        </div>
      )}
      <div className="panel template-reference">
        <details>
          <summary>Quels onglets et colonnes faut-il conserver ?</summary>
          <p>
            Conservez les noms des onglets et des tableaux Excel, ainsi que
            l’ordre des colonnes. Les en-têtes doivent rester sur la première
            ligne.
          </p>
          {library.error ? (
            <p>Structure indisponible.</p>
          ) : !library.data ? (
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
        </details>
        <details>
          <summary>Comment créer des liens vers les justificatifs ?</summary>
          <p>
            Choisissez « Archive ZIP » lors de l’export. Après extraction,
            gardez le classeur et le dossier <code>justificatifs/</code> côte à
            côte.
          </p>
          <p>
            L’onglet <code>D_supporting_documents</code> associe chaque pièce à
            une transaction. Dans une formule <code>HYPERLINK</code>,
            construisez une URI absolue à partir du dossier du classeur obtenu
            avec <code>CELL("filename",A1)</code> et du chemin{" "}
            <code>raw_supporting_documents[relative_path]</code>.
          </p>
        </details>
      </div>
    </>
  );
}
