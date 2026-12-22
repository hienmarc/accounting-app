import { amountLabel, parseAmount, ruleLabel } from "../rule-conditions";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Plus,
  Pencil,
  Trash2,
  Tags,
  FlaskConical,
} from "lucide-react";
import {
  api,
  json,
  useApi,
  type ExpenseCategory,
  type CategoryRule,
} from "../api";
import { ErrorBox, HelpTip, Loading, Modal } from "../components/ui";
export const Route = createFileRoute("/categories")({
  component: CategoriesPage,
});
function RuleForm({
  initial,
  categories,
  onSaved,
  onClose,
}: {
  initial?: CategoryRule;
  categories: ExpenseCategory[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setError("");
    setBusy(true);
    try {
      const amount = parseAmount(String(form.get("amount")));
      if (amount === null && !String(form.get("pattern")).trim())
        throw new Error("Indiquez un motif ou un montant.");
      await api(
        initial ? `/category-rules/${initial.id}` : "/category-rules",
        json(initial ? "PUT" : "POST", {
          category_id: form.get("category_id"),
          operator: form.get("operator"),
          pattern: form.get("pattern"),
          amount_operator: amount === null ? null : form.get("amount_operator"),
          amount_cents: amount,
          priority: Number(form.get("priority")),
          enabled: form.get("enabled") === "on",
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
        Catégorie de la règle
        <select
          aria-label="Catégorie de la règle"
          name="category_id"
          required
          defaultValue={initial?.category_id || ""}
        >
          <option value="" disabled>
            Choisir une catégorie
          </option>
          {categories.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Description bancaire
        <select
          aria-label="Opérateur"
          name="operator"
          defaultValue={initial?.operator || "contains"}
        >
          <option value="contains">contains — contient</option>
          <option value="startsWith">startsWith — commence par</option>
          <option value="endsWith">endsWith — se termine par</option>
          <option value="like">Like — motif avec % et _</option>
        </select>
      </label>
      <label>
        Motif
        <input
          name="pattern"
          maxLength={240}
          defaultValue={initial?.pattern}
          placeholder="Ex. FIZZ ou %FIZZ% pour Like"
        />
      </label>
      <p className="helper">
        Comparaison sans distinction de majuscules/minuscules sur la description
        bancaire. Like : % remplace plusieurs caractères, _ un seul. \% et \_
        recherchent ces caractères littéralement.
      </p>
      <div className="rule-amount">
        <label>
          Comparaison du montant
          <select
            name="amount_operator"
            defaultValue={initial?.amount_operator ?? "eq"}
          >
            <option value="eq">= Égal à</option>
            <option value="lt">&lt; Inférieur à</option>
            <option value="gt">&gt; Supérieur à</option>
            <option value="lte">≤ Inférieur ou égal à</option>
            <option value="gte">≥ Supérieur ou égal à</option>
          </select>
        </label>
        <label>
          Montant
          <input
            name="amount"
            inputMode="decimal"
            placeholder="Ex. 45,99"
            defaultValue={
              initial?.amount_cents == null
                ? ""
                : (initial.amount_cents / 100).toFixed(2).replace(".", ",")
            }
          />
        </label>
      </div>
      <p className="helper">
        Renseignez le motif, le montant ou les deux. Si les deux sont
        renseignés, les deux conditions doivent être remplies.
      </p>
      <label>
        Priorité
        <input
          name="priority"
          type="number"
          required
          min={0}
          max={10000}
          defaultValue={initial?.priority ?? 100}
        />
      </label>
      <p className="helper">
        Le plus petit nombre passe en premier. À priorité égale, la règle créée
        en premier est utilisée.
      </p>
      <label className="check">
        <input
          name="enabled"
          type="checkbox"
          defaultChecked={initial?.enabled ?? true}
        />
        Règle active
      </label>
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={onClose}>
          Annuler
        </button>
        <button className="button" disabled={busy}>
          {busy ? "Enregistrement…" : "Enregistrer la règle"}
        </button>
      </div>
    </form>
  );
}
function CategoriesPage() {
  const categories = useApi<ExpenseCategory[]>("/categories"),
    rules = useApi<CategoryRule[]>("/category-rules");
  const [editing, setEditing] = useState<ExpenseCategory | "new" | null>(null),
    [rule, setRule] = useState<CategoryRule | "new" | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [description, setDescription] = useState(""),
    [amount, setAmount] = useState(""),
    [testResult, setTestResult] = useState<string | null>(null);
  async function saveCategory(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await api(
        editing && editing !== "new"
          ? `/categories/${editing.id}`
          : "/categories",
        json(editing && editing !== "new" ? "PUT" : "POST", {
          name: form.get("name"),
        }),
      );
      setEditing(null);
      categories.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(path: string, label: string) {
    if (!window.confirm(`Supprimer ${label} ?`)) return;
    setError("");
    setBusy(true);
    try {
      await api(path, { method: "DELETE" });
      categories.reload();
      setTestResult(null);
      rules.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function test(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ match: CategoryRule | null }>(
        "/category-rules/test",
        json("POST", { description, amount_cents: parseAmount(amount) }),
      );
      setTestResult(
        result.match
          ? `${result.match.category_name} — ${ruleLabel(result.match)} (priorité ${result.match.priority})`
          : "Aucune règle correspondante : Sans catégorie, ou la catégorie par défaut choisie à l’import.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="breadcrumb">Espace de travail / Catégories</div>
      <Link to="/" className="back-link page-back">
        <ArrowLeft size={16} />
        Retour aux entreprises
      </Link>
      <div className="page-heading">
        <div>
          <div className="eyebrow">PARAMÈTRES COMMUNS</div>
          <h1>
            Catégories et règles
            <HelpTip text="Les catégories et règles sont communes à toutes les entreprises. Une règle propose une catégorie lors des prochains imports; vous pouvez toujours corriger la proposition." />
          </h1>
          <p>Une liste commune à tous les comptes de toutes les entreprises.</p>
        </div>
        <button
          className="button"
          onClick={() => {
            setError("");
            setEditing("new");
          }}
        >
          <Plus size={16} />
          Nouvelle catégorie
        </button>
      </div>
      <ErrorBox
        message={editing ? "" : error || categories.error || rules.error}
      />
      <section className="panel">
        <div className="category-default">
          <Tags size={19} />
          <div>
            <strong>Sans catégorie</strong>
            <p>
              Valeur par défaut lorsqu’aucune catégorie n’est choisie ni
              proposée par une règle.
            </p>
          </div>
        </div>
        {!categories.data ? (
          <Loading />
        ) : categories.data.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Catégorie</th>
                  <th>Transactions</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {categories.data.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{c.transaction_count}</td>
                    <td>
                      <div className="actions">
                        <button
                          className="icon-button"
                          aria-label={`Modifier la catégorie ${c.name}`}
                          onClick={() => {
                            setError("");
                            setEditing(c);
                          }}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          className="icon-button red"
                          disabled={
                            busy ||
                            c.transaction_count > 0 ||
                            rules.data?.some((r) => r.category_id === c.id)
                          }
                          title="Seules les catégories sans transaction ni règle peuvent être supprimées."
                          aria-label={`Supprimer la catégorie ${c.name}`}
                          onClick={() =>
                            remove(
                              `/categories/${c.id}`,
                              `la catégorie « ${c.name} »`,
                            )
                          }
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="note">
            Créez votre première catégorie pour classer vos dépenses.
          </p>
        )}
      </section>
      <div className="section-heading">
        <div>
          <h2>Règles d’affectation automatique</h2>
          <p>
            Première règle active correspondante, par priorité croissante. Les
            choix restent modifiables lors de l’import.
          </p>
        </div>
        <button
          className="button"
          disabled={!categories.data?.length}
          onClick={() => setRule("new")}
        >
          <Plus size={16} />
          Nouvelle règle
        </button>
      </div>
      <section className="panel">
        {!rules.data ? (
          <Loading />
        ) : rules.data.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Priorité</th>
                  <th>Opérateur</th>
                  <th>Motif</th>
                  <th>Montant</th>
                  <th>Catégorie</th>
                  <th>État</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rules.data.map((r) => (
                  <tr key={r.id}>
                    <td>{r.priority}</td>
                    <td>
                      <code>{r.pattern ? r.operator : "—"}</code>
                    </td>
                    <td>{r.pattern || "—"}</td>
                    <td>{amountLabel(r) || "—"}</td>
                    <td>{r.category_name}</td>
                    <td>{r.enabled ? "Active" : "Désactivée"}</td>
                    <td>
                      <div className="actions">
                        <button
                          className="icon-button"
                          aria-label={`Modifier la règle ${ruleLabel(r)}`}
                          onClick={() => setRule(r)}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          className="icon-button red"
                          disabled={busy}
                          aria-label={`Supprimer la règle ${ruleLabel(r)}`}
                          onClick={() =>
                            remove(
                              `/category-rules/${r.id}`,
                              `la règle « ${ruleLabel(r)} »`,
                            )
                          }
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="note">
            Aucune règle définie. Exemple : contains « FIZZ » →
            Télécommunications.
          </p>
        )}
      </section>
      <section className="panel rule-tester">
        <h2>
          <FlaskConical size={18} />
          Tester vos règles
        </h2>
        <form onSubmit={test} className="rule-test-form">
          <label>
            Description bancaire
            <input
              maxLength={2000}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setTestResult(null);
              }}
              placeholder="Ex. FIZZ (TX. INCL.) MONTREAL QC"
            />
          </label>
          <label>
            Montant à tester
            <input
              inputMode="decimal"
              placeholder="Ex. 45,99"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setTestResult(null);
              }}
            />
          </label>
          <button
            className="button secondary"
            disabled={busy || (!amount.trim() && !description.trim())}
          >
            Tester
          </button>
        </form>
        {testResult && (
          <p className="note" role="status">
            {testResult}
          </p>
        )}
      </section>
      <p className="note">
        Renommer une catégorie met à jour son nom sur les transactions
        existantes. Modifier une règle s’applique aux prochains imports ; les
        transactions déjà enregistrées restent inchangées.
      </p>
      {editing && (
        <Modal
          title={
            editing === "new" ? "Nouvelle catégorie" : "Modifier la catégorie"
          }
          onClose={() => setEditing(null)}
        >
          <form className="form" onSubmit={saveCategory}>
            <ErrorBox message={error} />
            <label>
              Nom de la catégorie
              <input
                autoFocus
                name="name"
                required
                maxLength={120}
                defaultValue={editing === "new" ? "" : editing.name}
                placeholder="Ex. Télécommunications"
              />
            </label>
            <button className="button" disabled={busy}>
              Enregistrer la catégorie
            </button>
          </form>
        </Modal>
      )}
      {rule && (
        <Modal
          title={rule === "new" ? "Nouvelle règle" : "Modifier la règle"}
          onClose={() => setRule(null)}
        >
          <RuleForm
            initial={rule === "new" ? undefined : rule}
            categories={categories.data || []}
            onClose={() => setRule(null)}
            onSaved={() => {
              setRule(null);
              setTestResult(null);
              rules.reload();
            }}
          />
        </Modal>
      )}
    </>
  );
}
