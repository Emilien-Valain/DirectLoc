import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { startSmtpSink } from "../helpers/smtp-sink";
import { mailBody, mailSubject } from "../helpers/mail-body";

/**
 * Spécification : Tests de non-régression > Admin > Lien de paiement.
 * Saisie « Sur place / En ligne » (une et plusieurs chambres), carte « Paiement en ligne » des
 * fiches (envoyer, renvoyer, copier), badge de la liste, Stripe non connecté, disparition de la
 * carte une fois payé / réglé / pour une réservation du site. Le paiement lui-même :
 * e2e/payment/payment-link.spec.ts ; l'isolation : e2e/unit/payment-link-isolation.spec.ts.
 */

const ctx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8")) as {
  tenantId: string;
  apiRoomId: string;
};
const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const STAMP = Date.now().toString(36);
const EMAIL = `lien-admin-${STAMP}@example.com`;
const CHECK_IN = "2035-06-10";
const CHECK_OUT = "2035-06-13";
const SUBJECT = /^Votre réservation à régler en ligne — /;
let roomA: string;
let roomB: string;

async function insertRoom(n: number) {
  const { rows } = await pool.query(
    `INSERT INTO rooms (tenant_id, property_id, name, slug, price_per_night, capacity)
     SELECT tenant_id, property_id, $2, $3, '100.00', 4 FROM rooms WHERE id = $1 RETURNING id`,
    [ctx.apiRoomId, `Lien Admin ${n} ${STAMP}`, `lien-admin-${n}-${STAMP}`],
  );
  return rows[0].id as string;
}

/** Dossier en SQL : chambres A (et B), source donnée, éventuellement payé en ligne. */
async function insertDossier(opts: { rooms?: string[]; source?: "manual" | "direct"; paid?: boolean; name?: string } = {}) {
  const name = opts.name ?? `Lien Admin ${STAMP}`;
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [ctx.tenantId, CHECK_IN, CHECK_OUT, name, EMAIL],
  );
  const dossierId = rows[0].id as string;
  const bookingIds: string[] = [];
  for (const roomId of opts.rooms ?? [roomA, roomB]) {
    const r = await pool.query(
      `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source, created_at)
       VALUES ($1, $2, $3, $4, $5, '300.00', 'confirmed', $6, $7, 2, $8, now() + ($9 || ' milliseconds')::interval) RETURNING id`,
      [ctx.tenantId, dossierId, roomId, CHECK_IN, CHECK_OUT, name, EMAIL, opts.source ?? "manual", String(bookingIds.length)],
    );
    bookingIds.push(r.rows[0].id);
  }
  if (opts.paid) {
    await pool.query(
      `INSERT INTO payments (tenant_id, dossier_id, stripe_session_id, stripe_payment_id, amount, currency, status)
       VALUES ($1, $2, $3, $4, '600.00', 'eur', 'paid')`,
      [ctx.tenantId, dossierId, `cs_test_lien_admin_${STAMP}_${Math.random()}`, `pi_lien_admin_${Math.random()}`],
    );
  }
  return { dossierId, bookingIds };
}

const dossierRow = async (where: string, param: string) =>
  (await pool.query(`SELECT id, payment_link_token, payment_link_sent_at FROM dossiers WHERE ${where} = $1`, [param])).rows;

async function fillForm(page: Page, payment: "onsite" | "online" | null, lastName = `Lien ${STAMP}`, second = false) {
  await page.goto("/admin/reservations/new");
  await page.locator('select[name="roomId"]').selectOption(roomA);
  await page.locator('[name="checkIn"]').fill(CHECK_IN);
  await page.locator('[name="checkOut"]').fill(CHECK_OUT);
  await page.locator('[name="guestFirstName"]').fill("Camille");
  await page.locator('[name="guestLastName"]').fill(lastName);
  await page.fill('[name="guestEmail"]', EMAIL);
  await page.fill('[name="guestCount"]', "2");
  if (second) {
    await page.getByRole("button", { name: "+ Ajouter une chambre" }).click();
    const more = page.locator("[data-more-room='0']");
    await more.locator("select").selectOption(roomB);
    await more.locator('input[type="number"]').first().fill("2");
  }
  if (payment) await page.getByTestId(`payment-${payment}`).check();
}

async function cleanup() {
  const { rows } = await pool.query("SELECT DISTINCT dossier_id FROM bookings WHERE room_id = ANY($1::uuid[]) OR guest_email = $2", [
    [roomA, roomB].filter(Boolean),
    EMAIL,
  ]);
  const ids = rows.map((r) => r.dossier_id as string);
  await pool.query("DELETE FROM email_bounces WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM payments WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM booking_lines WHERE booking_id IN (SELECT id FROM bookings WHERE dossier_id = ANY($1::uuid[]))", [ids]);
  await pool.query("DELETE FROM bookings WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM dossiers WHERE id = ANY($1::uuid[]) OR guest_email = $2", [ids, EMAIL]);
  await deleteOrphanDossiers(pool);
}

test.describe("Admin — Lien de paiement", () => {
  test.beforeAll(async () => {
    roomA = await insertRoom(1);
    roomB = await insertRoom(2);
  });
  test.afterEach(cleanup);
  test.afterAll(async () => {
    await cleanup();
    await pool.query("DELETE FROM rooms WHERE id = ANY($1::uuid[])", [[roomA, roomB]]);
    await pool.end();
  });

  test("saisie « En ligne », une chambre : réservation confirmée, email avec le lien, badge sur la fiche et dans la liste", async ({ page }) => {
    const sink = await startSmtpSink();
    try {
      await fillForm(page, "online");
      await page.click('[type="submit"]');
      await expect(page).toHaveURL(/\/admin\/reservations\/[0-9a-f-]{36}\?enregistree=1&lien=envoye$/, { timeout: 15_000 });
      await expect(page.locator("[data-payment-link-flash]")).toContainText(`Lien de paiement envoyé à ${EMAIL}`);

      const [d] = await dossierRow("guest_email", EMAIL);
      expect(d.payment_link_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(d.payment_link_sent_at).not.toBeNull();
      const status = (await pool.query("SELECT status FROM bookings WHERE dossier_id = $1", [d.id])).rows.map((r) => r.status);
      expect(status).toEqual(["confirmed"]);

      await expect.poll(() => sink.mails.filter((m) => SUBJECT.test(mailSubject(m))).length, { timeout: 10_000 }).toBe(1);
      const mail = sink.mails.find((m) => SUBJECT.test(mailSubject(m)))!;
      expect(mail.to).toEqual([EMAIL]);
      expect(mailBody(mail)).toContain(`/payer/${d.payment_link_token}`);

      // Fiche : la carte dit que le lien est parti, « Renvoyer » remplace « Envoyer ».
      await expect(page.locator("[data-payment-link-badge]")).toContainText("non payé");
      await expect(page.locator("[data-payment-link-send]")).toHaveText("Renvoyer le lien");

      // Liste : marque « Lien envoyé » sur la ligne.
      await page.goto(`/admin/reservations?q=${encodeURIComponent(`Lien ${STAMP}`)}`);
      await expect(page.locator("[data-payment-link-tag]")).toHaveCount(1);
    } finally {
      await sink.stop();
    }
  });

  test("saisie « En ligne », deux chambres : Dossier enregistré, un seul email avec les deux chambres, carte sur la fiche Dossier seulement", async ({ page }) => {
    const sink = await startSmtpSink();
    try {
      await fillForm(page, "online", `Lien ${STAMP}`, true);
      await page.click('[type="submit"]');
      await expect(page).toHaveURL(/\/admin\/dossiers\/[0-9a-f-]{36}\?enregistre=1&lien=envoye$/, { timeout: 15_000 });
      await expect(page.locator("[data-payment-link]")).toBeVisible();
      await expect.poll(() => sink.mails.filter((m) => SUBJECT.test(mailSubject(m))).length, { timeout: 10_000 }).toBe(1);
      const body = mailBody(sink.mails.find((m) => SUBJECT.test(mailSubject(m)))!);
      expect(body).toContain(`Lien Admin 1 ${STAMP}`);
      expect(body).toContain(`Lien Admin 2 ${STAMP}`);

      // Fiche d'une chambre du Dossier : pas de carte (elle est sur le Dossier).
      const [d] = await dossierRow("guest_email", EMAIL);
      const { rows } = await pool.query("SELECT id FROM bookings WHERE dossier_id = $1 LIMIT 1", [d.id]);
      await page.goto(`/admin/reservations/${rows[0].id}`);
      await expect(page.locator("[data-dossier-link]")).toBeVisible();
      await expect(page.locator("[data-payment-link]")).toHaveCount(0);
    } finally {
      await sink.stop();
    }
  });

  test("saisie « Sur place » (choix par défaut) : aucun email, aucun token, la carte propose d'envoyer le lien plus tard", async ({ page }) => {
    const sink = await startSmtpSink();
    try {
      await fillForm(page, null);
      await expect(page.getByTestId("payment-onsite")).toBeChecked();
      await page.click('[type="submit"]');
      await expect(page).toHaveURL(/\/admin\/reservations\/[0-9a-f-]{36}\?enregistree=1$/, { timeout: 15_000 });
      const [d] = await dossierRow("guest_email", EMAIL);
      expect(d.payment_link_token).toBeNull();
      await expect(page.locator("[data-payment-link-send]")).toHaveText("Envoyer le lien de paiement");
      await expect(page.locator("[data-payment-link-badge]")).toHaveCount(0);
      await page.waitForTimeout(1000);
      expect(sink.mails.filter((m) => SUBJECT.test(mailSubject(m)))).toHaveLength(0);
    } finally {
      await sink.stop();
    }
  });

  test("fiche Dossier : envoyer puis renvoyer (même token), copier affiche le lien", async ({ page }) => {
    const { dossierId } = await insertDossier();
    const sink = await startSmtpSink();
    try {
      await page.goto(`/admin/dossiers/${dossierId}`);
      await page.locator("[data-payment-link-send]").click();
      await expect(page.locator("[data-payment-link-ok]")).toHaveText("Lien de paiement envoyé par email.");
      const [first] = await dossierRow("id", dossierId);
      expect(first.payment_link_token).toBeTruthy();

      await page.reload();
      await expect(page.locator("[data-payment-link-send]")).toHaveText("Renvoyer le lien");
      await page.locator("[data-payment-link-send]").click();
      await expect(page.locator("[data-payment-link-ok]")).toBeVisible();
      await expect.poll(() => sink.mails.filter((m) => SUBJECT.test(mailSubject(m))).length, { timeout: 10_000 }).toBe(2);
      const [second] = await dossierRow("id", dossierId);
      expect(second.payment_link_token).toBe(first.payment_link_token);

      await page.locator("[data-payment-link-copy]").click();
      await expect(page.locator("[data-payment-link-url]")).toHaveValue(new RegExp(`/payer/${first.payment_link_token}$`));
      expect(sink.mails.filter((m) => SUBJECT.test(mailSubject(m)))).toHaveLength(2);
    } finally {
      await sink.stop();
    }
  });

  test("XSS dans le nom du voyageur : échappé dans l'email du lien", async ({ page }) => {
    const { dossierId } = await insertDossier({ name: `<script>alert(1)</script> ${STAMP}` });
    const sink = await startSmtpSink();
    let dialog = false;
    page.on("dialog", async (d) => {
      dialog = true;
      await d.dismiss();
    });
    try {
      await page.goto(`/admin/dossiers/${dossierId}`);
      await page.locator("[data-payment-link-send]").click();
      await expect(page.locator("[data-payment-link-ok]")).toBeVisible();
      await expect.poll(() => sink.mails.filter((m) => SUBJECT.test(mailSubject(m))).length, { timeout: 10_000 }).toBe(1);
      const body = mailBody(sink.mails.find((m) => SUBJECT.test(mailSubject(m)))!);
      expect(body).not.toContain("<script>alert(1)</script>");
      expect(dialog).toBe(false);
    } finally {
      await sink.stop();
    }
  });

  test("carte absente : Dossier payé en ligne, réservation du site, après « Marquer réglé »", async ({ page }) => {
    const paid = await insertDossier({ paid: true });
    await page.goto(`/admin/dossiers/${paid.dossierId}`);
    await expect(page.locator("[data-dossier]")).toBeVisible();
    await expect(page.locator("[data-payment-link]")).toHaveCount(0);

    const direct = await insertDossier({ source: "direct", rooms: [roomA] });
    await page.goto(`/admin/reservations/${direct.bookingIds[0]}`);
    await expect(page.locator("[data-payment-link]")).toHaveCount(0);

    const manual = await insertDossier();
    await page.goto(`/admin/dossiers/${manual.dossierId}`);
    await expect(page.locator("[data-payment-link]")).toBeVisible();
    await page.getByRole("button", { name: "Marquer réglé" }).click();
    await expect(page.locator("[data-payment-link]")).toHaveCount(0);
  });

  test("Stripe non connecté : « En ligne » grisé à la saisie, boutons de la carte grisés", async ({ page }) => {
    const { rows } = await pool.query("SELECT stripe_account_id FROM tenants WHERE id = $1", [ctx.tenantId]);
    const account = rows[0].stripe_account_id as string;
    await pool.query("UPDATE tenants SET stripe_account_id = NULL WHERE id = $1", [ctx.tenantId]);
    try {
      await page.goto("/admin/reservations/new");
      await expect(page.getByTestId("payment-online")).toBeDisabled();
      await expect(page.getByTestId("payment-onsite")).toBeChecked();
      await expect(page.getByTestId("payment-choice").getByRole("link", { name: "Paramètres" })).toBeVisible();

      const { dossierId } = await insertDossier();
      await page.goto(`/admin/dossiers/${dossierId}`);
      await expect(page.locator("[data-payment-link-stripe-missing]")).toBeVisible();
      await expect(page.locator("[data-payment-link-send]")).toBeDisabled();
      await expect(page.locator("[data-payment-link-copy]")).toBeDisabled();
    } finally {
      await pool.query("UPDATE tenants SET stripe_account_id = $2 WHERE id = $1", [ctx.tenantId, account]);
    }
  });

  test("sans session : la fiche Dossier redirige vers /login", async ({ browser }) => {
    const { dossierId } = await insertDossier();
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto(`/admin/dossiers/${dossierId}`);
    await expect(page).toHaveURL(/\/login/);
    await context.close();
  });
});
