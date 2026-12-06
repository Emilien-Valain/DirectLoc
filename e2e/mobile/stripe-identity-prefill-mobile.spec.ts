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

test.use({ viewport: { width: 360, height: 760 } });

test("« Reprendre depuis Stripe » sur téléphone : bouton ≥ 44 px, pré-remplissage, rien ne déborde", async ({ page }) => {
  test.setTimeout(60000);
  stripe.accountIdentity[ACCOUNT] = {
    registered_name: "Mas des Oliviers SARL",
    address: { line1: "12 rue des Oliviers", postal_code: "13100", city: "Aix-en-Provence" },
  };
  await page.goto("/login");
  await page.fill('[name="email"]', process.env.TEST_ADMIN_EMAIL ?? "admin@test.directloc");
  await page.fill('[name="password"]', process.env.TEST_ADMIN_PASSWORD ?? "password");
  await page.click('[type="submit"]');
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/parametres");
  await page.getByRole("tab", { name: "Documents légaux" }).click();
  const btn = page.getByRole("button", { name: "Reprendre depuis Stripe" });
  await btn.scrollIntoViewIfNeeded();
  const box = (await btn.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  await btn.click();
  await expect(page.getByLabel("Adresse du siège")).toHaveValue("12 rue des Oliviers\n13100 Aix-en-Provence");
  await expect(page.getByLabel("Raison sociale")).toHaveValue("Mas des Oliviers SARL");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
