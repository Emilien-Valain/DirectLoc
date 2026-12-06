import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { test, expect } from "@playwright/test";
import { startFakeStripe, type FakeStripe } from "../helpers/fake-stripe";

/**
 * Spécification : Tests de non-régression > Facturation > « Reprendre depuis Stripe »
 * Référence : .scratch/facturation/issues/01-infos-vendeur-tva.md
 *
 * Paramètres → Documents légaux → Facturation : si Stripe connaît la raison sociale et/ou l'adresse
 * du compte connecté, un bouton les pré-remplit (sans enregistrer). Best-effort : Stripe vide,
 * en panne ou absent = pas de bouton, page intacte. Faux Stripe : e2e/helpers/fake-stripe.ts.
 */

const ctx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8")) as { tenantId: string };
const ACCOUNT = "acct_fake_identity";

let pool: Pool;
let stripe: FakeStripe;
let saved: Record<string, unknown>;

test.beforeAll(async () => {
  pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  stripe = await startFakeStripe();
  saved = (await pool.query("SELECT stripe_account_id, legal_name, legal_address FROM tenants WHERE id = $1", [ctx.tenantId])).rows[0];
});
test.afterAll(async () => {
  await pool.query("UPDATE tenants SET stripe_account_id = $2, legal_name = $3, legal_address = $4 WHERE id = $1", [
    ctx.tenantId,
    saved.stripe_account_id,
    saved.legal_name,
    saved.legal_address,
  ]);
  await stripe.close();
  await pool.end();
});
test.beforeEach(async () => {
  await pool.query("UPDATE tenants SET stripe_account_id = $2, legal_name = 'Ancien nom', legal_address = 'Ancienne adresse' WHERE id = $1", [
    ctx.tenantId,
    ACCOUNT,
  ]);
  for (const k of Object.keys(stripe.accountIdentity)) delete stripe.accountIdentity[k];
  stripe.retrieveError = null;
  stripe.accountRetrieves.length = 0;
});

const open = async (page: import("@playwright/test").Page) => {
  await page.goto("/admin/parametres");
  await page.getByRole("tab", { name: "Documents légaux" }).click();
  await expect(page.getByTestId("invoicing-form")).toBeVisible();
};
const button = (page: import("@playwright/test").Page) => page.getByRole("button", { name: "Reprendre depuis Stripe" });

test.describe("Admin — Reprendre depuis Stripe", () => {
  test("identité complète : bouton, aperçu, pré-remplissage sans enregistrer, puis validation", async ({ page }) => {
    stripe.accountIdentity[ACCOUNT] = {
      registered_name: "Mas des Oliviers SARL",
      address: { line1: "12 rue des Oliviers", line2: "Bât. B", postal_code: "13100", city: "Aix-en-Provence", country: "FR" },
    };
    await open(page);
    expect(stripe.accountRetrieves.some((u) => u.includes("identity"))).toBe(true);
    await expect(button(page)).toBeVisible();
    await expect(page.getByTestId("stripe-identity-name")).toHaveText("Mas des Oliviers SARL");
    await expect(page.getByTestId("stripe-identity-address")).toContainText("13100 Aix-en-Provence");
    await expect(page.getByTestId("stripe-identity")).toContainText("SIRET et le n° de TVA restent à saisir");
    // Rien n'est écrasé avant le clic.
    await expect(page.getByLabel("Adresse du siège")).toHaveValue("Ancienne adresse");
    await expect(page.getByLabel("Raison sociale")).toHaveValue("Ancien nom");

    await button(page).click();
    await expect(page.getByLabel("Adresse du siège")).toHaveValue("12 rue des Oliviers\nBât. B\n13100 Aix-en-Provence");
    await expect(page.getByLabel("Raison sociale")).toHaveValue("Mas des Oliviers SARL");
    // Pas enregistré tant qu'on ne valide pas.
    const row = async () => (await pool.query("SELECT legal_name, legal_address FROM tenants WHERE id = $1", [ctx.tenantId])).rows[0];
    expect(await row()).toEqual({ legal_name: "Ancien nom", legal_address: "Ancienne adresse" });

    await page.getByRole("button", { name: "Valider la facturation" }).click();
    await expect(page.getByText("Facturation enregistrée.")).toBeVisible();
    expect((await row()).legal_address).toBe("12 rue des Oliviers\nBât. B\n13100 Aix-en-Provence");
  });

  test("adresse seule : seule l'adresse est reprise, la raison sociale est intacte", async ({ page }) => {
    stripe.accountIdentity[ACCOUNT] = { address: { line1: "1 rue X", postal_code: "84220", city: "Gordes" } };
    await open(page);
    await expect(page.getByTestId("stripe-identity-name")).toHaveCount(0);
    await button(page).click();
    await expect(page.getByLabel("Adresse du siège")).toHaveValue("1 rue X\n84220 Gordes");
    await expect(page.getByLabel("Raison sociale")).toHaveValue("Ancien nom");
  });

  test("identité vide : pas de bouton, pas de message", async ({ page }) => {
    stripe.accountIdentity[ACCOUNT] = { registered_name: "  ", address: {} };
    await open(page);
    await expect(button(page)).toHaveCount(0);
    await expect(page.getByTestId("stripe-identity")).toHaveCount(0);
  });

  test("Stripe en erreur 500 : la page s'affiche, sans bouton ni erreur", async ({ page }) => {
    stripe.accountIdentity[ACCOUNT] = { registered_name: "Mas SARL" };
    stripe.retrieveError = 500;
    await open(page);
    await expect(button(page)).toHaveCount(0);
    await expect(page.getByLabel("Adresse du siège")).toHaveValue("Ancienne adresse");
    await expect(page.getByText(/stripe/i).filter({ hasText: /erreur|indisponible/i })).toHaveCount(0);
  });

  test("tenant sans compte Stripe : pas d'appel, pas de bouton", async ({ page }) => {
    await pool.query("UPDATE tenants SET stripe_account_id = NULL WHERE id = $1", [ctx.tenantId]);
    stripe.accountIdentity[ACCOUNT] = { registered_name: "Mas SARL" };
    await open(page);
    await expect(button(page)).toHaveCount(0);
    expect(stripe.accountRetrieves).toHaveLength(0);
  });

  test("XSS : nom et adresse Stripe affichés et pré-remplis comme du texte", async ({ page }) => {
    const evil = "<script>alert(1)</script>";
    stripe.accountIdentity[ACCOUNT] = { registered_name: evil, address: { line1: "<img src=x onerror=alert(2)>", city: "Gordes" } };
    let dialogs = 0;
    page.on("dialog", (d) => {
      dialogs++;
      void d.dismiss();
    });
    await open(page);
    await expect(page.getByTestId("stripe-identity-name")).toHaveText(evil);
    await expect(page.getByTestId("stripe-identity").locator("img")).toHaveCount(0);
    await button(page).click();
    await expect(page.getByLabel("Raison sociale")).toHaveValue(evil);
    await expect(page.getByLabel("Adresse du siège")).toHaveValue("<img src=x onerror=alert(2)>\nGordes");
    expect(dialogs).toBe(0);
  });
});
