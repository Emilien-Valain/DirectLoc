import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { startSmtpSink } from "../helpers/smtp-sink";

/**
 * Fiche Dossier : émettre une facture (issue Facturation 04) dans l'admin installé sur téléphone :
 * 360 px, confirmation tactile, émission sans rechargement (jamais page.reload()), rien ne déborde.
 */

const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL ?? "admin@test.directloc";
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD ?? "password";
const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const EMAIL = `invoice-mobile-${Date.now().toString(36)}@example.com`;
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

test("fiche Dossier sur téléphone (360 px) : émettre la facture avec confirmation, sans rechargement ni débordement", async ({ page }) => {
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
  const issue = page.locator("button:has([data-invoice-issue])");
  expect((await issue.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await issue.click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  expect((await dialog.boundingBox())!.width).toBeLessThanOrEqual(360);
  await dialog.locator("[data-confirm]").click();

  await expect(page.locator("[data-invoice-number]")).toBeVisible();
  await expect(page.locator("[data-invoice-download]")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const { rows: inv } = await pool.query("SELECT number FROM invoices WHERE dossier_id = $1", [dossierId]);
  expect(inv).toHaveLength(1);
  await expect(page.locator("[data-invoice-number]")).toHaveText(inv[0].number);
});

test("fiche Réservation sur téléphone (360 px) : une chambre → émettre et télécharger ; plusieurs chambres → encart lien vers le Dossier", async ({ page }) => {
  const mk = async (rooms: number) => {
    const { rows } = await pool.query(
      `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
       VALUES ($1, '2037-05-04', '2037-05-06', 'Voyageur Pro', $2) RETURNING id`,
      [ctx.tenantId, EMAIL],
    );
    const bookingIds: string[] = [];
    for (let i = 0; i < rooms; i++) {
      const b = await pool.query(
        `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
         VALUES ($1, $2, $3, '2037-05-04', '2037-05-06', '200.00', 'confirmed', 'Voyageur Pro', $4, 2, 'manual') RETURNING id`,
        [ctx.tenantId, rows[0].id, ctx.apiRoomId, EMAIL],
      );
      bookingIds.push(b.rows[0].id as string);
    }
    return { dossierId: rows[0].id as string, bookingIds };
  };
  const single = await mk(1);
  await login(page);
  await page.goto(`/admin/reservations/${single.bookingIds[0]}`);
  await page.waitForLoadState("networkidle");
  const issue = page.locator("button:has([data-invoice-issue])");
  expect((await issue.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await issue.click();
  const dialog = page.locator("dialog[open]");
  expect((await dialog.boundingBox())!.width).toBeLessThanOrEqual(360);
  await dialog.locator("[data-confirm]").click();
  await expect(page.locator("[data-invoice-number]")).toBeVisible();
  await expect(page.locator("[data-invoice-download]")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  const multi = await mk(2);
  await page.goto(`/admin/reservations/${multi.bookingIds[0]}`);
  const link = page.locator("[data-invoicing-link]");
  await expect(link).toHaveAttribute("href", `/admin/dossiers/${multi.dossierId}`);
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.locator("[data-invoice-issue]")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("fiche Dossier sur téléphone (360 px) : « Émettre maintenant » envoie la facture (case cochée) ; décochée → aucun email ; sans email voyageur → pas de case", async ({ page }) => {
  const mk = async (email: string) => {
    const { rows } = await pool.query(
      `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
       VALUES ($1, '2037-05-04', '2037-05-06', 'Voyageur Pro', $2) RETURNING id`,
      [ctx.tenantId, EMAIL],
    );
    await pool.query(
      `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
       VALUES ($1, $2, $3, '2037-05-04', '2037-05-06', '200.00', 'confirmed', 'Voyageur Pro', $4, 2, 'manual')`,
      [ctx.tenantId, rows[0].id, ctx.apiRoomId, EMAIL],
    );
    if (!email) await pool.query("UPDATE dossiers SET guest_email = '' WHERE id = $1", [rows[0].id]);
    return rows[0].id as string;
  };
  const sink = await startSmtpSink();
  let noEmailId = "";
  try {
    await login(page);
    const open = async (id: string) => {
      await page.goto(`/admin/dossiers/${id}`);
      await page.waitForLoadState("networkidle");
      await page.locator("button:has([data-invoice-issue])").click();
      return page.locator("dialog[open]");
    };
    const wait = () => new Promise((r) => setTimeout(r, 1200));

    let dialog = await open(await mk(EMAIL));
    await expect(dialog.locator("[data-issue-send]")).toBeChecked();
    expect((await dialog.boundingBox())!.width).toBeLessThanOrEqual(360);
    await dialog.locator("[data-confirm]").click();
    await expect(page.locator("[data-invoice-flash]")).toContainText("envoyée");
    await wait();
    expect(sink.mails.filter((m) => m.to.includes(EMAIL))).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    dialog = await open(await mk(EMAIL));
    await dialog.locator("[data-issue-send]").uncheck();
    await dialog.locator("[data-confirm]").click();
    await expect(page.locator("[data-invoice-number]")).toBeVisible();
    await wait();
    expect(sink.mails.filter((m) => m.to.includes(EMAIL))).toHaveLength(1);

    noEmailId = await mk("");
    dialog = await open(noEmailId);
    await expect(dialog.locator("[data-issue-send]")).toHaveCount(0);
    await expect(dialog.locator("[data-issue-no-email]")).toBeVisible();
    await dialog.locator("[data-confirm]").click();
    await expect(page.locator("[data-invoice-number]")).toBeVisible();
  } finally {
    await sink.stop();
    // Ce Dossier a une adresse vide : le nettoyage par email ne le trouve pas.
    if (noEmailId) {
      await pool.query("DELETE FROM invoices WHERE dossier_id = $1", [noEmailId]);
      await pool.query("DELETE FROM bookings WHERE dossier_id = $1", [noEmailId]);
      await pool.query("DELETE FROM dossiers WHERE id = $1", [noEmailId]);
    }
  }
});
