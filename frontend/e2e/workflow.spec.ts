import { test, expect } from "@playwright/test";
test("entreprise, compte, import, justificatifs et modification", async ({
  page,
}) => {
  const name = `Atelier E2E ${Date.now()}`;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page
    .getByRole("button", { name: "Nouvelle entreprise", exact: true })
    .click();
  await page.getByLabel("Nom de l’entreprise").fill(name);
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  const card = page
    .locator(".company-card")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
  await card.getByRole("link", { name: "Ouvrir l’entreprise" }).click();
  await page.getByRole("tab", { name: "Comptes" }).click();
  await page.getByRole("button", { name: "Ajouter un compte" }).click();
  await page.getByLabel("Nom du compte").fill("Visa test");
  await page.getByLabel("Type de compte").selectOption("credit_card");
  await page
    .getByLabel("Identifiants des cartes", { exact: true })
    .fill("1234");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await page
    .getByRole("link")
    .filter({
      has: page.getByRole("heading", { name: "Visa test", exact: true }),
    })
    .click();
  await page.getByRole("link", { name: "Importer un relevé" }).click();
  const row = (date: string, description: string, amount: string) =>
    [
      "VISA 1234",
      "",
      "",
      date,
      "1",
      description,
      "",
      "",
      "",
      "",
      "",
      "",
      amount,
      "",
    ].join(",");
  const csv =
    "\n" +
    row("2025/12/02", "PAIEMENT CAISSE", "-84.56") +
    "\n" +
    row("2025/12/19", "ACHAT TEST", "45.99") +
    "\n";
  await page.getByLabel("Relevé de carte de crédit CSV").setInputFiles({
    name: "releve-test.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await page.getByRole("button", { name: "Afficher l’aperçu" }).click();
  await expect(
    page.getByRole("heading", { name: "Aperçu de la carte de crédit" }),
  ).toBeVisible();
  await page
    .getByLabel(
      "J’ai vérifié les comptes de destination et les transactions sélectionnées.",
    )
    .check();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Importer 2 transactions" }).click();
  await page
    .locator(".import-success")
    .getByRole("link", { name: "Visa test", exact: true })
    .click();
  // Open the imported month from the confirmation screen.
  await expect(
    page.getByRole("link", { name: "ACHAT TEST", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "ACHAT TEST", exact: true }).click();
  await page.request.post("/api/categories", { data: { name: "Fournitures" } });
  await page.reload();
  await page
    .getByLabel("Catégorie", { exact: true })
    .selectOption({ label: "Fournitures" });
  await page.getByLabel("Notes", { exact: true }).fill("Achat pour le bureau");
  await page
    .getByRole("button", { name: "Enregistrer les modifications" })
    .click();
  await expect(page.getByRole("status")).toHaveText(
    "Modifications enregistrées.",
  );
  await page.locator("input[type=file]").setInputFiles([
    {
      name: "recu.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%test\n%%EOF"),
    },
    {
      name: "facture.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%test\n%%EOF"),
    },
    {
      name: "recu.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXkAAAAASUVORK5CYII=",
        "base64",
      ),
    },
  ]);
  await expect(
    page.getByRole("button", { name: "recu.pdf", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "facture.pdf", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "recu.pdf", exact: true }).click();
  await expect(page.getByTitle("Aperçu de recu.pdf")).toHaveAttribute(
    "src",
    /\/api\/documents\/[^/]+\/file$/,
  );
  await page.getByRole("button", { name: "recu.png", exact: true }).click();
  await expect(page.getByAltText("Aperçu de recu.png")).toBeVisible();
  await expect(page.getByTitle("Aperçu de recu.pdf")).toHaveCount(0);
  await page.getByRole("button", { name: "Fermer l’aperçu" }).click();
  await expect(page.getByAltText("Aperçu de recu.png")).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Catégorie")).toHaveValue("Fournitures");
  await expect(
    page.getByRole("button", { name: "recu.pdf", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/transaction.png",
    fullPage: true,
  });
  await page.getByRole("link", { name: "Retour aux transactions" }).click();
  await page.getByLabel("Tous les mois").check();
  await expect(
    page.getByRole("cell", { name: "Fournitures", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Historique des imports" }).click();
  await expect(
    page.getByText("releve-test.csv", { exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
