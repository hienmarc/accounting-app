import { test, expect } from "@playwright/test";
test("associer un paiement de carte puis le dissocier depuis sa contrepartie", async ({
  page,
}) => {
  const company = {
    id: "transfer-company",
    name: "Entreprise fictive",
    currency: "CAD",
    notes: "",
    archived: false,
  };
  const checking = {
    id: "checking",
    company_id: company.id,
    name: "Chèques affaires",
    kind: "checking",
    identifiers: "",
    archived: false,
  };
  const credit = {
    ...checking,
    id: "credit",
    name: "Visa affaires",
    kind: "credit_card",
  };
  const outgoing = {
    id: "outgoing",
    account_id: checking.id,
    import_id: "import-1",
    date: "2026-01-05",
    description: "Paiement VISA",
    amount_cents: 8456,
    bank_amount_cents: -8456,
    card_label: "",
    kind: "transfer",
    category: "",
    notes: "",
    document_count: 0,
    raw_data: "[]",
    documents: [],
  };
  const incoming = {
    ...outgoing,
    id: "incoming",
    account_id: credit.id,
    import_id: "import-2",
    date: "2026-01-06",
    description: "PAIEMENT CAISSE",
  };
  let linked = false;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    if (url.pathname === "/api/companies") data = [company];
    if (url.pathname === `/api/companies/${company.id}`) data = company;
    if (url.pathname === `/api/accounts/${checking.id}`) data = checking;
    if (url.pathname === `/api/accounts/${credit.id}`) data = credit;
    const tx = url.pathname.includes("/incoming") ? incoming : outgoing;
    const other = tx.id === "incoming" ? outgoing : incoming;
    if (url.pathname === `/api/transactions/${tx.id}`) data = tx;
    if (url.pathname === `/api/transactions/${tx.id}/transfer`) {
      if (route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toEqual({
          counterpart_id: other.id,
        });
        linked = true;
      }
      if (route.request().method() === "DELETE") linked = false;
      const entry = {
        transaction: other,
        account: other.id === "outgoing" ? checking : credit,
      };
      data = {
        direction: tx.id === "outgoing" ? "outgoing" : "incoming",
        linked: linked ? { id: "pair-1", ...entry } : null,
        candidates: linked ? [] : [entry],
      };
    }
    await route.fulfill({ json: data });
  });
  await page.goto("/transactions/outgoing");
  await page
    .getByRole("button", {
      name: "Associer Visa affaires : PAIEMENT CAISSE",
      exact: true,
    })
    .click();
  await expect(
    page.getByText("Les deux transactions de ce transfert sont associées.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(linked).toBe(true);
  await page
    .getByRole("link", { name: "PAIEMENT CAISSE", exact: true })
    .click();
  await expect(page).toHaveURL(/transactions\/incoming/);
  await expect(
    page.getByRole("link", { name: "Paiement VISA", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Dissocier", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "Associer Chèques affaires : Paiement VISA",
      exact: true,
    }),
  ).toBeVisible();
  expect(linked).toBe(false);
});
