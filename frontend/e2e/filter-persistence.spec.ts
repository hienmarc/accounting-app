import { test, expect } from "@playwright/test";

test("les filtres de la page des entreprises persistent au rechargement", async ({
  page,
}) => {
  await page.route("**/api/companies", (route) => route.fulfill({ json: [] }));
  await page.goto("/");
  await page.getByLabel("Afficher les archives").check();
  await page.reload();
  await expect(page.getByLabel("Afficher les archives")).toBeChecked();
});

test("les filtres d’un compte sont restaurés après navigation", async ({
  page,
}) => {
  const account = {
    id: "filter-account",
    company_id: "filter-company",
    name: "Compte de test",
    kind: "checking",
    identifiers: "",
    archived: false,
  };
  const company = {
    id: account.company_id,
    name: "Entreprise de test",
    currency: "CAD",
    notes: "",
    archived: false,
  };
  await page.route("**/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    const data =
      pathname === "/api/companies"
        ? [company]
        : pathname === `/api/accounts/${account.id}`
          ? account
          : pathname === `/api/companies/${company.id}`
            ? company
            : [];
    await route.fulfill({ json: data });
  });

  await page.goto(`/accounts/${account.id}`);
  await page.getByLabel("Rechercher une transaction").fill("loyer");
  await page.getByLabel("Filtrer par nature").selectOption("expense");
  await page.getByLabel("Dépenses sans justificatif").check();
  await page.getByLabel("Tous les mois").check();

  await page.goto("/");
  await page.goto(`/accounts/${account.id}`);
  await expect(page.getByLabel("Rechercher une transaction")).toHaveValue(
    "loyer",
  );
  await expect(page.getByLabel("Filtrer par nature")).toHaveValue("expense");
  await expect(page.getByLabel("Dépenses sans justificatif")).toBeChecked();
  await expect(page.getByLabel("Tous les mois")).toBeChecked();

  await page.goto(`/accounts/${account.id}?month=2025-11`);
  await expect(page.getByLabel("Tous les mois")).not.toBeChecked();
  await expect(page.getByLabel("Mois des transactions")).toHaveValue("2025-11");
});
