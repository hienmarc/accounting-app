import { useCallback, useEffect, useState } from "react";
import type { CompanyIconName } from "./components/company-icons";
export type Company = {
  id: string;
  name: string;
  currency: string;
  notes: string;
  icon: CompanyIconName;
};
export type Account = {
  id: string;
  company_id: string;
  name: string;
  kind: "checking" | "credit_card";
  identifiers: string;
  transaction_count?: number;
};
export type Transaction = {
  id: string;
  account_id: string;
  import_id: string;
  date: string;
  description: string;
  amount_cents: number;
  bank_amount_cents: number;
  card_label: string;
  kind: "income" | "expense" | "transfer";
  category: string;
  notes: string;
  document_count: number;
};
export type Document = {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  created_at: string;
};
export type TransactionDetail = Transaction & {
  documents: Document[];
  raw_data: string;
};
export type DashboardCharts = {
  granularity: "day" | "month";
  timeline: { date: string; income_cents: number; expense_cents: number }[];
  categories: { category: string; amount_cents: number }[];
};
export type Dashboard = {
  charts: DashboardCharts;
  income_cents: number;
  expense_cents: number;
  net_cents: number;
  transaction_count: number;
  missing_documents: number;
  transactions: Transaction[];
  expenses: Transaction[];
  accounts: Account[];
};
export type ExcelTemplate = {
  id: string;
  name: string;
  created_at: string;
  size: number;
};
export type ExcelDataSheet = {
  sheet_name: string;
  table_name: string;
  columns: string[];
};
export type ExcelTemplateLibrary = {
  templates: ExcelTemplate[];
  data_sheets: ExcelDataSheet[];
};
export type Batch = {
  id: string;
  filename: string;
  created_at: string;
  transaction_count: number;
};
export type Preview = {
  filename: string;
  already_imported: boolean;
  cards: string[];
  unmatched_cards: string[];
  source_accounts: string[];
  transactions: ImportTransaction[];
};
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, init);
  if (!response.ok) {
    const body = await response
      .json()
      .catch(() => ({ detail: "Le serveur est indisponible." }));
    throw new Error(
      typeof body.detail === "string"
        ? body.detail
        : "Veuillez vérifier les champs du formulaire.",
    );
  }
  if (init?.method && init.method !== "GET" && path.startsWith("/companies"))
    window.dispatchEvent(new Event("companies-changed"));
  if (init?.method && init.method !== "GET") {
    if (path.startsWith("/categories") || path.startsWith("/category-rules"))
      window.dispatchEvent(new Event("categories-changed"));
    if (
      path.startsWith("/accounts") ||
      /\/companies\/[^/]+\/accounts/.test(path)
    )
      window.dispatchEvent(new Event("accounts-changed"));
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
export function json(method: string, data: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  };
}
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<{ path: string; value: T }>(),
    [error, setError] = useState(""),
    [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setError("");
    api<T>(path, { signal: controller.signal })
      .then((value) => setState({ path, value }))
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    if (path !== "/companies") return;
    window.addEventListener("companies-changed", reload);
    return () => window.removeEventListener("companies-changed", reload);
  }, [path, reload]);
  useEffect(() => {
    const event =
      path === "/categories" || path === "/category-rules"
        ? "categories-changed"
        : path?.endsWith("/accounts")
          ? "accounts-changed"
          : null;
    if (!event) return;
    window.addEventListener(event, reload);
    return () => window.removeEventListener(event, reload);
  }, [path, reload]);
  return {
    data: state?.path === path ? state.value : undefined,
    error,
    reload,
  };
}
export const currentMonth = () =>
  new Date().toLocaleDateString("sv-SE").slice(0, 7);
export const money = (cents: number, currency = "CAD") =>
  new Intl.NumberFormat("fr-CA", { style: "currency", currency }).format(
    cents / 100,
  );
export const dateLabel = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString("fr-CA", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const kindLabel = (kind: string) =>
  ({ income: "Revenu", expense: "Dépense", transfer: "Transfert / paiement" })[
    kind
  ] || kind;

export type ExpenseCategory = {
  id: string;
  name: string;
  transaction_count: number;
};
export type CategoryRule = {
  id: string;
  category_id: string;
  category_name: string;
  operator: "contains" | "startsWith" | "endsWith" | "like";
  pattern: string;
  amount_operator: "eq" | "lt" | "gt" | "lte" | "gte" | null;
  amount_cents: number | null;
  priority: number;
  enabled: boolean;
};
export type ImportTransaction = Pick<
  Transaction,
  | "date"
  | "description"
  | "amount_cents"
  | "bank_amount_cents"
  | "card_label"
  | "kind"
> & {
  line: number;
  source_category?: string;
  notes?: string;
  possible_duplicate: boolean;
  repeated_in_file: boolean;
  suggested_category_id?: string;
  category_rule?: Pick<
    CategoryRule,
    "id" | "operator" | "pattern" | "amount_operator" | "amount_cents"
  > | null;
};
export type BulkImportGroup = {
  source_identifier: string;
  account: Account | null;
  status: "ready" | "unmatched" | "ambiguous" | "already_imported";
  transactions: ImportTransaction[];
};
export type BulkImportPreview = {
  filename: string;
  groups: BulkImportGroup[];
  unmatched_cards?: string[];
};
export type BulkImportResult = {
  imports: { id: string; account_id: string; transaction_count: number }[];
  account_count: number;
  transaction_count: number;
};
