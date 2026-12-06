import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { startFakeStripe, type FakeStripe } from "../helpers/fake-stripe";
import { startSmtpSink } from "../helpers/smtp-sink";
import { sampleSnapshot } from "../helpers/invoice";

/**
 * Spécification : Tests de non-régression > Admin > Remboursements (fiche Réservation) et Page Factures (lien Dossier)
 * Issues `.scratch/remboursements-litiges/issues/02-refunds.md` et `.scratch/facturation/issues/06-page-factures.md`.
 *
 * Règle ADR-0012 : un Dossier d'UNE chambre n'a jamais sa fiche Dossier affichée dans l'interface ; la fiche
 * Réservation est la vue complète (bouton « Rembourser » compris). Le lien « Dossier » de la page Factures mène
 * donc à la fiche Réservation pour une chambre (annulées comprises dans le compte), à la fiche Dossier dès 2.
 *
 * Données : chambres dédiées, factures en mai 2098, tout supprimé en afterEach/afterAll.
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const S = Date.now().toString(36);
const EMAIL = `resa-refund-${S}@example.com`;
let roomA: string;
let roomB: string;
let stripe: FakeStripe;
let sink: Awaited<ReturnType<typeof startSmtpSink>>;
let seq = 900000 + (Date.now() % 90000);

async function insertRoom(name: string, slug: string) {
  const { rows } = await pool.query(
    `INSERT INTO rooms (tenant_id, property_id, name, slug, price_per_night, capacity)
     SELECT tenant_id, property_id, $2, $3, '100.00', 4 FROM rooms WHERE id = $1 RETURNING id`,
    [ctx.apiRoomId, name, slug],
  );
  return rows[0].id as string;
}

async function insertDossier(
  rooms: { roomId: string; total: string; status?: string }[],
  opts: { paid?: string; offline?: boolean; noIntent?: boolean; level?: string | null } = {},
) {
  const name = `Voyageur ResaRemb ${S}`;
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email, cancellation_level)
     VALUES ($1, '2036-06-10', '2036-06-13', $2, $3, $4) RETURNING id`,
    [ctx.tenantId, name, EMAIL, opts.level ?? null],
  );
  const dossierId = rows[0].id as string;
  const bookingIds: string[] = [];
  for (const r of rooms) {
    const res = await pool.query(
      `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source, paid_at, created_at)
       VALUES ($1, $2, $3, '2036-06-10', '2036-06-13', $4, $5, $6, $7, 2, $8, $9, now() + ($10 || ' milliseconds')::interval) RETURNING id`,
      [ctx.tenantId, dossierId, r.roomId, r.total, r.status ?? "confirmed", name, EMAIL, opts.offline ? "manual" : "direct", opts.offline ? new Date() : null, String(bookingIds.length)],
    );
    bookingIds.push(res.rows[0].id);
  }
  if (opts.paid) {
    await pool.query(
      `INSERT INTO payments (tenant_id, dossier_id, stripe_session_id, stripe_payment_id, amount, currency, status)
       VALUES ($1, $2, $3, $4, $5, 'eur', 'paid')`,
      [ctx.tenantId, dossierId, `cs_test_resaremb_${S}_${Math.random()}`, opts.noIntent ? null : `pi_test_resaremb_${dossierId}`, opts.paid],
    );
  }
  return { dossierId, bookingIds };
}

async function insertInvoice(dossierId: string) {
  seq += 1;
  await pool.query(
    `INSERT INTO invoices (tenant_id, dossier_id, kind, number, seq, issued_at, snapshot, demo)
     VALUES ($1, $2, 'invoice', $3, $4, '2098-05-10T10:00:00Z', $5, false)`,
    [ctx.tenantId, dossierId, `F-2098-${S}-${seq}`, seq, JSON.stringify(sampleSnapshot())],
  );
  return `F-2098-${S}-${seq}`;
}

const refundsOf = async (dossierId: string) =>
  (await pool.query("SELECT amount, status FROM refunds WHERE dossier_id = $1 ORDER BY created_at", [dossierId])).rows;
const stripeCalls = (dossierId: string) => stripe.refunds.filter((x) => x.params["metadata[dossierId]"] === dossierId);

const refundDialog = (page: Page) => page.locator("dialog[data-refund-dialog][open]");
async function openRefund(page: Page) {
  await page.locator("[data-refund-open]").click();
  await expect(refundDialog(page)).toBeVisible();
  return refundDialog(page);
}

async function cleanup() {
  const { rows } = await pool.query("SELECT DISTINCT dossier_id FROM bookings WHERE guest_email = $1", [EMAIL]);
  const ids = rows.map((r) => r.dossier_id as string);
  await pool.query("DELETE FROM invoices WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM disputes WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM refunds WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM payments WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM bookings WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM dossiers WHERE id = ANY($1::uuid[]) OR guest_email = $2", [ids, EMAIL]);
  await deleteOrphanDossiers(pool);
}

test.describe("Admin — Rembourser depuis la fiche Réservation, lien Factures", () => {
  test.beforeAll(async () => {
    roomA = await insertRoom(`RR A ${S}`, `rr-a-${S}`);
    roomB = await insertRoom(`RR B ${S}`, `rr-b-${S}`);
    stripe = await startFakeStripe();
    sink = await startSmtpSink();
  });
  test.beforeEach(() => {
    sink.mails.length = 0;
    stripe.refundError = null;
    stripe.refundStatus = "succeeded";
  });
  test.afterEach(cleanup);
  test.afterAll(async () => {
    await cleanup();
    await pool.query("DELETE FROM rooms WHERE id = ANY($1::uuid[])", [[roomA, roomB]]);
    const left = await pool.query("SELECT count(*)::int AS n FROM dossiers WHERE guest_email = $1", [EMAIL]);
    expect(left.rows[0].n).toBe(0);
    await stripe.close();
    await sink.stop();
    await pool.end();
  });

  test("une chambre payée en ligne : Rembourser sur la fiche Réservation, retour sur la fiche Réservation avec bannière", async ({ page }) => {
    const { dossierId, bookingIds } = await insertDossier([{ roomId: roomA, total: "240.00" }], { paid: "240.00" });
    await page.goto(`/admin/reservations/${bookingIds[0]}`);
    const dialog = await openRefund(page);
    await expect(dialog.locator("[data-refund-cap]")).toHaveText(/Au plus 240\s€\./);
    await dialog.locator('input[name="amount"]').fill("40,50");
    await dialog.locator('textarea[name="reason"]').fill("geste commercial");
    await dialog.locator("[data-refund-submit]").click();

    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${bookingIds[0]}\\?rembourse=1$`));
    await expect(page.locator("[data-refund-banner]")).toContainText(/Remboursement de 40,50\s€ effectué/);
    expect(await refundsOf(dossierId)).toEqual([{ amount: "40.50", status: "succeeded" }]);
    expect(stripeCalls(dossierId)).toHaveLength(1);

    // Le plafond baisse ; tout rembourser retire le bouton.
    const again = await openRefund(page);
    await expect(again.locator("[data-refund-cap]")).toHaveText(/Au plus 199,50\s€\./);
    await again.locator('[data-refund-shortcut="Tout le restant"]').click();
    await again.locator("[data-refund-submit]").click();
    await expect(page.locator("[data-refund-banner]")).toContainText(/Remboursement de 199,50\s€ effectué/);
    await expect(page.locator("[data-refund-open]")).toHaveCount(0);
    await expect(page.getByText("Paiement entièrement remboursé.")).toBeVisible();
    expect((await refundsOf(dossierId)).map((r) => r.amount)).toEqual(["40.50", "199.50"]);
  });

  test("montant > remboursable, 0, texte : refusés (UI et requête forgée), rien chez Stripe ; motif XSS échappé", async ({ page }) => {
    const { dossierId, bookingIds } = await insertDossier([{ roomId: roomA, total: "100.00" }], { paid: "100.00" });
    let alerted = false;
    page.on("dialog", (d) => {
      alerted = true;
      void d.dismiss();
    });
    await page.goto(`/admin/reservations/${bookingIds[0]}`);
    const dialog = await openRefund(page);
    const amount = dialog.locator('input[name="amount"]');
    const submit = dialog.locator("[data-refund-submit]");
    await dialog.locator('textarea[name="reason"]').fill("<script>alert(1)</script>");
    await amount.fill("100,01");
    await expect(dialog.locator("[data-refund-cap]")).toHaveText(/C'est plus que ce qui reste remboursable : 100\s€ au plus\./);
    await expect(submit).toBeDisabled();
    for (const bad of ["0", "-5", "abc"]) {
      await amount.fill(bad);
      await expect(submit).toBeDisabled();
    }
    // Requête forgée : le serveur refuse aussi.
    await amount.fill("100,01");
    await submit.evaluate((b) => b.removeAttribute("disabled"));
    await submit.click();
    await expect(dialog.getByRole("alert")).toHaveText(/Le montant dépasse ce qui reste remboursable/);
    expect(await refundsOf(dossierId)).toHaveLength(0);
    expect(stripeCalls(dossierId)).toHaveLength(0);
    expect(alerted).toBe(false);
  });

  test("litige ouvert : bouton désactivé « Litige en cours »", async ({ page }) => {
    const { dossierId, bookingIds } = await insertDossier([{ roomId: roomA, total: "100.00" }], { paid: "100.00" });
    const pay = (await pool.query("SELECT id FROM payments WHERE dossier_id = $1", [dossierId])).rows[0].id;
    await pool.query(
      `INSERT INTO disputes (tenant_id, dossier_id, payment_id, stripe_dispute_id, amount, reason, status) VALUES ($1, $2, $3, $4, '10.00', 'general', 'needs_response')`,
      [ctx.tenantId, dossierId, pay, `dp_resaremb_${S}`],
    );
    await page.goto(`/admin/reservations/${bookingIds[0]}`);
    await expect(page.locator("[data-refund-open]")).toBeDisabled();
    await expect(page.locator("[data-refund-actions]")).toContainText("Litige en cours");
  });

  test("paiement hors ligne, sans payment_intent, non payé : pas de bouton Rembourser", async ({ page }) => {
    const offline = await insertDossier([{ roomId: roomA, total: "100.00" }], { offline: true });
    await page.goto(`/admin/reservations/${offline.bookingIds[0]}`);
    await expect(page.locator("[data-refund-actions]")).toHaveCount(0);
    await expect(page.locator("[data-refund-open]")).toHaveCount(0);
    await cleanup();

    const noIntent = await insertDossier([{ roomId: roomA, total: "100.00" }], { paid: "100.00", noIntent: true });
    await page.goto(`/admin/reservations/${noIntent.bookingIds[0]}`);
    await expect(page.locator("[data-refund-open]")).toHaveCount(0);
    await expect(page.getByText("Sans référence Stripe")).toBeVisible();
  });

  test("Dossier de 2 chambres : pas de bouton sur la fiche Réservation (lien vers le Dossier), bouton sur la fiche Dossier", async ({ page }) => {
    const { dossierId, bookingIds } = await insertDossier(
      [{ roomId: roomA, total: "100.00" }, { roomId: roomB, total: "100.00" }],
      { paid: "200.00" },
    );
    await page.goto(`/admin/reservations/${bookingIds[0]}`);
    await expect(page.locator("[data-refund-open]")).toHaveCount(0);
    await page.goto(`/admin/dossiers/${dossierId}`);
    await expect(page.locator("[data-refund-open]")).toBeVisible();
  });

  test("Factures : une chambre → lien vers la fiche Réservation ; deux chambres → fiche Dossier ; chambre annulée comptée ; sans réservation → Dossier", async ({ page }) => {
    const one = await insertDossier([{ roomId: roomA, total: "100.00" }]);
    const two = await insertDossier([{ roomId: roomA, total: "100.00" }, { roomId: roomB, total: "100.00" }]);
    const oneCancelled = await insertDossier([
      { roomId: roomA, total: "100.00" },
      { roomId: roomB, total: "100.00", status: "cancelled" },
    ]);
    const nOne = await insertInvoice(one.dossierId);
    const nTwo = await insertInvoice(two.dossierId);
    const nCancelled = await insertInvoice(oneCancelled.dossierId);

    await page.goto("/admin/factures?mois=2098-05");
    const link = (n: string) => page.locator("tr", { hasText: n }).getByRole("link", { name: "Dossier", exact: true });
    await expect(link(nOne)).toHaveAttribute("href", `/admin/reservations/${one.bookingIds[0]}`);
    await expect(link(nTwo)).toHaveAttribute("href", `/admin/dossiers/${two.dossierId}`);
    // Une chambre annulée compte toujours dans la taille du Dossier (comme la liste des réservations).
    await expect(link(nCancelled)).toHaveAttribute("href", `/admin/dossiers/${oneCancelled.dossierId}`);

    await link(nOne).click();
    await expect(page).toHaveURL(new RegExp(`/admin/reservations/${one.bookingIds[0]}$`));
  });
});
