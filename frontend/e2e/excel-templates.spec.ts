import { test, expect } from "@playwright/test";

test("copie le prompt et ajoute plusieurs modèles", async ({ page }) => {
  const templates: {
    id: string;
    name: string;
    created_at: string;
    size: number;
  }[] = [];
  let nextId = 1;
  const dataSheets = [
    {
      sheet_name: "D_transactions",
      table_name: "raw_transactions",
      columns: ["id", "account_id", "import_id", "date", "description"],
    },
  ];

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/companies") {
      await route.fulfill({ json: [] });
      return;
    }
    if (path === "/api/export/templates" && request.method() === "POST") {
      const id = nextId++;
      const template = {
        id: `template-${id}`,
        name: `Modèle ${id}.xlsx`,
        created_at: "2026-12-16T12:00:00Z",
        size: 1024,
      };
      templates.push(template);
      await route.fulfill({ status: 201, json: template });
      return;
    }
    if (path === "/api/export/templates" && request.method() === "GET") {
      await route.fulfill({ json: { templates, data_sheets: dataSheets } });
      return;
    }
    await route.fulfill({ json: [] });
  });

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/excel-templates");
  await expect(page.locator(".app")).toHaveAttribute("aria-busy", "false");
  await page.getByRole("button", { name: "Afficher l’aide" }).click();
  await expect(page.getByRole("tooltip")).toContainText(
    "Téléchargez le modèle de départ",
  );
  await expect(page.getByRole("tooltip")).toContainText(
    "Vous pourrez le choisir lors d’un export Excel",
  );
  await expect(
    page.getByRole("cell", { name: "D_transactions", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", {
      name: "id, account_id, import_id, date, description",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Copier modèle de prompt" }).click();
  await expect(page.getByRole("status")).toContainText(
    "en joignant le fichier Excel",
  );
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toContain(
    "Je joins en pièce jointe le template Excel de base",
  );
  expect(prompt).toContain(
    "Onglet `D_transactions` — tableau `raw_transactions`",
  );
  expect(prompt).toContain('CELL("filename",A1)');
  expect(prompt).toContain("justificatifs/");

  for (let index = 1; index <= 2; index++) {
    await page.locator('input[type="file"]').setInputFiles({
      name: `Modele ${index}.xlsx`,
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from("test"),
    });
    await page.getByRole("button", { name: "Valider et ajouter" }).click();
    await expect(
      page.getByRole("cell", {
        name: `Modèle ${index}.xlsx`,
        exact: true,
      }),
    ).toBeVisible();
  }
});
