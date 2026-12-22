import { createContext } from "react";
import {
  api,
  type Account,
  type BulkImportPreview,
  type Preview,
} from "../api";

export type PreparedImport = {
  account: Account;
  file: File;
  preview: BulkImportPreview;
};

// Hand off the file in memory only, never in the URL or browser history.
export const PendingImport = createContext<{
  draft: PreparedImport | null;
  setDraft: (draft: PreparedImport | null) => void;
} | null>(null);

export async function prepareImport(
  companyId: string,
  kind: Account["kind"],
  file: File,
  account?: Account,
): Promise<BulkImportPreview> {
  const form = new FormData();
  form.append("file", file);
  if (kind === "credit_card") {
    if (!account)
      throw new Error("Choisissez un compte de carte de crédit actif.");
    const simple = await api<Preview>(
      `/accounts/${account.id}/imports/preview?kind=credit_card`,
      { method: "POST", body: form },
    );
    return {
      filename: simple.filename,
      unmatched_cards: simple.unmatched_cards,
      groups: [
        {
          source_identifier: "credit-card",
          account,
          status: simple.already_imported ? "already_imported" : "ready",
          transactions: simple.transactions,
        },
      ],
    };
  }
  const inspect = () =>
    api<BulkImportPreview>(
      `/companies/${companyId}/imports/preview?kind=checking`,
      { method: "POST", body: form },
    );
  const preview = await inspect();
  const [group] = preview.groups;
  // Recalculate duplicates on the requested destination for a single source.
  if (
    account &&
    preview.groups.length === 1 &&
    group.account?.id !== account.id
  ) {
    form.append(
      "account_mappings",
      JSON.stringify({ [group.source_identifier]: account.id }),
    );
    return inspect();
  }
  return preview;
}
