import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";

/**
 * Fiche Dossier (destinataire de la facture, issue Facturation 02) dans l'admin installé sur
 * téléphone : 360 px, noms longs sans débordement, enregistrement sans rechargement
 * (jamais page.reload()).
 */

const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL ?? "admin@test.directloc";
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD ?? "password";

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const EMAIL = `dossier-billing-mobile-${Date.now().toString(36)}@example.com`;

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

test("fiche Dossier sur téléphone (360 px) : facturer une société au nom très long, sans défilement horizontal ni rechargement", async ({ page }) => {
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
     VALUES ($1, '2037-05-04', '2037-05-06', 'Voyageur Pro', $2) RETURNING id`,
    [ctx.tenantId, EMAIL],
  );
  const dossierId = rows[0].id as string;
  await pool.query(
    `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
     VALUES ($1, $2, $3, '2037-05-04', '2037-05-06', '200.00', 'confirmed', 'Voyageur Pro', $4, 2, 'manual')`,
    [ctx.tenantId, dossierId, ctx.apiRoomId, EMAIL],
  );

  await login(page);
  await page.goto(`/admin/dossiers/${dossierId}`);
  await page.waitForLoadState("networkidle");
  const panel = page.getByTestId("dossier-billing");
  await panel.locator("summary").click();
  await panel.getByLabel("Facture au nom d'une société").check();
  const company = "Société Anonyme des Établissements Martin-Dupont-Lefebvre et Associés Internationaux";
  await panel.getByLabel(/Raison sociale/).fill(company);
  await panel.getByLabel(/Adresse de la société/).fill("Zone industrielle de la Grande Plaine\nBâtiment C, 3e étage\n69003 Lyon");
  await panel.getByLabel(/N° de TVA/).fill("FR12345678901");

  // Cibles tactiles confortables, rien ne déborde.
  const submit = panel.getByRole("button", { name: "Enregistrer" });
  expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  const checkbox = await panel.getByLabel("Facture au nom d'une société").boundingBox();
  expect(checkbox).not.toBeNull();
  await submit.click();

  await expect(page).toHaveURL(/facturation=1$/);
  await expect(page.locator("[data-billing-to]")).toHaveText(company);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const { rows: saved } = await pool.query("SELECT billing_company, billing_vat_number FROM dossiers WHERE id = $1", [dossierId]);
  expect(saved[0]).toEqual({ billing_company: company, billing_vat_number: "FR12345678901" });

  // Geste Retour puis avance : la fiche reste cohérente sans rechargement.
  await page.goBack();
  await page.goForward();
  await expect(page.locator("[data-billing-to]")).toHaveText(company);
});
