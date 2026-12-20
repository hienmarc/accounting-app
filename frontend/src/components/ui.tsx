import {
  useState,
  useEffect,
  useRef,
  useId,
  type ReactNode,
  type FormEvent,
} from "react";
import {
  X,
  Building2,
  CreditCard,
  Landmark,
  ArrowRight,
  Paperclip,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import {
  api,
  json,
  type Company,
  type Account,
  type Transaction,
  kindLabel,
  money,
  dateLabel,
} from "../api";
import {
  companyIconLabels,
  companyIcons,
  defaultCompanyIcon,
  type CompanyIconName,
} from "./company-icons";

export function ErrorBox({ message }: { message: string }) {
  return message ? (
    <div role="alert" className="error">
      {message}
    </div>
  ) : null;
}
export function HelpTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="help-tip">
      <button
        type="button"
        className="help-tip-button"
        aria-label="Afficher l’aide"
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        title={text}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
      >
        ?
      </button>
      <span id={id} role="tooltip" hidden={!open} className="help-tip-content">
        {text}
      </span>
    </span>
  );
}
export function Loading() {
  return (
    <div className="loading">
      <span className="spinner" /> Chargement…
    </div>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Building2 size={26} />
      </div>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    if (!dialog.current?.contains(document.activeElement))
      dialog.current?.querySelector<HTMLElement>("input,button")?.focus();
    function keydown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const elements = Array.from(
        dialog.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]",
        ) || [],
      );
      const first = elements[0],
        last = elements[elements.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      }
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="modal"
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Fermer"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function CompanyForm({
  initial,
  onSaved,
  onClose,
}: {
  initial?: Company;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [selectedIcon, setSelectedIcon] = useState(
      initial?.icon || defaultCompanyIcon,
    );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await api(
        initial ? `/companies/${initial.id}` : "/companies",
        json(initial ? "PUT" : "POST", {
          name: f.get("name"),
          currency: f.get("currency"),
          notes: f.get("notes"),
          icon: selectedIcon,
        }),
      );
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="form">
      <ErrorBox message={error} />
      <label>
        <span className="label-with-help">
          Nom de l’entreprise
          <HelpTip text="Les données, comptes, relevés et justificatifs sont regroupés par entreprise." />
        </span>
        <input
          autoFocus
          aria-label="Nom de l’entreprise"
          name="name"
          required
          maxLength={160}
          defaultValue={initial?.name}
          placeholder="Ex. Atelier du Nord inc."
        />
      </label>
      <label>
        Icône de l’entreprise
        <div
          className="company-icon-picker"
          role="group"
          aria-label="Icône de l’entreprise"
        >
          {(Object.keys(companyIcons) as CompanyIconName[]).map((icon) => {
            const Icon = companyIcons[icon];
            return (
              <button
                key={icon}
                type="button"
                className={`company-icon-option ${selectedIcon === icon ? "selected" : ""}`}
                aria-label={companyIconLabels[icon]}
                aria-pressed={selectedIcon === icon}
                title={companyIconLabels[icon]}
                onClick={() => setSelectedIcon(icon)}
              >
                <Icon size={20} />
              </button>
            );
          })}
        </div>
      </label>
      <label>
        <span className="label-with-help">
          Devise
          <HelpTip text="La devise sert à afficher les montants. Elle ne peut plus être modifiée après le premier import." />
        </span>
        <select
          aria-label="Devise"
          name="currency"
          defaultValue={initial?.currency || "CAD"}
        >
          <option value="CAD">Dollar canadien · CAD</option>
          <option value="USD">Dollar américain · USD</option>
          <option value="EUR">Euro · EUR</option>
        </select>
      </label>
      <label>
        Notes
        <textarea
          name="notes"
          maxLength={5000}
          defaultValue={initial?.notes}
          rows={3}
          placeholder="Informations complémentaires"
        />
      </label>
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={onClose}>
          Annuler
        </button>
        <button disabled={busy} className="button">
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
    </form>
  );
}
export function AccountForm({
  companyId,
  initial,
  onSaved,
  onClose,
}: {
  companyId: string;
  initial?: Account;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [accountKind, setAccountKind] = useState(initial?.kind || "checking");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await api(
        initial
          ? `/accounts/${initial.id}`
          : `/companies/${companyId}/accounts`,
        json(initial ? "PUT" : "POST", {
          name: f.get("name"),
          kind: f.get("kind"),
          identifiers: f.get("identifiers"),
        }),
      );
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="form" onSubmit={submit}>
      <ErrorBox message={error} />
      <label>
        Nom du compte
        <input
          name="name"
          autoFocus
          required
          maxLength={160}
          defaultValue={initial?.name}
          placeholder="Ex. Visa affaires"
        />
      </label>
      <label>
        <span className="label-with-help">
          Type de compte
          <HelpTip text="Choisissez compte bancaire pour les relevés bancaires ou carte de crédit pour les relevés de carte. Le type est verrouillé après le premier import." />
        </span>
        <select
          aria-label="Type de compte"
          name="kind"
          value={accountKind}
          onChange={(e) => setAccountKind(e.target.value as Account["kind"])}
        >
          <option value="checking">Compte bancaire</option>
          <option value="credit_card">Carte de crédit</option>
        </select>
      </label>
      <label>
        <span className="label-with-help">
          {accountKind === "credit_card"
            ? "Identifiants des cartes"
            : "Identifiant du compte"}
          <HelpTip text="Compte bancaire : numéro de compte et sous-compte séparés par un tiret, en conservant les zéros initiaux. Carte : les quatre derniers chiffres; plusieurs cartes peuvent être séparées par une virgule." />
        </span>
        <input
          aria-label={
            accountKind === "credit_card"
              ? "Identifiants des cartes"
              : "Identifiant du compte"
          }
          name="identifiers"
          required
          maxLength={1000}
          defaultValue={initial?.identifiers}
          placeholder={
            accountKind === "credit_card" ? "Ex. 8000, 8035" : "Ex. 345243-EOP"
          }
        />
      </label>
      <p className="helper">
        {accountKind === "credit_card"
          ? "Les 4 derniers chiffres uniquement. Plusieurs cartes du même compte : séparez-les par une virgule."
          : "Numéro de compte et sous-compte séparés par un tiret. Conservez les zéros initiaux du relevé."}
      </p>
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={onClose}>
          Annuler
        </button>
        <button className="button" disabled={busy}>
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
    </form>
  );
}
export function AccountCard({ account }: { account: Account }) {
  const Icon = account.kind === "credit_card" ? CreditCard : Landmark;
  return (
    <Link
      to="/accounts/$accountId"
      params={{ accountId: account.id }}
      className="account-card"
    >
      <div className={`account-symbol ${account.kind}`}>
        <Icon size={23} />
      </div>
      <div className="grow">
        <span className="eyebrow">
          {account.kind === "credit_card"
            ? "CARTE DE CRÉDIT"
            : "COMPTE BANCAIRE"}
        </span>
        <h3>{account.name}</h3>
        <p>{account.identifiers || "Aucun identifiant ajouté"}</p>
      </div>
      <ArrowRight size={19} />
    </Link>
  );
}
export function TransactionTable({
  rows,
  currency = "CAD",
}: {
  rows: Transaction[];
  currency?: string;
}) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Description</th>
            <th>Catégorie</th>
            <th>Nature</th>
            <th>Justificatifs</th>
            <th className="number">Montant</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td className="nowrap">{dateLabel(t.date)}</td>
              <td>
                <Link
                  className="transaction-link"
                  to="/transactions/$transactionId"
                  params={{ transactionId: t.id }}
                >
                  {t.description}
                </Link>
                {t.card_label && (
                  <small className="block muted">{t.card_label}</small>
                )}
              </td>
              <td>
                {t.category || <span className="muted">À catégoriser</span>}
              </td>
              <td>
                <span className={`badge ${t.kind}`}>{kindLabel(t.kind)}</span>
              </td>
              <td>
                {t.document_count ? (
                  <span className="inline">
                    <Paperclip size={14} />
                    {t.document_count}
                  </span>
                ) : (
                  <span className={t.kind === "expense" ? "missing" : "muted"}>
                    {t.kind === "expense" ? "Manquant" : "—"}
                  </span>
                )}
              </td>
              <td className={`number amount ${t.kind}`}>
                {t.kind === "expense" ? "−" : t.kind === "income" ? "+" : ""}
                {money(t.amount_cents, currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
