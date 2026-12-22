import { readFile } from "node:fs/promises";
import { zipSync, strToU8 } from "fflate";
import { test, expect, type Page } from "@playwright/test";

const company = {
  id: "excel-company",
  name: "Entreprise export",
  currency: "CAD",
  notes: "",
};
const other = {
  ...company,
  id: "other-company",
  name: "Autre entreprise",
};
const account = {
  id: "excel-account",
  company_id: company.id,
  name: "Chèques",
  kind: "checking",
  identifiers: "001-EOP",
};
const visa = {
  ...account,
  id: "excel-visa",
  name: "Visa",
  kind: "credit_card",
};
const otherAccount = {
  ...account,
  id: "other-account",
  name: "Compte de l’autre entreprise",
  company_id: other.id,
};
const options = {
  companies: [company, other],
  accounts: [account, visa, otherAccount],
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/export/excel") return route.fallback();
    const data =
      path === "/api/export/options"
        ? options
        : path === "/api/export/templates"
          ? {
              templates: [
                {
                  id: "custom-template",
                  name: "Mon modèle.xlsx",
                  created_at: "2026-12-16T12:00:00Z",
                  size: 1024,
                },
              ],
              data_sheets: [],
            }
          : path === "/api/companies"
            ? options.companies
            : path === `/api/companies/${company.id}`
              ? company
              : path === `/api/accounts/${account.id}`
                ? account
                : path === `/api/companies/${company.id}/accounts`
                  ? [account, visa]
                  : path.endsWith("/dashboard")
                    ? {
                        income_cents: 0,
                        expense_cents: 0,
                        net_cents: 0,
                        transaction_count: 0,
                        missing_documents: 0,
                        accounts: [account, visa],
                        transactions: [],
                        expenses: [],
                      }
                    : [];
    await route.fulfill({ json: data });
  });
});

async function open(page: Page) {
  await expect(page.locator(".app")).toHaveAttribute("aria-busy", "false");
  await page
    .getByRole("button", { name: "Exporter Excel", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Paramètres de l’export Excel",
  });
  await expect(dialog.getByLabel("Entreprise", { exact: true })).toBeVisible();
  return dialog;
}

async function mockDownload(page: Page) {
  const requests: URL[] = [];
  await page.route("**/api/export/excel?*", async (route) => {
    requests.push(new URL(route.request().url()));
    await route.fulfill({
      contentType: "application/zip",
      headers: {
        "Content-Disposition": 'attachment; filename="Compta_export.zip"',
      },
      body: Buffer.from("PK-test-download"),
    });
  });
  return requests;
}

test("la popup précède le téléchargement et peut être annulée", async ({
  page,
}) => {
  const requests = await mockDownload(page);
  await page.goto("/");
  const dialog = await open(page);
  await expect(dialog.getByLabel("Entreprise", { exact: true })).toHaveValue(
    "",
  );
  await expect(dialog.getByLabel("Période", { exact: true })).toHaveValue(
    "all",
  );
  await expect(
    dialog.getByRole("checkbox", { name: "Tous les comptes", exact: true }),
  ).toBeChecked();
  expect(requests).toHaveLength(0);
  await dialog.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(requests).toHaveLength(0);
  const reopened = await open(page);
  const download = page.waitForEvent("download");
  await reopened
    .getByRole("button", { name: "Télécharger l’archive ZIP", exact: true })
    .click();
  expect((await download).suggestedFilename()).toBe("Compta_export.zip");
  expect(requests[0].searchParams.toString()).toBe("");
  await expect(reopened).toHaveCount(0);
});

test("Excel seul télécharge un classeur et mémorise le format", async ({
  page,
}) => {
  await page.route("**/api/export/excel?*", async (route) => {
    expect(new URL(route.request().url()).searchParams.get("format")).toBe(
      "xlsx",
    );
    await route.fulfill({
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      body: Buffer.from("PK-test-workbook"),
    });
  });
  await page.goto("/");
  const dialog = await open(page);
  const format = dialog.getByLabel("Format de téléchargement");
  await expect(format).toHaveValue("zip");
  await format.selectOption("xlsx");
  const download = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Télécharger le classeur Excel" })
    .click();
  expect((await download).suggestedFilename()).toBe("Compta_export.xlsx");
  await page.reload();
  await open(page);
  await expect(format).toHaveValue("xlsx");
  await format.selectOption("zip");
  await expect(
    dialog.getByRole("button", { name: "Télécharger l’archive ZIP" }),
  ).toBeEnabled();
});

test("Excel seul récupère directement le classeur même avec une ancienne API", async ({
  page,
}) => {
  const workbook = zipSync({ "xl/workbook.xml": strToU8("<workbook/>") });
  const bundle = zipSync({
    "Compta_export_test.xlsx": workbook,
    "justificatifs/recu.xlsx": strToU8("autre fichier"),
  });
  await page.route("**/api/export/excel?format=xlsx", (route) =>
    route.fulfill({
      contentType: "application/zip",
      headers: {
        "Content-Disposition": 'attachment; filename="Compta_export_test.zip"',
      },
      body: Buffer.from(bundle),
    }),
  );
  await page.goto("/");
  const dialog = await open(page);
  await dialog.getByLabel("Format de téléchargement").selectOption("xlsx");
  const pending = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Télécharger le classeur Excel" })
    .click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe("Compta_export_test.xlsx");
  expect(await readFile(await download.path())).toEqual(Buffer.from(workbook));
});

test("les paramètres du dernier export réussi survivent au rechargement et à une annulation", async ({
  page,
}) => {
  const requests = await mockDownload(page);
  await page.goto("/");
  const dialog = await open(page);
  await dialog
    .getByLabel("Entreprise", { exact: true })
    .selectOption(company.id);
  await dialog.getByLabel("Période", { exact: true }).selectOption("year");
  await dialog.getByLabel("Année").fill("2023");
  await dialog.getByRole("checkbox", { name: "Visa" }).uncheck();
  await dialog
    .getByLabel("Modèle Excel", { exact: true })
    .selectOption("custom-template");
  const download = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Télécharger l’archive ZIP", exact: true })
    .click();
  await download;
  expect(requests[0].searchParams.get("template_id")).toBe("custom-template");
  await page.reload();
  const restored = await open(page);
  await expect(
    restored.getByLabel("Modèle Excel", { exact: true }),
  ).toHaveValue("custom-template");
  await expect(restored.getByLabel("Entreprise", { exact: true })).toHaveValue(
    company.id,
  );
  await expect(restored.getByLabel("Année")).toHaveValue("2023");
  await expect(
    restored.getByRole("checkbox", { name: "Visa" }),
  ).not.toBeChecked();
  await restored.getByLabel("Année").fill("2024");
  await restored.getByRole("button", { name: "Annuler" }).click();
  const again = await open(page);
  const second = page.waitForEvent("download");
  await again
    .getByRole("button", { name: "Télécharger l’archive ZIP" })
    .click();
  await second;
  expect(requests[1].search).toBe(requests[0].search);
});

test("période mensuelle et plage appliquée du dashboard préremplies", async ({
  page,
}) => {
  const requests = await mockDownload(page);
  await page.goto(`/companies/${company.id}`);
  await page
    .getByLabel("Mois du tableau de bord", { exact: true })
    .fill("2025-11");
  let dialog = await open(page);
  await expect(dialog.getByLabel("Entreprise", { exact: true })).toHaveValue(
    company.id,
  );
  await expect(dialog.getByLabel("Période", { exact: true })).toHaveValue(
    "month",
  );
  await expect(dialog.getByLabel("Mois", { exact: true })).toHaveValue(
    "2025-11",
  );
  await dialog.getByRole("button", { name: "Annuler", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Période du tableau de bord", exact: true })
    .selectOption("range");
  await page.getByLabel("Date de début", { exact: true }).fill("2025-12-31");
  await page.getByLabel("Date de fin", { exact: true }).fill("2026-01-31");
  await page.getByRole("button", { name: "Appliquer", exact: true }).click();
  await page.getByLabel("Date de début", { exact: true }).fill("2026-01-01"); // Unapplied draft.
  dialog = await open(page);
  await expect(dialog.getByLabel("Période", { exact: true })).toHaveValue(
    "range",
  );
  await expect(dialog.getByLabel("Du", { exact: true })).toHaveValue(
    "2025-12-31",
  );
  await expect(dialog.getByLabel("Au inclus", { exact: true })).toHaveValue(
    "2026-01-31",
  );
  const download = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Télécharger l’archive ZIP", exact: true })
    .click();
  await download;
  expect(Object.fromEntries(requests[0].searchParams)).toEqual({
    company_id: company.id,
    start_date: "2025-12-31",
    end_date: "2026-01-31",
  });
  await page
    .getByRole("combobox", { name: "Période du tableau de bord", exact: true })
    .selectOption("all");
  dialog = await open(page);
  await expect(dialog.getByLabel("Période", { exact: true })).toHaveValue(
    "all",
  );
});

test("compte courant précoché et paramètres de comptes modifiables", async ({
  page,
}) => {
  const requests = await mockDownload(page);
  await page.goto(`/accounts/${account.id}?month=2024-06`);
  await expect(
    page.getByLabel("Mois des transactions", { exact: true }),
  ).toHaveValue("2024-06");
  await page
    .getByLabel("Mois des transactions", { exact: true })
    .fill("2025-02");
  const dialog = await open(page);
  await expect(dialog.getByLabel("Entreprise", { exact: true })).toHaveValue(
    company.id,
  );
  await expect(dialog.getByLabel("Mois", { exact: true })).toHaveValue(
    "2025-02",
  );
  await expect(
    dialog.getByRole("checkbox", { name: "Chèques", exact: true }),
  ).toBeChecked();
  await expect(
    dialog.getByRole("checkbox", { name: "Visa", exact: true }),
  ).not.toBeChecked();
  await dialog
    .getByRole("checkbox", { name: "Chèques", exact: true })
    .uncheck();
  await dialog
    .getByRole("button", { name: "Télécharger l’archive ZIP", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Sélectionnez au moins un compte",
  );
  expect(requests).toHaveLength(0);
  await dialog.getByRole("checkbox", { name: "Visa", exact: true }).check();
  const download = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Télécharger l’archive ZIP", exact: true })
    .click();
  await download;
  expect(requests[0].searchParams.getAll("account_ids")).toEqual([visa.id]);
  expect(requests[0].searchParams.get("month")).toBe("2025-02");
  const reopened = await open(page);
  await expect(
    reopened.getByRole("checkbox", { name: "Chèques", exact: true }),
  ).not.toBeChecked();
  await expect(
    reopened.getByRole("checkbox", { name: "Visa", exact: true }),
  ).toBeChecked();
  await reopened
    .getByRole("checkbox", { name: "Chèques", exact: true })
    .check();
  const multiple = page.waitForEvent("download");
  await reopened
    .getByRole("button", { name: "Télécharger l’archive ZIP", exact: true })
    .click();
  await multiple;
  expect(requests[1].searchParams.getAll("account_ids")).toEqual([
    account.id,
    visa.id,
  ]);
});

test("changer d’entreprise renouvelle les comptes et permet une année complète", async ({
  page,
}) => {
  const requests = await mockDownload(page);
  await page.goto(`/accounts/${account.id}`);
  const dialog = await open(page);
  await dialog.getByLabel("Entreprise", { exact: true }).selectOption(other.id);
  await expect(
    dialog.getByRole("checkbox", { name: "Chèques", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("checkbox", {
      name: "Compte de l’autre entreprise",
      exact: true,
    }),
  ).toBeChecked();
  await dialog.getByLabel("Période", { exact: true }).selectOption("year");
  await dialog.getByLabel("Année", { exact: true }).fill("2025");
  const download = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Télécharger l’archive ZIP", exact: true })
    .click();
  await download;
  expect(Object.fromEntries(requests[0].searchParams)).toEqual({
    company_id: other.id,
    year: "2025",
  });
});

test("export en cours et erreur permettent de réessayer sur mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release: (() => void) | undefined;
  let attempts = 0;
  await page.route("**/api/export/excel?*", async (route) => {
    attempts++;
    if (attempts === 1) {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await route.fulfill({
        status: 422,
        json: { detail: "Export Excel impossible : texte trop long." },
      });
    } else
      await route.fulfill({
        contentType: "application/zip",
        body: Buffer.from("PK-test-download"),
      });
  });
  await page.goto("/");
  const dialog = await open(page);
  await dialog
    .getByRole("button", { name: "Télécharger l’archive ZIP", exact: true })
    .click();
  const busy = dialog.getByRole("button", {
    name: "Export en cours…",
    exact: true,
  });
  await expect(busy).toBeDisabled();
  await expect(busy).toHaveAttribute("aria-busy", "true");
  await expect.poll(() => Boolean(release)).toBe(true);
  release!();
  await expect(dialog.getByRole("alert")).toContainText("texte trop long");
  await expect(
    dialog.getByRole("button", {
      name: "Télécharger l’archive ZIP",
      exact: true,
    }),
  ).toBeEnabled();
  await page.screenshot({ path: "test-results/excel-export-mobile.png" });
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  const download = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Télécharger l’archive ZIP", exact: true })
    .click();
  await download;
  await expect(dialog).toHaveCount(0);
  expect(attempts).toBe(2);
});
