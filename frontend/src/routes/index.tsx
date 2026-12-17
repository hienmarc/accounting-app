import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowUpRight, Building2, Plus, Pencil } from "lucide-react";
import { type Company, useApi } from "../api";
import {
  CompanyForm,
  Empty,
  ErrorBox,
  HelpTip,
  Loading,
  Modal,
} from "../components/ui";
import { useLocalStorageState } from "../hooks/use-local-storage-state";

function isShowArchived(value: unknown): value is boolean {
  return typeof value === "boolean";
}

export const Route = createFileRoute("/")({ component: Home });
function Home() {
  const { data, error, reload } = useApi<Company[]>("/companies");
  const [editing, setEditing] = useState<Company | "new" | null>(null);
  const [showArchived, setShowArchived] = useLocalStorageState(
    "accounting-app:home-filters",
    false,
    isShowArchived,
  );
  return (
    <>
      <div className="breadcrumb">Espace de travail</div>
      <div className="page-heading">
        <div>
          <div className="eyebrow">VOTRE VUE D’ENSEMBLE</div>
          <h1>
            Mes entreprises
            <HelpTip text="Chaque entreprise possède son propre tableau de bord, ses comptes, ses transactions et ses justificatifs." />
          </h1>
          <p>Un espace dédié pour les finances de chaque entreprise.</p>
        </div>
        <button className="button" onClick={() => setEditing("new")}>
          <Plus size={17} /> Nouvelle entreprise
        </button>
      </div>
      <ErrorBox message={error} />
      <div className="section-heading">
        <h2>
          Vos entreprises{" "}
          <span className="count">
            {data?.filter((c) => !c.archived).length || 0}
          </span>
        </h2>
        <label className="check muted">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />{" "}
          Afficher les archives
        </label>
      </div>
      {!data && !error ? (
        <Loading />
      ) : data?.filter((c) => showArchived || !c.archived).length ? (
        <div className="company-grid">
          {data
            .filter((c) => showArchived || !c.archived)
            .map((c) => (
              <article className="company-card" key={c.id}>
                <div className="company-card-top">
                  <div className="company-symbol">
                    <Building2 size={24} />
                  </div>
                  <button
                    className="icon-button"
                    aria-label={`Modifier ${c.name}`}
                    onClick={() => setEditing(c)}
                  >
                    <Pencil size={16} />
                  </button>
                </div>
                <h2>{c.name}</h2>
                <p>{c.notes || "Comptes, transactions et justificatifs"}</p>
                <div className="company-card-bottom">
                  <span className="badge neutral">
                    {c.currency}
                    {c.archived ? " · Archivée" : ""}
                  </span>
                  <Link to="/companies/$companyId" params={{ companyId: c.id }}>
                    Ouvrir l’entreprise <ArrowUpRight size={16} />
                  </Link>
                </div>
              </article>
            ))}
          <button
            className="new-company-card"
            onClick={() => setEditing("new")}
          >
            <Plus size={25} />
            <span>Ajouter une entreprise</span>
          </button>
        </div>
      ) : (
        data && (
          <Empty title="Votre première entreprise">
            Créez une entreprise, ajoutez un compte, puis importez votre premier
            relevé bancaire.
          </Empty>
        )
      )}
      <div className="info-panel">
        <div className="info-mark">01 — 03</div>
        <div>
          <h3>Une tenue de livres bien organisée</h3>
          <p>
            Créez votre entreprise, importez vos relevés et associez vos reçus
            aux transactions. Tout reste regroupé au bon endroit.
          </p>
        </div>
      </div>
      {editing && (
        <Modal
          title={
            editing === "new" ? "Nouvelle entreprise" : "Modifier l’entreprise"
          }
          onClose={() => setEditing(null)}
        >
          <CompanyForm
            initial={editing === "new" ? undefined : editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              reload();
            }}
          />
        </Modal>
      )}
    </>
  );
}
