import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Building2,
  CheckCircle2,
  ClipboardList,
  Landmark,
  Paperclip,
} from "lucide-react";

export const Route = createFileRoute("/help")({ component: HelpPage });

const steps = [
  {
    number: "01",
    Icon: Building2,
    title: "Créer une entreprise",
    description:
      "Dans « Mes entreprises », choisissez Nouvelle entreprise. Par exemple : Atelier Boréal inc., devise CAD. Une entreprise sépare ses comptes, ses transactions et ses justificatifs des autres entreprises.",
    action: <Link to="/">Aller à Mes entreprises</Link>,
  },
  {
    number: "02",
    Icon: Landmark,
    title: "Ajouter les comptes",
    description:
      "Ouvrez l’entreprise et choisissez « Ajouter un compte » dans l’onglet Comptes. Créez par exemple « Opérations » en compte bancaire avec l’identifiant 01234567-EOP, puis « Visa affaires » en carte de crédit avec les quatre derniers chiffres 8000. Gardez les zéros initiaux des identifiants bancaires.",
  },
  {
    number: "03",
    Icon: ArrowDownToLine,
    title: "Importer les relevés",
    description:
      "Choisissez Importer un relevé, le type correspondant et le fichier CSV. Un relevé bancaire peut contenir plusieurs sous-comptes : vérifiez leur association aux comptes de l’entreprise. Pour une carte, sélectionnez un compte de crédit. Affichez l’aperçu avant de continuer.",
  },
  {
    number: "04",
    Icon: ClipboardList,
    title: "Vérifier et classer",
    description:
      "Contrôlez les dates, descriptions, montants, comptes de destination et catégories proposées. Les règles de catégories facilitent les prochains imports, mais restent modifiables. Examinez les doublons signalés et confirmez seulement les transactions à conserver.",
    action: <Link to="/categories">Configurer les catégories et règles</Link>,
  },
  {
    number: "05",
    Icon: Paperclip,
    title: "Compléter les transactions",
    description:
      "Dans l’onglet Transactions de l’entreprise, ouvrez une transaction pour corriger sa nature, sa catégorie ou ses notes. Joignez les reçus et factures aux dépenses pour conserver les pièces avec la bonne transaction. Les transferts et paiements de carte sont exclus des totaux de revenus et dépenses.",
  },
  {
    number: "06",
    Icon: ArrowUpFromLine,
    title: "Exporter les données",
    description:
      "Cliquez sur Exporter Excel dans la barre du haut. Choisissez l’entreprise, les comptes et la période, puis le format de téléchargement. Excel seul fournit le classeur .xlsx. L’archive ZIP inclut aussi les justificatifs. Après extraction, gardez le dossier justificatifs à côté du classeur.",
  },
];

function HelpPage() {
  return (
    <>
      <div className="breadcrumb">Espace de travail / Aide</div>
      <div className="page-heading">
        <div>
          <div className="eyebrow">GUIDE DE DÉMARRAGE</div>
          <h1>Comment utiliser Compta</h1>
          <p>
            Un parcours complet, de la création d’une entreprise à l’export de
            vos données.
          </p>
        </div>
      </div>

      <section className="panel help-intro">
        <CheckCircle2 size={21} />
        <p>
          Exemple : créez <strong>Atelier Boréal inc.</strong>, ajoutez ses
          comptes bancaires et carte, importez leurs relevés CSV, vérifiez les
          transactions, puis exportez le tout dans un classeur Excel.
        </p>
      </section>

      <div className="help-steps">
        {steps.map(({ number, Icon, title, description, action }) => (
          <article className="panel help-step" key={number}>
            <div className="help-step-number">{number}</div>
            <div className="help-step-icon">
              <Icon size={20} />
            </div>
            <div>
              <h2>{title}</h2>
              <p>{description}</p>
              {action}
            </div>
          </article>
        ))}
      </div>

      <section className="panel help-notes">
        <h2>À retenir</h2>
        <ul>
          <li>
            Les tableaux de bord totalisent les transactions importées; ils ne
            représentent pas le solde réel d’un compte bancaire.
          </li>
          <li>
            Les données et fichiers sont conservés localement. Un export Excel
            n’est pas une sauvegarde complète : pour une sauvegarde, copiez
            ensemble la base et les fichiers de données.
          </li>
          <li>
            Les modèles Excel personnalisés peuvent être gérés dans{" "}
            <Link to="/excel-templates">Modèles Excel</Link>.
          </li>
        </ul>
      </section>
    </>
  );
}
