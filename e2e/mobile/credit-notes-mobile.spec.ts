import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";

/**
 * Fiche Dossier : émettre un avoir puis annuler la facture (issue Facturation 05) dans l'admin
 * installé sur téléphone : 360 px, dialogs tactiles, sans rechargement (jamais page.reload()), rien ne déborde.
 */

const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL ?? "admin@test.directloc";
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD ?? "password";
const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const EMAIL = `credit-mobile-${Date.now().toString(36)}@example.com`;
const COLUMNS = ["legal_name", "siret", "legal_address", "vat_regime", "vat_number", "invoicing_enabled"] as const;
let saved: Record<string, unknown>;

test.use({ viewport: { width: 360, height: 760 } });

test.beforeAll(async () => {
  saved = (await pool.query(`SELECT ${COLUMNS.join(", ")} FROM tenants WHERE id = $1`, [ctx.tenantId])).rows[0];
  await pool.query(
    "UPDATE tenants SET legal_name = 'Mas Mobile SARL', siret = '12345678900012', legal_address = '1 rue des Oliviers', vat_regime = 'franchise', vat_number = NULL, invoicing_enabled = true WHERE id = $1",
    [ctx.tenantId],
  );
});
test.afterAll(async () => {
  await pool.query("DELETE FROM invoices WHERE dossier_id IN (SELECT id FROM dossiers WHERE guest_email = $1)", [EMAIL]);
  await pool.query("DELETE FROM invoice_counters WHERE tenant_id = $1", [ctx.tenantId]);
  await pool.query("DELETE FROM bookings WHERE guest_email = $1", [EMAIL]);
  await pool.query("DELETE FROM dossiers WHERE guest_email = $1", [EMAIL]);
  await deleteOrphanDossiers(pool);
  await pool.query(`UPDATE tenants SET ${COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [
    ctx.tenantId,
    ...COLUMNS.map((c) => saved[c]),
  ]);
  await pool.end();
});

async function login(page: Page) {
  await page.goto("/login");
  await page.fill('[name="email"]', ADMIN_EMAIL);
  await page.fill('[name="password"]', ADMIN_PASSWORD);
  await page.click('[type="submit"]');
  await expect(page).toHaveURL(/\/admin$/);
}

test("fiche Dossier sur téléphone (360 px) : avoir manuel puis « Annuler la facture », listés sans rechargement ni débordement", async ({ page }) => {
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
     VALUES ($1, '2037-05-04', '2037-05-06', 'Voyageur Avoir', $2) RETURNING id`,
    [ctx.tenantId, EMAIL],
  );
  const dossierId = rows[0].id as string;
  await pool.query(
    `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
     VALUES ($1, $2, $3, '2037-05-04', '2037-05-06', '200.00', 'confirmed', 'Voyageur Avoir', $4, 2, 'manual')`,
    [ctx.tenantId, dossierId, ctx.apiRoomId, EMAIL],
  );

  await login(page);
  await page.goto(`/admin/dossiers/${dossierId}`);
  await page.waitForLoadState("networkidle");
  await page.locator("button:has([data-invoice-issue])").click();
  await page.locator("dialog[open] [data-confirm]").click();
  await expect(page.locator("[data-invoice-number]")).toBeVisible();

  const credit = page.locator("button:has([data-credit-open])");
  expect((await credit.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await credit.click();
  const dialog = page.locator("dialog[open]");
  expect((await dialog.boundingBox())!.width).toBeLessThanOrEqual(360);
  await dialog.locator('input[name="amount"]').fill("25,50");
  await dialog.locator('textarea[name="reason"]').fill("Geste commercial");
  await dialog.locator("[data-confirm]").click();
  await expect(page.locator('[data-invoice-kind="credit_note"]')).toHaveCount(1);
  await expect(page.locator("[data-invoice-remaining]")).toHaveText(/^174,50\s€$/);

  await page.locator("button:has([data-invoice-cancel])").click();
  await page.locator("dialog[open] [data-confirm]").click();
  await expect(page.locator("[data-invoice-cancelled]")).toBeVisible();
  await expect(page.locator('[data-invoice-kind="credit_note"]')).toHaveCount(2);
  await expect(page.locator("button:has([data-invoice-issue])")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
