import { expect, test } from "@playwright/test";

test("guide général et aides contextuelles", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ json: [] }));

  await page.goto("/help");
  await expect(
    page.getByRole("heading", { name: "Comment utiliser Compta" }),
  ).toBeVisible();
  await expect(page.locator(".help-step")).toHaveCount(6);
  await expect(
    page.getByRole("heading", { name: "Exporter les données" }),
  ).toBeVisible();

  await page
    .getByRole("link", { name: "Mes entreprises", exact: true })
    .click();
  const helpButton = page.getByRole("button", { name: "Afficher l’aide" });
  await helpButton.click();
  await expect(page.locator(".help-tip-content")).toContainText(
    "Chaque entreprise possède son propre tableau de bord",
  );
});

test("le guide mobile donne accès aux règles et à un modèle déjà prêt", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 720 });
  await page.route("**/api/**", (route) =>
    route.fulfill({
      json: route.request().url().endsWith("/export/templates")
        ? { templates: [], data_sheets: [] }
        : [],
    }),
  );
  await page.goto("/help");
  await expect(page.locator(".app")).toHaveAttribute("aria-busy", "false");
  await page.getByText("Importer un relevé CSV").click();
  await expect(
    page.getByRole("main").getByText("Importer CSV", { exact: true }),
  ).toBeVisible();
  await page.getByText("Automatiser le classement").click();
  await expect(
    page.getByRole("link", { name: "Configurer et tester les règles" }),
  ).toHaveAttribute("href", "/categories");
  await page.getByText("Personnaliser un modèle Excel").click();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("link", { name: /Aller à l’étape 3/ }).click();
  await expect(page.locator("#template-file")).toBeInViewport();
});
