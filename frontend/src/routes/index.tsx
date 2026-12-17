import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Plus, Pencil, Trash2 } from "lucide-react";
import { api, type Company, useApi } from "../api";
import {
  CompanyForm,
  Empty,
  ErrorBox,
  HelpTip,
  Loading,
  Modal,
} from "../components/ui";
import { companyIcons, defaultCompanyIcon } from "../components/company-icons";

export const Route = createFileRoute("/")({ component: Home });
function Home() {
  const { data, error, reload } = useApi<Company[]>("/companies");
  const [editing, setEditing] = useState<Company | "new" | null>(null);
  const [deleting, setDeleting] = useState<Company | null>(null);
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
          Vos entreprises <span className="count">{data?.length || 0}</span>
        </h2>
      </div>
      {!data && !error ? (
        <Loading />
      ) : data?.length ? (
        <div className="company-grid">
          {data.map((c) => {
            const Icon =
              companyIcons[c.icon] || companyIcons[defaultCompanyIcon];
            return (
              <article className="company-card" key={c.id}>
                <div className="company-card-top">
                  <div className="company-symbol">
                    <Icon size={24} />
                  </div>
                  <div className="company-card-actions">
                    <button
                      className="icon-button"
                      aria-label={`Modifier ${c.name}`}
                      onClick={() => setEditing(c)}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      className="icon-button danger-icon"
                      aria-label={`Supprimer ${c.name}`}
                      onClick={() => setDeleting(c)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <h2>{c.name}</h2>
                <p>{c.notes || "Comptes, transactions et justificatifs"}</p>
                <div className="company-card-bottom">
                  <span className="badge neutral">{c.currency}</span>
                  <Link to="/companies/$companyId" params={{ companyId: c.id }}>
                    Ouvrir l’entreprise <ArrowUpRight size={16} />
                  </Link>
                </div>
              </article>
            );
          })}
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
      {deleting && (
        <CompanyDeleteDialog
          company={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function CompanyDeleteDialog({
  company,
  onClose,
  onDeleted,
}: {
  company: Company;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(5);
  const [holding, setHolding] = useState(false);
  const holdTimeout = useRef<number | null>(null);
  const countdownInterval = useRef<number | null>(null);
  const holdStartedAt = useRef(0);

  function clearHold() {
    if (holdTimeout.current !== null) window.clearTimeout(holdTimeout.current);
    if (countdownInterval.current !== null)
      window.clearInterval(countdownInterval.current);
    holdTimeout.current = null;
    countdownInterval.current = null;
    setHolding(false);
    setSecondsRemaining(5);
  }

  useEffect(
    () => () => {
      if (holdTimeout.current !== null)
        window.clearTimeout(holdTimeout.current);
      if (countdownInterval.current !== null)
        window.clearInterval(countdownInterval.current);
    },
    [],
  );

  async function removeCompany() {
    clearHold();
    setBusy(true);
    setError("");
    try {
      await api(`/companies/${company.id}`, { method: "DELETE" });
      onDeleted();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function startHold() {
    if (confirmation !== "supprimer" || busy || holdTimeout.current !== null)
      return;
    holdStartedAt.current = Date.now();
    setHolding(true);
    holdTimeout.current = window.setTimeout(() => {
      holdTimeout.current = null;
      void removeCompany();
    }, 5000);
    countdownInterval.current = window.setInterval(() => {
      setSecondsRemaining(
        Math.max(
          1,
          Math.ceil((5000 - (Date.now() - holdStartedAt.current)) / 1000),
        ),
      );
    }, 1000);
  }

  return (
    <Modal title="Supprimer l’entreprise" onClose={onClose}>
      <div className="form">
        <div className="company-delete-warning">
          <strong>Suppression définitive de « {company.name} »</strong>
          <p>
            Tous ses comptes, relevés, transactions, justificatifs et liens de
            transfert seront supprimés. Cette action est irréversible.
          </p>
        </div>
        <label>
          Pour confirmer, écrivez exactement « supprimer ».
          <input
            autoFocus
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <div className="company-delete-hold" aria-live="polite">
          {holding
            ? `Maintenez le bouton enfoncé encore ${secondsRemaining} s…`
            : "Maintenez ensuite le bouton « Supprimer » enfoncé pendant 5 secondes."}
        </div>
        <ErrorBox message={error} />
        <div className="form-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            Annuler
          </button>
          <button
            type="button"
            className="button danger company-delete-button"
            disabled={confirmation !== "supprimer" || busy}
            onPointerDown={startHold}
            onPointerUp={clearHold}
            onPointerLeave={clearHold}
            onPointerCancel={clearHold}
            onKeyDown={(event) => {
              if (event.key === " " || event.key === "Enter") startHold();
            }}
            onKeyUp={(event) => {
              if (event.key === " " || event.key === "Enter") clearHold();
            }}
            onBlur={clearHold}
          >
            {busy ? "Suppression…" : "Supprimer"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
