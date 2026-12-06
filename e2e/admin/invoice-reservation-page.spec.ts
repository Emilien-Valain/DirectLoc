import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { confirmDialog } from "../helpers/confirm";
import { startSmtpSink } from "../helpers/smtp-sink";

/**
 * Spécification : Tests de non-régression > Facturation > Facturation depuis la fiche Réservation
 * Issue `.scratch/facturation/issues/04-emission-envoi.md`, ADR-0014.
 *
 * Réservation d'un Dossier d'une chambre : mêmes cartes Facturation / Facture que la fiche Dossier
 * (destinataire, « Émettre maintenant », Télécharger). Dossier de plusieurs chambres : simple lien vers
 * la fiche Dossier. Infos vendeur sauvegardées puis restaurées ; tout ce qui est créé est supprimé.
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string; rivalTenantId: string; rivalRoomId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const EMAIL = `voyageur@invres-${Date.now().toString(36)}.example`;
const COLUMNS = ["legal_name", "siret", "legal_address", "vat_regime", "vat_number", "invoicing_enabled"] as const;
let saved: Record<string, unknown>;

async function setSeller(complete = true) {
  await pool.query(
    "UPDATE tenants SET legal_name = 'Mas Réservation SARL', siret = '12345678900012', legal_address = $2, vat_regime = 'franchise', vat_number = NULL, invoicing_enabled = true WHERE id = $1",
    [ctx.tenantId, complete ? "1 rue des Oliviers\n84220 Gordes" : null],
  );
}

async function insertDossier(rooms: string[], tenantId = ctx.tenantId) {
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
     VALUES ($1, '2037-06-01', '2037-06-03', 'Voyageur Fiche', $2) RETURNING id`,
    [tenantId, EMAIL],
  );
  const dossierId = rows[0].id as string;
  const bookingIds: string[] = [];
  for (const roomId of rooms) {
    const b = await pool.query(
      `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
       VALUES ($1, $2, $3, '2037-06-01', '2037-06-03', '200.00', 'confirmed', 'Voyageur Fiche', $4, 2, 'manual') RETURNING id`,
      [tenantId, dossierId, roomId, EMAIL],
    );
    bookingIds.push(b.rows[0].id as string);
  }
  return { dossierId, bookingIds };
}

async function cleanup() {
  await pool.query("DELETE FROM invoices WHERE dossier_id IN (SELECT id FROM dossiers WHERE guest_email = $1)", [EMAIL]);
  await pool.query("DELETE FROM invoice_counters WHERE tenant_id = $1", [ctx.tenantId]);
  await pool.query("DELETE FROM bookings WHERE guest_email = $1", [EMAIL]);
  await pool.query("DELETE FROM dossiers WHERE guest_email = $1", [EMAIL]);
  await deleteOrphanDossiers(pool);
}

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  saved = (await pool.query(`SELECT ${COLUMNS.join(", ")} FROM tenants WHERE id = $1`, [ctx.tenantId])).rows[0];
  await cleanup();
});
test.afterEach(async () => {
  await cleanup();
  await pool.query(`UPDATE tenants SET ${COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [
    ctx.tenantId,
    ...COLUMNS.map((c) => saved[c]),
  ]);
});
test.afterAll(async () => {
  await cleanup();
  await pool.end();
});

test.describe("Fiche Réservation — facturation", () => {
  test("une chambre : « Émettre maintenant » depuis la fiche Réservation (Retour = rien), numéro, Télécharger = PDF, plus de bouton", async ({ page }) => {
    await setSeller();
    const { dossierId, bookingIds } = await insertDossier([ctx.apiRoomId]);
    await page.goto(`/admin/reservations/${bookingIds[0]}`);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("[data-invoicing-link]")).toHaveCount(0);
    await page.locator("[data-invoice-issue]").click();
    await page.locator("dialog[open]").getByRole("button", { name: "Retour" }).click();
    expect((await pool.query("SELECT 1 FROM invoices WHERE dossier_id = $1", [dossierId])).rowCount).toBe(0);

    await page.locator("[data-invoice-issue]").click();
    await confirmDialog(page);
    await expect(page.locator("[data-invoice-number]")).toBeVisible();
    await expect(page.locator("[data-invoice-issue]")).toHaveCount(0);
    const { rows } = await pool.query("SELECT id, number FROM invoices WHERE dossier_id = $1", [dossierId]);
    expect(rows).toHaveLength(1);
    await expect(page.locator("[data-invoice-number]")).toHaveText(rows[0].number);
    await expect(page.locator("[data-invoice-download]")).toHaveAttribute("href", `/api/admin/invoices/${rows[0].id}/pdf`);
    expect((await page.request.get(`/api/admin/invoices/${rows[0].id}/pdf`)).status()).toBe(200);
    // Facture émise : destinataire verrouillé, et la fiche Dossier montre la même facture.
    await expect(page.locator("[data-billing-locked]")).toBeVisible();
    await page.goto(`/admin/dossiers/${dossierId}`);
    await expect(page.locator("[data-invoice-number]")).toHaveText(rows[0].number);
  });

  test("une chambre : destinataire société enregistré depuis la fiche Réservation → on y reste, bandeau, texte échappé", async ({ page }) => {
    await setSeller();
    const { bookingIds } = await insertDossier([ctx.apiRoomId]);
    await page.goto(`/admin/reservations/${bookingIds[0]}`);
    await page.waitForLoadState("networkidle");
    const panel = page.getByTestId("dossier-billing");
    await panel.locator("summary").click();
    await panel.locator('input[name="invoiceAsCompany"]').check();
    await panel.locator('[name="billingCompany"]').fill("Société <b>Cliente</b> SAS");
    await panel.locator('[name="billingAddress"]').fill("5 avenue de la Gare\n75010 Paris");
    await panel.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${bookingIds[0]}\\?facturation=1`));
    await expect(page.locator("[data-billing-flash]")).toBeVisible();
    await expect(page.locator("[data-billing-to]")).toHaveText("Société <b>Cliente</b> SAS");
  });

  test("une chambre, infos vendeur incomplètes : message d'inéligibilité, aucun bouton d'émission", async ({ page }) => {
    await setSeller(false);
    const { bookingIds } = await insertDossier([ctx.apiRoomId]);
    await page.goto(`/admin/reservations/${bookingIds[0]}`);
    await expect(page.locator("[data-invoice-blocked]")).toHaveAttribute("data-invoice-blocked", "incomplete");
    await expect(page.locator("[data-invoice-issue]")).toHaveCount(0);
  });

  test("Dossier de plusieurs chambres : encart « Facturation : sur la fiche du Dossier » avec lien, sans cartes ni bouton d'émission", async ({ page }) => {
    await setSeller();
    const { dossierId, bookingIds } = await insertDossier([ctx.apiRoomId, ctx.apiRoomId]);
    await page.goto(`/admin/reservations/${bookingIds[0]}`);
    const link = page.locator("[data-invoicing-link]");
    await expect(link).toContainText("Facturation");
    await expect(link).toHaveAttribute("href", `/admin/dossiers/${dossierId}`);
    await expect(page.locator("[data-invoice-issue]")).toHaveCount(0);
    await expect(page.getByTestId("dossier-billing")).toHaveCount(0);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/admin/dossiers/${dossierId}$`));
    await expect(page.locator("[data-invoice-issue]")).toBeVisible();
  });

  test("réservation d'un autre tenant, UUID inconnu ou mal formé : 404, aucune fuite", async ({ page }) => {
    const rival = await insertDossier([ctx.rivalRoomId], ctx.rivalTenantId);
    for (const id of [rival.bookingIds[0], "00000000-0000-4000-8000-000000000000", "pas-un-uuid"]) {
      const res = await page.goto(`/admin/reservations/${id}`);
      expect(res?.status()).toBe(404);
    }
  });

  test("une chambre : « Émettre maintenant » depuis la fiche Réservation envoie la facture (case cochée) ; décochée → aucun email ; on reste sur la fiche Réservation", async ({ page }) => {
    await setSeller();
    const sink = await startSmtpSink();
    try {
      const a = await insertDossier([ctx.apiRoomId]);
      await page.goto(`/admin/reservations/${a.bookingIds[0]}`);
      await page.waitForLoadState("networkidle");
      await page.locator("[data-invoice-issue]").click();
      await expect(page.locator("dialog[open] [data-issue-send]")).toBeChecked();
      await confirmDialog(page);
      await expect(page.locator("[data-invoice-flash]")).toContainText("envoyée");
      await expect(page).toHaveURL(new RegExp(`/admin/reservations/${a.bookingIds[0]}`));
      await new Promise((r) => setTimeout(r, 1200));
      expect(sink.mails.filter((m) => m.to.includes(EMAIL))).toHaveLength(1);
      expect(sink.mails[0].raw).toMatch(/filename="?facture-F-\d{4}-\d{4}\.pdf/);

      await cleanup();
      const b = await insertDossier([ctx.apiRoomId]);
      await page.goto(`/admin/reservations/${b.bookingIds[0]}`);
      await page.waitForLoadState("networkidle");
      await page.locator("[data-invoice-issue]").click();
      await page.locator("dialog[open] [data-issue-send]").uncheck();
      await confirmDialog(page);
      await expect(page.locator("[data-invoice-number]")).toBeVisible();
      await new Promise((r) => setTimeout(r, 1200));
      expect(sink.mails.filter((m) => m.to.includes(EMAIL))).toHaveLength(1);
    } finally {
      await sink.stop();
    }
  });

  test("une chambre : SMTP en panne → facture émise, bandeau d'avertissement sur la fiche Réservation", async ({ page }) => {
    await setSeller();
    const { dossierId, bookingIds } = await insertDossier([ctx.apiRoomId]);
    await page.goto(`/admin/reservations/${bookingIds[0]}`);
    await page.waitForLoadState("networkidle");
    await page.locator("[data-invoice-issue]").click();
    await confirmDialog(page);
    await expect(page.locator("[data-invoice-flash]")).toContainText("l'email n'a pas pu partir");
    expect((await pool.query("SELECT 1 FROM invoices WHERE dossier_id = $1", [dossierId])).rowCount).toBe(1);
  });
});
