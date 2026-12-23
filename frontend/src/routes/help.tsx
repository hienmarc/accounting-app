import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowUpFromLine,
  Building2,
  ClipboardList,
  FileSpreadsheet,
  Paperclip,
  Upload,
} from "lucide-react";

export const Route = createFileRoute("/help")({ component: HelpPage });

const steps = [
  {
    Icon: Building2,
    title: "Créer une entreprise et ses comptes",
    content: (
      <>
        <p>
          Dans « Mes entreprises », cliquez sur{" "}
          <strong>Nouvelle entreprise</strong>. Saisissez son nom, vérifiez la
          devise et enregistrez.
        </p>
        <p>
          Ouvrez l’entreprise, puis l’onglet <strong>Comptes</strong>. Cliquez
          sur « Ajouter un compte » pour chaque compte bancaire ou carte de
          crédit.
        </p>
        <p>
          Conservez les zéros au début des identifiants bancaires (par exemple
          01234567-EOP). Pour une carte, indiquez les quatre derniers chiffres.
        </p>
        <Link to="/">Aller à Mes entreprises</Link>
      </>
    ),
  },
  {
    Icon: Upload,
    title: "Importer un relevé CSV",
    content: (
      <>
        <p>
          Cliquez sur <strong>Importer CSV</strong> en haut de la page.
          Choisissez l’entreprise, le type d’import et le compte. Sélectionnez
          le fichier CSV, puis cliquez sur « OK » pour afficher l’aperçu. Depuis
          un compte, son type et sa destination sont déjà sélectionnés.
        </p>
        <p>
          Si le relevé bancaire contient plusieurs sous-comptes, vérifiez la
          destination de chacun. Pour une carte de crédit, toutes les lignes
          vont dans le compte choisi.
        </p>
        <p>
          Les lignes avec doublon possible, répétition dans le fichier ou
          catégorie manquante sont affichées en premier. Les autres restent
          accessibles avec « Afficher les autres transactions ». Vérifiez aussi
          les destinations, puis cochez la confirmation pour importer.
        </p>
      </>
    ),
  },
  {
    Icon: ClipboardList,
    title: "Automatiser le classement",
    content: (
      <>
        <p>
          Dans <strong>Catégories et règles</strong>, cliquez sur « Nouvelle
          règle ». Choisissez une catégorie et précisez un motif, un montant ou
          les deux.
        </p>
        <p>
          Par exemple, pour classer un abonnement de 45 $, combinez le nom du
          fournisseur et le montant exact. Les deux conditions devront être
          remplies.
        </p>
        <p>
          Les règles s’appliquent aux prochains imports de toutes les
          entreprises. La première règle correspondante l’emporte, en commençant
          par le plus petit numéro de priorité.
        </p>
        <Link to="/categories">Configurer et tester les règles</Link>
      </>
    ),
  },
  {
    Icon: Paperclip,
    title: "Vérifier les chiffres et joindre les reçus",
    content: (
      <>
        <p>
          Dans <strong>Dashboard</strong>, choisissez un mois, une plage de
          dates ou tous les mois. Les totaux excluent les transferts et
          paiements de carte. La différence entre revenus et dépenses ne
          correspond pas au solde bancaire.
        </p>
        <p>
          Dans <strong>Transactions</strong>, la période reste sélectionnée.
          Cliquez sur la description d’une opération pour modifier sa nature, sa
          catégorie ou ses notes.
        </p>
        <p>
          Dans « Afficher », choisissez{" "}
          <strong>Dépenses sans justificatif</strong>, puis cliquez sur «
          Joindre un justificatif » sur la ligne concernée.
        </p>
      </>
    ),
  },
  {
    Icon: FileSpreadsheet,
    title: "Personnaliser un modèle Excel",
    content: (
      <>
        <p>
          <strong>Votre modèle est prêt ?</strong> Passez directement à l’étape
          3. Choisissez votre fichier .xlsx (20 Mo maximum), puis cliquez sur «
          Valider et ajouter ».
        </p>
        <Link to="/excel-templates" hash="template-file">
          Aller à l’étape 3 pour ajouter mon modèle
        </Link>
        <p>
          Pour créer un modèle, téléchargez le classeur de départ. Ajoutez vos
          onglets, formules et graphiques sans modifier les onglets{" "}
          <code>D_*</code> ni leurs tableaux. Vous pouvez aussi copier les
          consignes pour une IA.
        </p>
        <Link to="/excel-templates">Ouvrir Modèles Excel</Link>
      </>
    ),
  },
  {
    Icon: ArrowUpFromLine,
    title: "Exporter les données",
    content: (
      <>
        <p>
          Cliquez sur <strong>Exporter Excel</strong> en haut de la page.
          Vérifiez l’entreprise, les comptes et la période. Dans « Modèle Excel
          », gardez « Compta — Standard » ou choisissez un modèle personnalisé.
        </p>
        <p>
          Choisissez <strong>Excel seul</strong> pour télécharger le classeur
          .xlsx ou <strong>Archive ZIP</strong> pour inclure les justificatifs.
        </p>
        <p>
          Après extraction du ZIP, gardez le dossier <code>justificatifs/</code>{" "}
          à côté du classeur pour que les liens vers les pièces fonctionnent.
        </p>
      </>
    ),
  },
];

function HelpPage() {
  return (
    <>
      <div className="breadcrumb">Espace de travail / Aide et guide</div>
      <div className="page-heading">
        <div>
          <h1>Comment utiliser Compta</h1>
          <p>Choisissez une tâche pour afficher les étapes à suivre.</p>
        </div>
      </div>
      <div className="help-steps">
        {steps.map(({ Icon, title, content }) => (
          <details className="panel help-step" key={title}>
            <summary>
              <h2>
                <span className="help-step-icon">
                  <Icon aria-hidden="true" size={20} />
                </span>
                {title}
              </h2>
            </summary>
            <div className="help-content">{content}</div>
          </details>
        ))}
      </div>
      <section className="panel help-notes">
        <h2>Conserver une sauvegarde complète</h2>
        <p>
          Compta conserve vos données et vos fichiers sur cet ordinateur. Pour
          les sauvegarder, copiez ensemble la base de données et les fichiers
          associés. Un export Excel ne contient qu’une sélection de vos données.
        </p>
      </section>
    </>
  );
}
