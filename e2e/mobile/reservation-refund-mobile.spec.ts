import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { startFakeStripe, type FakeStripe } from "../helpers/fake-stripe";
import { startSmtpSink } from "../helpers/smtp-sink";
import { sampleSnapshot } from "../helpers/invoice";

/**
 * Admin installé sur téléphone (360 px, jamais page.reload()) : « Rembourser » sur la fiche Réservation
 * d'une chambre, et lien « Dossier » de la page Factures (une chambre → fiche Réservation, deux → fiche Dossier).
 */

const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL ?? "admin@test.directloc";
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD ?? "password";
const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const S = Date.now().toString(36);
const EMAIL = `resa-refund-mobile-${S}@example.com`;
let roomId: string;
let stripe: FakeStripe;

test.use({ viewport: { width: 360, height: 760 } });

let sink: Awaited<ReturnType<typeof startSmtpSink>>;

test.beforeAll(async () => {
  stripe = await startFakeStripe();
  sink = await startSmtpSink();
  roomId = (
    await pool.query(
      `INSERT INTO rooms (tenant_id, property_id, name, slug, price_per_night, capacity)
       SELECT tenant_id, property_id, $2, $3, '100.00', 4 FROM rooms WHERE id = $1 RETURNING id`,
      [ctx.apiRoomId, `Chambre RRM ${S}`, `rrm-${S}`],
    )
  ).rows[0].id;
});

test.afterAll(async () => {
  await stripe.close();
  await sink.stop();
  const { rows } = await pool.query("SELECT id FROM dossiers WHERE guest_email = $1", [EMAIL]);
  const ids = rows.map((r) => r.id);
  await pool.query("DELETE FROM invoices WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM refunds WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM payments WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM bookings WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM dossiers WHERE id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM rooms WHERE id = $1", [roomId]);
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

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function dossierWith(rooms: number, paid?: string) {
  const dossierId = (
    await pool.query(
      `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
       VALUES ($1, '2036-08-04', '2036-08-07', $2, $3) RETURNING id`,
      [ctx.tenantId, `Voyageur RRM ${S}`, EMAIL],
    )
  ).rows[0].id as string;
  const bookingIds: string[] = [];
  for (let i = 0; i < rooms; i++) {
    bookingIds.push(
      (
        await pool.query(
          `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source, created_at)
           VALUES ($1, $2, $3, '2036-08-04', '2036-08-07', '150.00', 'confirmed', $4, $5, 2, 'direct', now() + ($6 || ' milliseconds')::interval) RETURNING id`,
          [ctx.tenantId, dossierId, roomId, `Voyageur RRM ${S}`, EMAIL, String(i)],
        )
      ).rows[0].id as string,
    );
  }
  if (paid) {
    await pool.query(
      `INSERT INTO payments (tenant_id, dossier_id, stripe_session_id, stripe_payment_id, amount, currency, status)
       VALUES ($1, $2, $3, $4, $5, 'eur', 'paid')`,
      [ctx.tenantId, dossierId, `cs_test_rrm_${S}_${Math.random()}`, `pi_test_rrm_${dossierId}`, paid],
    );
  }
  return { dossierId, bookingIds };
}

test("téléphone 360 px : Rembourser sur la fiche Réservation d'une chambre, sans recharger, retour sur la fiche", async ({ page }) => {
  test.setTimeout(60000);
  const { dossierId, bookingIds } = await dossierWith(1, "150.00");
  await login(page);
  await page.goto(`/admin/reservations/${bookingIds[0]}`);
  const open = page.locator("[data-refund-open]");
  await open.scrollIntoViewIfNeeded();
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await open.click();
  const dialog = page.locator("dialog[data-refund-dialog][open]");
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await dialog.locator('input[name="amount"]').fill("200");
  await expect(dialog.locator("[data-refund-submit]")).toBeDisabled();
  await dialog.locator('input[name="amount"]').fill("45,50");
  const submit = dialog.locator("[data-refund-submit]");
  await submit.scrollIntoViewIfNeeded();
  await submit.click();
  await expect(page).toHaveURL(new RegExp(`/admin/reservations/${bookingIds[0]}\\?rembourse=1$`));
  await expect(page.locator("[data-refund-banner]")).toContainText(/Remboursement de 45,50\s€ effectué/);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(stripe.refunds.filter((r) => r.params["metadata[dossierId]"] === dossierId).map((r) => r.params.amount)).toEqual(["4550"]);
});

test("téléphone 360 px : page Factures, lien Dossier → fiche Réservation (une chambre) ou fiche Dossier (deux)", async ({ page }) => {
  const one = await dossierWith(1);
  const two = await dossierWith(2);
  const num = (n: number) => `F-2098-${S}-M${n}`;
  for (const [i, d] of [one, two].entries()) {
    await pool.query(
      `INSERT INTO invoices (tenant_id, dossier_id, kind, number, seq, issued_at, snapshot, demo)
       VALUES ($1, $2, 'invoice', $3, $4, '2098-06-10T10:00:00Z', $5, false)`,
      [ctx.tenantId, d.dossierId, num(i), 800000 + ((Date.now() + i) % 90000), JSON.stringify(sampleSnapshot())],
    );
  }
  await login(page);
  await page.goto("/admin/factures?mois=2098-06");
  const link = (n: number) => page.locator("tr, li, article", { hasText: num(n) }).getByRole("link", { name: "Dossier", exact: true }).first();
  await expect(link(0)).toHaveAttribute("href", `/admin/reservations/${one.bookingIds[0]}`);
  await expect(link(1)).toHaveAttribute("href", `/admin/dossiers/${two.dossierId}`);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
