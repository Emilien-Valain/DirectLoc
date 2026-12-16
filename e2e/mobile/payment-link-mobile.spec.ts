import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";

/**
 * Lien de paiement depuis l'admin installé sur téléphone (360 px) : « Copier le lien » utilisable
 * au pouce, le lien affiché sans débordement (à copier à la main si le presse-papiers est refusé),
 * jamais de page.reload().
 */

const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL ?? "admin@test.directloc";
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD ?? "password";

const ctx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8")) as {
  tenantId: string;
  apiRoomId: string;
};

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const EMAIL = `lien-mobile-${Date.now().toString(36)}@example.com`;

test.use({ viewport: { width: 360, height: 760 } });

test.afterAll(async () => {
  await pool.query("DELETE FROM bookings WHERE guest_email = $1", [EMAIL]);
  await pool.query("DELETE FROM dossiers WHERE guest_email = $1", [EMAIL]);
  await deleteOrphanDossiers(pool);
  await pool.end();
});

async function login(page: Page) {
  await page.goto("/login");
  await page.fill('[name="email"]', ADMIN_EMAIL);
  await page.fill('[name="password"]', ADMIN_PASSWORD);
  await page.click('[type="submit"]');
  await expect(page).toHaveURL(/\/admin$/);
}

test("réservation saisie sur téléphone : « Copier le lien » au pouce, lien affiché sans débordement", async ({ page }) => {
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
     VALUES ($1, '2037-06-04', '2037-06-06', 'Voyageur Mobile', $2) RETURNING id`,
    [ctx.tenantId, EMAIL],
  );
  const dossierId = rows[0].id as string;
  const { rows: b } = await pool.query(
    `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
     VALUES ($1, $2, $3, '2037-06-04', '2037-06-06', '200.00', 'confirmed', 'Voyageur Mobile', $4, 2, 'manual') RETURNING id`,
    [ctx.tenantId, dossierId, ctx.apiRoomId, EMAIL],
  );

  await login(page);
  await page.goto(`/admin/reservations/${b[0].id}`);
  await page.waitForLoadState("networkidle");
  const copy = page.locator("[data-payment-link-copy]");
  await copy.scrollIntoViewIfNeeded();
  expect((await copy.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await copy.click();

  const url = page.locator("[data-payment-link-url]");
  await expect(url).toHaveValue(/\/payer\/[A-Za-z0-9_-]{43}$/);
  const { rows: d } = await pool.query("SELECT payment_link_token FROM dossiers WHERE id = $1", [dossierId]);
  expect(await url.inputValue()).toMatch(new RegExp(`/payer/${d[0].payment_link_token}$`));
  // Le partage marque le lien comme envoyé, sans rechargement.
  await expect(page.locator("[data-payment-link-badge]")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
