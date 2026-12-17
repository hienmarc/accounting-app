import { test, expect } from "@playwright/test";
test("graphiques TanStack, filtres, infobulles et affichage mobile", async ({
  page,
}) => {
  const company = {
    id: "chart-company",
    name: "Atelier des graphiques",
    currency: "CAD",
    notes: "",
    archived: false,
  };
  const account = {
    id: "chart-account",
    company_id: company.id,
    name: "Chèques",
    kind: "checking",
    identifiers: "",
    archived: false,
  };
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const timeline = [
    { date: "2026-01-01", income_cents: 10000, expense_cents: 1500 },
    { date: "2026-01-02", income_cents: 0, expense_cents: 2000 },
    { date: "2026-01-03", income_cents: 0, expense_cents: 1000 },
  ];
  const categories = [
    { category: "Fournitures", amount_cents: 2500 },
    { category: "Sans catégorie", amount_cents: 2000 },
  ];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    if (url.pathname === "/api/companies") data = [company];
    if (url.pathname === `/api/companies/${company.id}`) data = company;
    if (url.pathname.endsWith("/dashboard")) {
      const empty = url.searchParams.get("start_date") === "2027-01-01";
      const all = !url.search;
      data = {
        income_cents: empty ? 0 : 10000,
        expense_cents: empty ? 0 : 4500,
        net_cents: empty ? 0 : 5500,
        transaction_count: empty ? 0 : 4,
        missing_documents: 0,
        accounts: [account],
        transactions: [],
        expenses: [],
        charts: {
          granularity: all ? "month" : "day",
          timeline: empty
            ? []
            : all
              ? timeline.map((t, i) => ({ ...t, date: `2026-0${i + 1}-01` }))
              : timeline,
          categories: empty ? [] : categories,
        },
      };
    }
    await route.fulfill({ json: data });
  });
  await page.goto(`/companies/${company.id}`);
  await expect(page.locator(".financial-charts svg")).toHaveCount(2);
  await expect(page.locator(".financial-charts svg").first()).toBeVisible();
  await page
    .getByText("Voir les montants par catégorie", { exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Fournitures", exact: true }),
  ).toBeVisible();
  await page
    .getByText("Voir les montants par catégorie", { exact: true })
    .click();
  const keyboardChart = page
    .locator('.financial-charts [tabindex="0"]')
    .first();
  await keyboardChart.focus();
  await keyboardChart.press("ArrowRight");
  await expect(page.locator(".ts-chart-tooltip:visible")).toBeVisible();
  await expect(page.locator(".ts-chart-tooltip:visible")).toContainText(
    "Dépenses",
  );
  await page.keyboard.press("Escape");
  await page
    .getByRole("combobox", { name: "Période du tableau de bord", exact: true })
    .selectOption("all");
  await expect(
    page.getByText("Évolution mensuelle · Tous les mois", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".financial-charts svg")).toHaveCount(2);
  await page.screenshot({
    path: "test-results/charts-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({
    path: "test-results/charts-mobile.png",
    fullPage: true,
  });
  await page
    .getByRole("combobox", { name: "Période du tableau de bord", exact: true })
    .selectOption("range");
  await page.getByLabel("Date de début", { exact: true }).fill("2027-01-01");
  await page.getByLabel("Date de fin", { exact: true }).fill("2027-01-31");
  await page.getByRole("button", { name: "Appliquer", exact: true }).click();
  await expect(
    page.getByText("Aucun revenu ni dépense sur cette période.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".financial-charts svg")).toHaveCount(0);
  expect(errors).toEqual([]);
});
