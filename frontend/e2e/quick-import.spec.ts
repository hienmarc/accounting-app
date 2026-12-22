import { test, expect, type Page } from "@playwright/test";
import fixture from "./fixtures/checking-preview.json" with { type: "json" };

const company = { id: "demo", name: "Démo", currency: "CAD", notes: "" };
const bank = {
  id: "bank",
  name: "Chèques",
  company_id: company.id,
  kind: "checking",
  identifiers: "",
};
const reserve = { ...bank, id: "reserve", name: "Réserve" };
const card = { ...bank, id: "card", name: "Visa", kind: "credit_card" };
const file = {
  name: "releve.csv",
  mimeType: "text/csv",
  buffer: Buffer.from("releve"),
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "POST")
      throw Error("Enregistrement inattendu");
    const json =
      path === "/api/companies"
        ? [company]
        : path === "/api/companies/demo"
          ? company
          : path.endsWith("/accounts")
            ? [bank, reserve, card]
            : [];
    await route.fulfill({ json });
  });
  await page.goto("/");
});

async function open(page: Page) {
  await page.getByRole("button", { name: "Importer CSV", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox")).toHaveCount(1);
  await dialog.getByLabel("Entreprise").selectOption(company.id);
  await expect(dialog.getByLabel("Compte", { exact: true })).toHaveCount(0);
  return dialog;
}

test("affiche les champs progressivement et prépare la carte après correction du CSV", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let attempts = 0;
  await page.route(
    "**/api/accounts/card/imports/preview?kind=credit_card",
    async (route) => {
      if (++attempts === 1)
        return route.fulfill({ status: 422, json: { detail: "CSV invalide" } });
      await route.fulfill({
        json: {
          filename: file.name,
          already_imported: false,
          transactions: fixture.transactions.slice(0, 1),
        },
      });
    },
  );
  const dialog = await open(page);
  const kind = dialog.getByLabel("Type d’import");
  const account = dialog.getByLabel("Compte", { exact: true });
  const input = dialog.getByLabel("Fichier CSV");
  const ok = dialog.getByRole("button", { name: "OK", exact: true });
  await kind.selectOption("checking");
  await expect(input).toHaveCount(0);
  await account.selectOption(bank.id);
  await expect(ok).toHaveCount(0);
  await input.setInputFiles(file);
  await kind.selectOption("credit_card");
  await expect(input).toHaveCount(0);
  await expect(account.locator("option")).toHaveCount(2);
  await account.selectOption(card.id);
  await expect(ok).toHaveCount(0);
  await input.setInputFiles({ ...file, name: "erreur.csv" });
  await ok.click();
  await expect(dialog.getByRole("alert")).toContainText("CSV invalide");
  await input.setInputFiles(file);
  await ok.click();
  await expect(page).toHaveURL(/company-imports\/demo/);
  await expect(
    page.getByRole("heading", { name: "Aperçu de la carte de crédit" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Compte de carte de crédit", { exact: true }),
  ).toHaveValue(card.id);
  await expect(
    page.getByRole("heading", { name: "Aperçu de la carte de crédit" }),
  ).toBeInViewport();
  await expect(page.getByText(file.name)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Importer 1 transactions" }),
  ).toBeDisabled();
  expect(attempts).toBe(2);
});

test("présélectionne le compte bancaire et remplace un aperçu sans conserver la confirmation", async ({
  page,
}) => {
  let multi = true;
  await page.route(
    "**/api/companies/demo/imports/preview?kind=checking",
    async (route) => {
      const mapped = route.request().postData()?.includes('"A":"bank"');
      const groups = (multi ? [bank, reserve] : [mapped ? bank : reserve]).map(
        (account, i) => ({
          account,
          source_identifier: i ? "B" : "A",
          status: "ready",
          transactions: fixture.transactions.slice(i, i + 1),
        }),
      );
      await route.fulfill({ json: { filename: file.name, groups } });
    },
  );
  for (const id of [reserve.id, bank.id]) {
    const dialog = await open(page);
    await dialog.getByLabel("Type d’import").selectOption("checking");
    await dialog.getByLabel("Compte", { exact: true }).selectOption(id);
    await dialog.getByLabel("Fichier CSV").setInputFiles(file);
    await dialog.getByRole("button", { name: "OK" }).click();
    await expect(dialog).toHaveCount(0);
    const confirm = page.getByLabel(/J’ai vérifié/);
    await expect(confirm).not.toBeChecked();
    if (multi) {
      await expect(
        page.getByLabel("Importer A", { exact: true }),
      ).not.toBeChecked();
      await expect(
        page.getByLabel("Importer B", { exact: true }),
      ).toBeChecked();
      await confirm.check();
      multi = false;
    } else {
      await expect(
        page.getByLabel("Importer A", { exact: true }),
      ).toBeChecked();
      await expect(page.getByLabel("Compte de destination pour A")).toHaveValue(
        bank.id,
      );
      await expect(page.getByLabel("Importer B", { exact: true })).toHaveCount(
        0,
      );
    }
  }
});
