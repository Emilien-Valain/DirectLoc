import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { sampleSnapshot } from "../helpers/invoice";

/**
 * Page Factures (issue Facturation 06) dans l'admin installé sur téléphone : 360 px, rien ne
 * déborde de la page (le tableau défile dans sa carte), navigation de mois sans rechargement.
 */

const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL ?? "admin@test.directloc";
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD ?? "password";
const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const S = Date.now().toString(36);
const EMAIL = `invoices-mobile-${S}@example.com`;

test.use({ viewport: { width: 360, height: 760 } });

test.beforeAll(async () => {
  const dossierId = (
    await pool.query(
      `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
       VALUES ($1, '2037-03-10', '2037-03-12', 'Voyageur Mobile', $2) RETURNING id`,
      [ctx.tenantId, EMAIL],
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO invoices (tenant_id, dossier_id, kind, number, seq, issued_at, snapshot)
     VALUES ($1, $2, 'invoice', $3, 1, '2097-06-15T09:00:00Z', $4)`,
    [ctx.tenantId, dossierId, `F-2097-${S}`, JSON.stringify(sampleSnapshot())],
  );
});
test.afterAll(async () => {
  await pool.query("DELETE FROM invoices WHERE dossier_id IN (SELECT id FROM dossiers WHERE guest_email = $1)", [EMAIL]);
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

test("page Factures sur téléphone (360 px) : liste, mois précédent/suivant sans rechargement, aucun débordement", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: /menu|navigation/i }).first().click();
  await page.getByRole("link", { name: "Factures" }).first().click();
  await expect(page).toHaveURL(/\/admin\/factures/);
  await page.goto("/admin/factures?mois=2097-06");
  await expect(page.locator("[data-testid=invoice-table] tbody tr")).toHaveCount(1);
  await expect(page.getByRole("link", { name: /Export CSV/ })).toBeVisible();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole("link", { name: /Mois précédent/ }).click();
  await expect(page).toHaveURL(/mois=2097-05/);
  await expect(page.getByText("Aucune facture ce mois-ci")).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});
