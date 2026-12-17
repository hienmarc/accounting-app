import { test, expect } from "@playwright/test";
import fixture from "./fixtures/checking-preview.json" with { type: "json" };
test("répartir les deux sous-comptes d’un fichier vers deux comptes choisis", async ({
  page,
}) => {
  const company = {
    id: "mapping-company",
    name: "Entreprise de test",
    currency: "CAD",
    notes: "",
    archived: false,
  };
  const accounts = [
    {
      id: "principal",
      company_id: company.id,
      name: "Compte principal",
      kind: "checking",
      identifiers: "111-EOP",
      archived: false,
    },
    {
      id: "reserve",
      company_id: company.id,
      name: "Compte réserve",
      kind: "checking",
      identifiers: "222-ET1",
      archived: false,
    },
  ];
  let imports = 0;
  await page.route("**/api/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    let data: unknown = [];
    if (url.pathname === "/api/companies") data = [company];
    if (url.pathname === `/api/companies/${company.id}`) data = company;
    if (url.pathname === `/api/companies/${company.id}/accounts`)
      data = accounts;
    const account = accounts.find(
      (a) => url.pathname === `/api/accounts/${a.id}`,
    );
    if (account) data = account;
    if (url.pathname.endsWith("/imports/preview")) {
      const encoded = request
        .postData()
        ?.match(/name="account_mappings"\r\n\r\n([^\r]+)/)?.[1];
      const mapping: Record<string, string> = encoded
        ? JSON.parse(encoded)
        : {};
      data = {
        filename: "multi.csv",
        groups: ["1234567-EOP", "1234567-ET1"].map((source) => {
          const destination =
            accounts.find((a) => a.id === mapping[source]) || null;
          return {
            source_identifier: source,
            account: destination,
            status: destination ? "ready" : "unmatched",
            transactions: fixture.transactions.filter(
              (t) => t.card_label.replace(" / ", "-") === source,
            ),
          };
        }),
      };
    } else if (
      url.pathname === `/api/companies/${company.id}/imports` &&
      request.method() === "POST"
    ) {
      const body = request.postData() || "";
      const mapping = body.match(
        /name="account_mappings"\r\n\r\n([^\r]+)/,
      )?.[1];
      expect(JSON.parse(mapping!)).toEqual({
        "1234567-EOP": "principal",
        "1234567-ET1": "reserve",
      });
      imports++;
      data = {
        account_count: 2,
        transaction_count: 8,
        imports: accounts.map((a, i) => ({
          id: `batch-${i}`,
          account_id: a.id,
          transaction_count: i ? 3 : 5,
        })),
      };
    }
    await route.fulfill({ json: data });
  });
  await page.goto("/accounts/principal");
  await page
    .getByRole("link", { name: "Importer un relevé", exact: true })
    .click();
  await expect(page).toHaveURL(/company-imports\/mapping-company/);
  await expect(page.locator(".app")).toHaveAttribute("aria-busy", "false");
  await page.getByLabel("Relevé multi-comptes CSV").setInputFiles({
    name: "multi.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("fixture"),
  });
  await page
    .getByRole("button", { name: "Afficher les affectations", exact: true })
    .click();
  await expect(
    page.getByLabel("Importer 1234567-EOP", { exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("combobox", {
      name: "Compte de destination pour 1234567-EOP",
      exact: true,
    })
    .selectOption("principal");
  await expect(
    page.getByLabel("Importer 1234567-EOP", { exact: true }),
  ).toBeChecked();
  await page
    .getByRole("combobox", {
      name: "Compte de destination pour 1234567-ET1",
      exact: true,
    })
    .selectOption("reserve");
  await expect(
    page.getByLabel("Importer 1234567-ET1", { exact: true }),
  ).toBeChecked();
  await page
    .getByLabel(
      "J’ai vérifié les comptes de destination et les transactions sélectionnées.",
      { exact: true },
    )
    .check();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Importer 8 transactions", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Import terminé", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("8 transactions enregistrées dans 2 compte(s).", {
      exact: true,
    }),
  ).toBeVisible();
  expect(imports).toBe(1);
});

test("associer les colonnes d’un CSV personnalisé avant l’import", async ({
  page,
}) => {
  const company = {
    id: "custom-company",
    name: "Entreprise personnalisée",
    currency: "CAD",
    notes: "",
    archived: false,
  };
  const account = {
    id: "custom-checking",
    company_id: company.id,
    name: "Compte courant",
    kind: "checking",
    identifiers: "",
    archived: false,
  };
  const category = { id: "telecom", name: "Télécom", transaction_count: 0 };
  let importCount = 0;
  await page.route("**/api/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    let data: unknown = [];
    if (url.pathname === "/api/companies") data = [company];
    if (url.pathname === `/api/companies/${company.id}`) data = company;
    if (url.pathname === `/api/companies/${company.id}/accounts`)
      data = [account];
    if (url.pathname === "/api/categories") data = [category];
    if (url.pathname.endsWith("/imports/preview")) {
      const body = request.postData() || "";
      data = body.includes('name="column_mapping"')
        ? {
            filename: "institution.csv",
            already_imported: false,
            cards: [],
            source_accounts: [],
            transactions: [
              {
                date: "2026-03-02",
                description: "Café du coin",
                amount_cents: 1250,
                bank_amount_cents: -1250,
                card_label: "",
                kind: "expense",
                line: 2,
                possible_duplicate: false,
                repeated_in_file: false,
                suggested_category_id: category.id,
              },
            ],
          }
        : {
            columns: ["Date opération", "Libellé", "Débit", "Catégorie"],
            sample_rows: [["2026-03-02", "Café du coin", "12.50", "Télécom"]],
          };
    } else if (
      url.pathname === `/api/accounts/${account.id}/imports` &&
      request.method() === "POST"
    ) {
      expect(url.searchParams.get("custom_csv")).toBe("true");
      expect(request.postData()).toContain('name="column_mapping"');
      importCount++;
      data = { id: "custom-import", transaction_count: 1 };
    }
    await route.fulfill({ json: data });
  });

  await page.goto(`/company-imports/${company.id}`);
  await page
    .getByLabel("Format du CSV", { exact: true })
    .selectOption("custom");
  await page
    .getByLabel("Compte de destination", { exact: true })
    .selectOption(account.id);
  await page.getByLabel("CSV à associer", { exact: true }).setInputFiles({
    name: "institution.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Date opération;Libellé;Débit;Catégorie\n2026-03-02;Café du coin;12.50;Télécom",
    ),
  });
  await page.getByRole("button", { name: "Lire les colonnes" }).click();
  await expect(
    page.getByRole("heading", { name: "Associer les colonnes du fichier" }),
  ).toBeVisible();
  await page.getByLabel("Colonne Date").selectOption("0");
  await page.getByLabel("Colonne Description").selectOption("1");
  await page.getByLabel("Colonne Montant signé").selectOption("2");
  await page.getByLabel("Colonne Catégorie").selectOption("3");
  await page.getByRole("button", { name: "Analyser les transactions" }).click();
  await expect(
    page.getByRole("heading", { name: "Aperçu du CSV personnalisé" }),
  ).toBeVisible();
  await page
    .getByLabel(
      "J’ai vérifié les comptes de destination et les transactions sélectionnées.",
      { exact: true },
    )
    .check();
  await page
    .getByRole("button", { name: "Importer 1 transactions", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Import terminé", exact: true }),
  ).toBeVisible();
  expect(importCount).toBe(1);
});
