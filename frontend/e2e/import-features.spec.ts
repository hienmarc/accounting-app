import { test, expect } from "@playwright/test";
import fixture from "./fixtures/checking-preview.json" with { type: "json" };

test("catégories, règles, import multi-comptes et sous-navigation", async ({
  page,
}) => {
  const company = {
    id: "multi-company",
    name: "Entreprise multi-comptes",
    currency: "CAD",
    notes: "",
  };
  const accounts = [
    {
      id: "eop",
      company_id: company.id,
      name: "Chèques EOP",
      kind: "checking",
      identifiers: "1234567-EOP",
    },
    {
      id: "et1",
      company_id: company.id,
      name: "Épargne ET1",
      kind: "checking",
      identifiers: "1234567-ET1",
    },
  ];
  const categories: { id: string; name: string; transaction_count: number }[] =
    [];
  const rules: {
    id: string;
    category_id: string;
    category_name: string;
    operator: string;
    pattern: string;
    priority: number;
    enabled: boolean;
  }[] = [];
  let imported = 0;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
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
    if (url.pathname.endsWith("/dashboard"))
      data = {
        income_cents: 0,
        expense_cents: 0,
        net_cents: 0,
        transaction_count: 0,
        missing_documents: 0,
        transactions: [],
        expenses: [],
        accounts,
      };
    if (url.pathname === "/api/categories") {
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        const category = {
          id: "cat-tel",
          name: body.name,
          transaction_count: 0,
        };
        categories.push(category);
        data = category;
      } else data = categories;
    }
    if (url.pathname === "/api/category-rules") {
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        const rule = {
          id: "rule-frais",
          ...body,
          category_name: categories[0].name,
        };
        rules.push(rule);
        data = rule;
      } else data = rules;
    }
    if (url.pathname === "/api/category-rules/test")
      data = { match: rules[0] || null };
    if (url.pathname.endsWith("/imports/preview")) {
      const groups = accounts.map((a) => ({
        source_identifier: a.identifiers,
        account: a,
        status: "ready",
        transactions: fixture.transactions
          .filter((t) => t.card_label.replace(" / ", "-") === a.identifiers)
          .map((t) => ({
            ...t,
            suggested_category_id:
              t.kind === "expense" ? categories[0]?.id || "" : "",
            category_rule: t.kind === "expense" ? rules[0] : null,
          })),
      }));
      data = {
        filename: "cheques.csv",
        groups: [
          ...groups,
          {
            source_identifier: "999999-XYZ",
            account: null,
            status: "unmatched",
            transactions: [{ ...fixture.transactions[0], line: 99 }],
          },
        ],
      };
    } else if (
      url.pathname === `/api/companies/${company.id}/imports` &&
      request.method() === "POST"
    ) {
      const body = request.postData() || "";
      expect(url.searchParams.get("allow_uncategorized")).toBe("true");
      const selected = body.match(
        /name="source_identifiers"\r\n\r\n([^\r]+)/,
      )?.[1];
      expect(JSON.parse(selected!)).toEqual(["1234567-EOP", "1234567-ET1"]);
      const categoryMap = body.match(/name="categories"\r\n\r\n([^\r]+)/)?.[1];
      expect(JSON.parse(categoryMap!)).toEqual({ "7": "" });
      imported++;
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
  await page.goto(`/companies/${company.id}`);
  await expect(
    page
      .getByRole("navigation", { name: "Entreprises" })
      .getByRole("link", { name: "Chèques EOP", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Entreprises" })
      .getByRole("link", { name: "Épargne ET1", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Catégories et règles", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Nouvelle catégorie", exact: true })
    .click();
  await page
    .getByLabel("Nom de la catégorie", { exact: true })
    .fill("Télécommunications");
  await page
    .getByRole("button", { name: "Enregistrer la catégorie", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Télécommunications", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Nouvelle règle", exact: true })
    .click();
  await page
    .getByLabel("Catégorie de la règle", { exact: true })
    .selectOption("cat-tel");
  await page.getByLabel("Opérateur", { exact: true }).selectOption("contains");
  await page.getByLabel("Motif", { exact: true }).fill("Frais");
  await page.getByLabel("Comparaison du montant").selectOption("lte");
  await page.getByLabel("Montant", { exact: true }).fill("45,99");
  await page.getByLabel("Priorité", { exact: true }).fill("10");
  await page
    .getByRole("button", { name: "Enregistrer la règle", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Frais", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Description bancaire", { exact: true })
    .fill("FRAIS FIXES");
  await expect(
    page.getByRole("cell", { name: "≤ 45,99", exact: true }),
  ).toBeVisible();
  expect(rules[0]).toMatchObject({
    amount_operator: "lte",
    amount_cents: 4599,
  });
  await page.getByLabel("Montant à tester").fill("45.99");
  const testRequest = page.waitForRequest("**/api/category-rules/test");
  await page.getByRole("button", { name: "Tester", exact: true }).click();
  expect((await testRequest).postDataJSON()).toEqual({
    description: "FRAIS FIXES",
    amount_cents: 4599,
  });
  await expect(page.getByRole("status")).toContainText("Télécommunications");
  await page
    .getByRole("navigation", { name: "Entreprises" })
    .getByRole("link", { name: company.name, exact: true })
    .click();
  await page
    .getByRole("link", { name: "Importer un relevé", exact: true })
    .click();
  await expect(page.locator(".app")).toHaveAttribute("aria-busy", "false");
  await page.getByLabel("Relevé multi-comptes CSV").setInputFiles({
    name: "cheques.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("fixture"),
  });
  await page
    .getByRole("button", { name: "Afficher les affectations", exact: true })
    .click();
  await expect(
    page.getByLabel("Importer 999999-XYZ", { exact: true }),
  ).toBeDisabled();
  const firstGroup = page.locator(".import-group details").first();
  await expect(page.locator(".import-group details:not([open])")).toHaveCount(
    0,
  );
  await firstGroup.locator("summary").click();
  await expect(firstGroup).not.toHaveAttribute("open", "");
  await firstGroup.locator("summary").click();
  await expect(firstGroup).toHaveAttribute("open", "");
  await expect(
    page.getByLabel("Catégorie ligne 7", { exact: true }),
  ).toHaveValue("cat-tel");
  await page.getByLabel("Catégorie ligne 7", { exact: true }).selectOption("");
  await page
    .getByLabel(
      "J’ai vérifié les comptes de destination et les transactions sélectionnées.",
      { exact: true },
    )
    .check();
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("sans catégorie");
    await dialog.dismiss();
  });
  await page
    .getByRole("button", { name: "Importer 8 transactions", exact: true })
    .click();
  expect(imported).toBe(0);
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Importer 8 transactions", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Import terminé", exact: true }),
  ).toBeVisible();
  expect(imported).toBe(1);
  await page
    .getByRole("navigation", { name: "Entreprises" })
    .getByRole("link", { name: "Épargne ET1", exact: true })
    .click();
  await expect(page).toHaveURL(/accounts\/et1/);
  await expect(
    page
      .getByRole("navigation", { name: "Entreprises" })
      .getByRole("link", { name: "Épargne ET1", exact: true }),
  ).toHaveClass(/active/);
  expect(errors).toEqual([]);
});
