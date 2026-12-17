import { type ExpenseCategory, type ImportTransaction } from "../api";
export function resolvedCategory(
  row: ImportTransaction,
  overrides: Record<string, string>,
  defaultCategoryId: string,
) {
  return Object.prototype.hasOwnProperty.call(overrides, String(row.line))
    ? overrides[String(row.line)]
    : row.suggested_category_id || defaultCategoryId;
}
export function CategorySelect({
  categories,
  value,
  onChange,
  label,
  disabled = false,
}: {
  categories: ExpenseCategory[];
  value: string;
  onChange: (value: string) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Sans catégorie</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}
export function confirmUncategorized(count: number) {
  return (
    count === 0 ||
    window.confirm(
      `${count} dépense(s) sont sans catégorie. Voulez-vous continuer l’import avec « Sans catégorie » ?`,
    )
  );
}
