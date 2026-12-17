import { test, expect } from "@playwright/test";
test("menu unique et import carte simple limité aux comptes de crédit", async ({
  page,
}) => {
  const company = {
    id: "demo-company",
    name: "Entreprise fictive",
    currency: "CAD",
    notes: "",
    archived: false,
  };
  const card = {
    id: "demo-card",
    company_id: company.id,
    name: "Visa affaires",
    kind: "credit_card",
    identifiers: "1234",
    archived: false,
  };
  const checking = {
    ...card,
    id: "demo-checking",
    name: "Chèques affaires",
    kind: "checking",
    identifiers: "1234567-EOP",
  };
  const transaction = {
    date: "2026-01-05",
    description: "ACHAT CARTE",
    amount_cents: 4599,
    bank_amount_cents: 4599,
    card_label: "VISA 1234",
    kind: "expense",
    line: 2,
    possible_duplicate: false,
    repeated_in_file: false,
  };
  let cardImports = 0;
  await page.route("**/api/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    let data: unknown = [];
    if (url.pathname === "/api/companies") data = [company];
    if (url.pathname === `/api/companies/${company.id}`) data = company;
    if (url.pathname === `/api/companies/${company.id}/accounts`)
      data = [card, checking];
    if (url.pathname === `/api/accounts/${card.id}`) data = card;
    if (url.pathname === `/api/accounts/${checking.id}`) data = checking;
    if (url.pathname === `/api/accounts/${card.id}/imports/preview`) {
      expect(url.searchParams.get("kind")).toBe("credit_card");
      data = {
        filename: "carte.csv",
        already_imported: false,
        cards: ["VISA 1234"],
        source_accounts: [],
        transactions: [transaction],
      };
    }
    if (
      url.pathname === `/api/accounts/${card.id}/imports` &&
      request.method() === "POST"
    ) {
      expect(url.searchParams.get("kind")).toBe("credit_card");
      cardImports++;
      data = { id: "card-import", transaction_count: 1 };
    }
    if (
      url.pathname === `/api/companies/${company.id}/imports` &&
      request.method() === "POST"
    )
      throw Error(
        "La carte doit utiliser un import simple vers un seul compte.",
      );
    await route.fulfill({ json: data });
  });
  await page.goto(`/accounts/${card.id}`);
  await expect(
    page.getByRole("link", {
      name: "Import simple / CSV générique",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("link", { name: "Importer un relevé", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Type d’import", exact: true }),
  ).toHaveValue("credit_card");
  const destination = page.getByRole("combobox", {
    name: "Compte de carte de crédit",
    exact: true,
  });
  await expect(destination).toHaveValue(card.id);
  await expect(
    destination.getByRole("option", { name: /Chèques affaires/ }),
  ).toHaveCount(0);
  await page
    .getByLabel("Relevé de carte de crédit CSV", { exact: true })
    .setInputFiles({
      name: "carte.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("fixture"),
    });
  await page
    .getByRole("button", { name: "Afficher l’aperçu", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Aperçu de la carte de crédit",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: /Compte de destination pour/ }),
  ).toHaveCount(0);
  await page
    .getByLabel(
      "J’ai vérifié les comptes de destination et les transactions sélectionnées.",
      { exact: true },
    )
    .check();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Importer 1 transactions", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Import terminé", exact: true }),
  ).toBeVisible();
  expect(cardImports).toBe(1);
});
