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
