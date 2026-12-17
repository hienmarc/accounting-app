import { expect, test } from "@playwright/test";

test("suppression d’entreprise avec saisie et maintien de cinq secondes", async ({
  page,
}) => {
  const name = `Entreprise à supprimer ${Date.now()}`;
  const company = {
    id: "company-delete-e2e",
    name,
    currency: "CAD",
    notes: "",
  };
  let exists = true;
  await page.route("**/api/companies", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(exists ? [company] : []),
    }),
  );
  await page.route(`**/api/companies/${company.id}`, (route) => {
    if (route.request().method() === "DELETE") {
      exists = false;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(company),
    });
  });

  await page.goto("/");
  const card = page
    .locator(".company-card")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
  await card.getByRole("button", { name: `Supprimer ${name}` }).click();

  await page.getByLabel(/écrivez exactement « supprimer »/).fill("SUPPRIMER");
  const deleteButton = page.getByRole("button", {
    name: "Supprimer",
    exact: true,
  });
  await expect(deleteButton).toBeDisabled();
  await page.getByLabel(/écrivez exactement « supprimer »/).fill("supprimer");
  await expect(deleteButton).toBeEnabled();

  await deleteButton.hover();
  await page.mouse.down();
  await page.waitForTimeout(4500);
  await page.mouse.up();
  await expect(card).toBeVisible();

  await deleteButton.hover();
  await page.mouse.down();
  await expect(card).toHaveCount(0, { timeout: 7000 });
});
