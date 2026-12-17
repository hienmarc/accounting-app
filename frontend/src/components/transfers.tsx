import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, Link2, Unlink } from "lucide-react";
import {
  api,
  json,
  useApi,
  money,
  dateLabel,
  type Account,
  type Transaction,
} from "../api";
import { ErrorBox, Loading } from "./ui";
type Entry = { transaction: Transaction; account: Account };
type TransferState = {
  direction: "incoming" | "outgoing" | null;
  linked: (Entry & { id: string }) | null;
  candidates: Entry[];
};
export function TransferPanel({
  transactionId,
  currency,
  locked,
  onChanged,
}: {
  transactionId: string;
  currency: string;
  locked: boolean;
  onChanged: () => void;
}) {
  const state = useApi<TransferState>(
    `/transactions/${transactionId}/transfer`,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function pair(counterpartId: string) {
    setBusy(true);
    setError("");
    try {
      await api(
        `/transactions/${transactionId}/transfer`,
        json("POST", { counterpart_id: counterpartId }),
      );
      state.reload();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function unpair() {
    setBusy(true);
    setError("");
    try {
      await api(`/transactions/${transactionId}/transfer`, {
        method: "DELETE",
      });
      state.reload();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const data = state.data;
  function entry(item: Entry) {
    return (
      <div className="grow">
        <strong>{item.account.name}</strong>
        <Link
          to="/transactions/$transactionId"
          params={{ transactionId: item.transaction.id }}
        >
          {item.transaction.description}
        </Link>
        <small>
          {dateLabel(item.transaction.date)} ·{" "}
          {money(item.transaction.amount_cents, currency)}
        </small>
      </div>
    );
  }
  return (
    <section className="panel transfer-panel">
      <div className="section-heading">
        <h2>
          <ArrowLeftRight size={18} />
          Association du transfert
        </h2>
        <span className="badge transfer">
          {data?.direction === "incoming"
            ? "Entrant"
            : data?.direction === "outgoing"
              ? "Sortant"
              : "Transfert"}
        </span>
      </div>
      <ErrorBox message={error || state.error} />
      {!data && !state.error ? (
        <Loading />
      ) : (
        data && (
          <>
            {data.linked ? (
              <>
                <p className="success">
                  Les deux transactions de ce transfert sont associées.
                </p>
                <div className="transfer-entry">
                  {entry(data.linked)}
                  <button
                    className="button secondary compact"
                    disabled={busy || locked || data.linked.account.archived}
                    onClick={unpair}
                  >
                    <Unlink size={14} />
                    Dissocier
                  </button>
                </div>
                <p className="helper">
                  Chaque transaction reste dans son compte. La liaison n’affecte
                  ni les montants ni les justificatifs.
                </p>
              </>
            ) : (
              <>
                <p className="muted">
                  Choisissez la contrepartie dans un autre compte de cette
                  entreprise.
                </p>
                <p className="helper">
                  Même montant, sens opposé et nature « transfert ». Les dates
                  peuvent différer ; vérifiez la bonne opération avant de
                  l’associer.
                </p>
                {data.candidates.length ? (
                  <div>
                    {data.candidates.map((candidate) => (
                      <div
                        className="transfer-entry"
                        key={candidate.transaction.id}
                      >
                        {entry(candidate)}
                        <button
                          className="button secondary compact"
                          disabled={busy || locked}
                          aria-label={`Associer ${candidate.account.name} : ${candidate.transaction.description}`}
                          onClick={() => pair(candidate.transaction.id)}
                        >
                          <Link2 size={14} />
                          Associer
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="note">
                    Aucune contrepartie disponible. Importez l’autre relevé et
                    vérifiez que les deux transactions sont classées comme
                    transferts, avec le même montant et des sens opposés.
                  </div>
                )}
              </>
            )}
          </>
        )
      )}
    </section>
  );
}
