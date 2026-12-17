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
