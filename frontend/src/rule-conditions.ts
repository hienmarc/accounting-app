import type { CategoryRule } from "./api";

export const comparisons = {
  eq: "=",
  lt: "<",
  gt: ">",
  lte: "≤",
  gte: "≥",
};

type Conditions = Pick<
  CategoryRule,
  "operator" | "pattern" | "amount_operator" | "amount_cents"
>;

export function amountLabel(rule: Conditions) {
  if (!rule.amount_operator || rule.amount_cents == null) return "";
  return (
    comparisons[rule.amount_operator] +
    " " +
    (rule.amount_cents / 100).toFixed(2).replace(".", ",")
  );
}

export function ruleLabel(rule: Conditions) {
  return [
    rule.pattern && `${rule.operator} « ${rule.pattern} »`,
    amountLabel(rule),
  ]
    .filter(Boolean)
    .join(" et ");
}

export function parseAmount(value: string) {
  if (!value.trim()) return null;
  const parts = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!parts)
    throw new Error(
      "Saisissez un montant positif ou nul avec au plus deux décimales.",
    );
  const cents = Number(parts[1] + (parts[2] ?? "").padEnd(2, "0"));
  if (cents > 999_999_999_999) throw new Error("Le montant est trop élevé.");
  return cents;
}
