import { test, expect } from "@playwright/test";
test("périodes du dashboard et ajout direct de justificatifs", async ({
  page,
}) => {
  const company = {
    id: "dashboard-company",
    name: "Entreprise fictive",
    currency: "CAD",
    notes: "",
    archived: false,
  };
  const account = {
    id: "dashboard-account",
    company_id: company.id,
    name: "Chèques",
    kind: "checking",
    identifiers: "",
    archived: false,
  };
  const documents: Record<string, unknown[]> = {};
  const expenses = ["2025-12-31", "2026-01-01", "2026-01-31", "2026-02-01"].map(
    (date, index) => ({
      id: `expense-${index}`,
      account_id: account.id,
      import_id: "demo-import",
      date,
      description: `Achat ${index}`,
      amount_cents: 1000,
      bank_amount_cents: -1000,
      card_label: "",
      kind: "expense",
      category: "",
      notes: "",
      document_count: 0,
      raw_data: "[]",
    }),
  );
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    if (url.pathname === "/api/companies") data = [company];
    if (url.pathname === `/api/companies/${company.id}`) data = company;
    if (url.pathname === `/api/accounts/${account.id}`) data = account;
    const expense = expenses.find((t) =>
      url.pathname.startsWith(`/api/transactions/${t.id}`),
    );
    if (expense) {
      if (url.pathname.endsWith("/documents")) {
        const doc = {
          id: "receipt-1",
          filename: "recu.pdf",
          content_type: "application/pdf",
          size: 100,
          created_at: "2026-01-31T12:00:00Z",
        };
        documents[expense.id] = [doc];
        data = doc;
      } else
        data = {
          ...expense,
          documents: documents[expense.id] || [],
          document_count: documents[expense.id]?.length || 0,
        };
    }
    if (url.pathname.endsWith("/dashboard")) {
      const rows = expenses
        .filter((t) =>
          url.searchParams.has("month")
            ? t.date.startsWith(url.searchParams.get("month")!)
            : !url.searchParams.has("start_date") ||
              (t.date >= url.searchParams.get("start_date")! &&
                t.date <= url.searchParams.get("end_date")!),
        )
        .map((t) => ({ ...t, document_count: documents[t.id]?.length || 0 }));
      data = {
        income_cents: 0,
        expense_cents: rows.length * 1000,
        net_cents: -rows.length * 1000,
        transaction_count: rows.length,
        missing_documents: rows.filter((t) => !t.document_count).length,
        accounts: [account],
        expenses: rows,
      };
    }
    await route.fulfill({ json: data });
  });
  await page.goto(`/companies/${company.id}`);
  await expect(page.locator(".app")).toHaveAttribute("aria-busy", "false");
  await page
    .getByRole("combobox", { name: "Période du tableau de bord", exact: true })
    .selectOption("all");
  await expect(
    page.getByRole("link", { name: "Achat 0", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Achat 3", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Période du tableau de bord", exact: true })
    .selectOption("range");
  await page.getByLabel("Date de début", { exact: true }).fill("2025-12-31");
  await page.getByLabel("Date de fin", { exact: true }).fill("2026-01-31");
  await page.getByRole("button", { name: "Appliquer", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Achat 0", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Achat 2", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Achat 3", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Sans justificatif uniquement").check();
  await page
    .getByRole("button", { name: "Justificatifs de Achat 2", exact: true })
    .click();
  await page
    .getByLabel("Ajouter des justificatifs", { exact: true })
    .setInputFiles({
      name: "recu.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF"),
    });
  await expect(
    page.getByRole("link", { name: "recu.pdf", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Achat 2", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Sans justificatif uniquement").uncheck();
  await page.getByRole("link", { name: "Achat 2", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "recu.pdf", exact: true }),
  ).toBeVisible();
});
