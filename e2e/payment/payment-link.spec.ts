import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { test, expect, type APIRequestContext } from "@playwright/test";
import { insertDossier } from "../helpers/dossier";
import { startFakeStripe, type FakeStripe } from "../helpers/fake-stripe";
import { startSmtpSink } from "../helpers/smtp-sink";
import { mailSubject } from "../helpers/mail-body";

/**
 * Spécification : Tests de non-régression > Paiement > Lien de paiement (`/payer/<token>`).
 * Un Dossier saisi par l'admin reste `confirmed` ; le lien ouvre une Checkout au montant du
 * moment, n'en ouvre jamais deux à la fois, et ne permet plus de payer une fois le Dossier
 * payé, réglé ou annulé. L'expiration de la Checkout n'annule rien.
 */

const ctx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8")) as {
  tenantId: string;
  apiRoomId: string;
  rivalTenantId: string;
  rivalRoomId: string;
};
const BASE_URL = "http://localhost:3001";
const RIVAL = "http://rival-hotel.localhost:3001";
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET ?? "whsec_test_XXXX";
const CHECK_IN = "2034-05-11";
const CHECK_OUT = "2034-05-14";

let pool: Pool;
let stripe: FakeStripe;
let roomA: string;
let roomB: string;
const dossiersToClean: string[] = [];

const token = () => crypto.randomBytes(32).toString("base64url");

/** Dossier saisi à la main (confirmed), chambres A et B, avec son token. */
async function linkDossier(opts: { tenantId?: string; rooms?: string[]; totals?: string[]; firstName?: string } = {}) {
  const tenantId = opts.tenantId ?? ctx.tenantId;
  const rooms = opts.rooms ?? [roomA, roomB];
  const totals = opts.totals ?? ["270.00", "180.00"];
  const email = `lien-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
  const dossierId = await insertDossier(pool, tenantId, { checkIn: CHECK_IN, checkOut: CHECK_OUT, guestName: "Lien Paiement", guestEmail: email });
  dossiersToClean.push(dossierId);
  const t = token();
  await pool.query("UPDATE dossiers SET payment_link_token = $2, payment_link_sent_at = now(), guest_first_name = $3 WHERE id = $1", [
    dossierId,
    t,
    opts.firstName ?? "Camille",
  ]);
  const bookingIds: string[] = [];
  for (const [i, roomId] of rooms.entries()) {
    const { rows } = await pool.query(
      `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
       VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', 'Lien Paiement', $7, 2, 'manual') RETURNING id`,
      [tenantId, dossierId, roomId, CHECK_IN, CHECK_OUT, totals[i], email],
    );
    bookingIds.push(rows[0].id);
  }
  return { dossierId, token: t, bookingIds, email };
}

function postWebhook(request: APIRequestContext, type: string, sessionId: string, metadata: Record<string, string>, amountTotal?: number) {
  const payload = JSON.stringify({
    id: `evt_link_${Date.now()}_${Math.random()}`,
    type,
    data: { object: { id: sessionId, payment_intent: `pi_link_${sessionId}`, amount_total: amountTotal, metadata } },
  });
  const ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", WEBHOOK_SECRET).update(`${ts}.${payload}`).digest("hex");
  return request.post(`${BASE_URL}/api/webhooks/stripe`, {
    data: payload,
    headers: { "content-type": "application/json", "stripe-signature": `t=${ts},v1=${sig}` },
  });
}

const statuses = async (dossierId: string) =>
  (await pool.query("SELECT status FROM bookings WHERE dossier_id = $1 ORDER BY status", [dossierId])).rows.map((r) => r.status as string);
const dossierPayments = async (dossierId: string) =>
  (await pool.query("SELECT status, amount, stripe_session_id FROM payments WHERE dossier_id = $1 ORDER BY created_at", [dossierId])).rows;

test.beforeAll(async () => {
  pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  stripe = await startFakeStripe();
  const insertRoom = async (n: number) =>
    (
      await pool.query(
        `INSERT INTO rooms (tenant_id, property_id, name, slug, price_per_night, capacity)
         SELECT tenant_id, property_id, $3, $2, '90.00', 2 FROM rooms WHERE id = $1 RETURNING id`,
        [ctx.apiRoomId, `chambre-lien-${n}-${Date.now()}`, `Chambre Lien ${n}`],
      )
    ).rows[0].id as string;
  roomA = await insertRoom(1);
  roomB = await insertRoom(2);
});

test.afterAll(async () => {
  if (dossiersToClean.length) {
    await pool.query("DELETE FROM payments WHERE dossier_id = ANY($1::uuid[])", [dossiersToClean]);
    await pool.query("DELETE FROM bookings WHERE dossier_id = ANY($1::uuid[])", [dossiersToClean]);
    await pool.query("DELETE FROM dossiers WHERE id = ANY($1::uuid[])", [dossiersToClean]);
  }
  await pool.query("DELETE FROM rooms WHERE id = ANY($1::uuid[])", [[roomA, roomB]]);
  await stripe.close();
  await pool.end();
});

test.beforeEach(async ({ page }) => {
  stripe.sessions.length = 0;
  stripe.sessionRetrieves.length = 0;
  stripe.retrievedStatus = "open";
  // Limite de débit par IP sur /payer/ : une IP par test.
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.88.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` });
});

test.describe("Lien de paiement — page /payer/<token>", () => {
  test("nominal : récap, Checkout sur le compte du tenant au montant du Dossier, payé par webhook sans changer les statuts", async ({ page, request }) => {
    const d = await linkDossier();
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await expect(page.getByTestId("payment-link-status")).toHaveText("En attente de paiement");
    await expect(page.getByTestId("payment-link-room")).toHaveCount(2);
    await expect(page.getByTestId("payment-link-amount")).toContainText("450");

    await page.getByTestId("payment-link-pay").click();
    await expect(page).toHaveURL(/\/reserver\/confirmation\?session_id=cs_test_fake_/, { timeout: 15_000 });
    expect(stripe.sessions).toHaveLength(1);
    const s = stripe.sessions[0];
    expect(s.stripeAccount).toBe("acct_test_e2e_main");
    expect(s.params["metadata[origin]"]).toBe("payment_link");
    expect(s.params["metadata[dossierId]"]).toBe(d.dossierId);
    expect(stripe.lineItems(s).reduce((t, l) => t + l.unitAmount * l.quantity, 0)).toBe(45000);
    expect(s.params.cancel_url).toContain(`/payer/${d.token}`);

    const [p] = await dossierPayments(d.dossierId);
    expect(p).toMatchObject({ status: "pending", amount: "450.00" });

    const sink = await startSmtpSink();
    try {
      const res = await postWebhook(request, "checkout.session.completed", p.stripe_session_id, { dossierId: d.dossierId, tenantId: ctx.tenantId, origin: "payment_link" }, 45000);
      expect(res.status()).toBe(200);
      expect((await dossierPayments(d.dossierId))[0].status).toBe("paid");
      expect(await statuses(d.dossierId)).toEqual(["confirmed", "confirmed"]);
      // Confirmation au voyageur ; pas d'alerte « remboursement partiel » (aucune chambre annulée).
      await expect.poll(() => sink.mails.filter((m) => m.to.includes(d.email)).length, { timeout: 10_000 }).toBe(1);
      expect(sink.mails.some((m) => /rembourse/i.test(mailSubject(m)))).toBe(false);
    } finally {
      await sink.stop();
    }

    // Lien caduc ensuite : plus de bouton.
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await expect(page.getByTestId("payment-link-status")).toHaveText("Déjà payée");
    await expect(page.getByTestId("payment-link-pay")).toHaveCount(0);
  });

  test("second clic pendant que la Checkout est ouverte : la même session, jamais une seconde", async ({ page }) => {
    const d = await linkDossier();
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await page.getByTestId("payment-link-pay").click();
    await expect(page).toHaveURL(/session_id=cs_test_fake_/, { timeout: 15_000 });
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await page.getByTestId("payment-link-pay").click();
    await expect(page).toHaveURL(/session_id=cs_test_fake_/, { timeout: 15_000 });
    expect(stripe.sessions).toHaveLength(1);
    expect(stripe.sessionRetrieves).toEqual([stripe.sessions[0].sessionId]);
    expect(await dossierPayments(d.dossierId)).toHaveLength(1);
  });

  test("session relue mais close chez Stripe : une nouvelle Checkout est ouverte", async ({ page }) => {
    const d = await linkDossier();
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await page.getByTestId("payment-link-pay").click();
    await expect(page).toHaveURL(/session_id=/, { timeout: 15_000 });
    stripe.retrievedStatus = "expired";
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await page.getByTestId("payment-link-pay").click();
    await expect(page).toHaveURL(/session_id=/, { timeout: 15_000 });
    expect(stripe.sessions).toHaveLength(2);
  });

  test("montant recalculé au clic : chambre annulée et prix modifié après l'envoi", async ({ page }) => {
    const d = await linkDossier();
    await pool.query("UPDATE bookings SET status = 'cancelled' WHERE id = $1", [d.bookingIds[1]]);
    await pool.query("UPDATE bookings SET total_price = '300.00' WHERE id = $1", [d.bookingIds[0]]);
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await expect(page.getByTestId("payment-link-room")).toHaveCount(1);
    await expect(page.getByTestId("payment-link-amount")).toContainText("300");
    await page.getByTestId("payment-link-pay").click();
    await expect(page).toHaveURL(/session_id=/, { timeout: 15_000 });
    expect(stripe.lineItems(stripe.sessions[0]).reduce((t, l) => t + l.unitAmount * l.quantity, 0)).toBe(30000);
  });

  test("expiration de la Checkout du lien : le Dossier reste confirmé, seul le paiement expire", async ({ page, request }) => {
    const d = await linkDossier();
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await page.getByTestId("payment-link-pay").click();
    await expect(page).toHaveURL(/session_id=/, { timeout: 15_000 });
    const [p] = await dossierPayments(d.dossierId);
    const res = await postWebhook(request, "checkout.session.expired", p.stripe_session_id, { dossierId: d.dossierId, tenantId: ctx.tenantId, origin: "payment_link" });
    expect(res.status()).toBe(200);
    expect(await statuses(d.dossierId)).toEqual(["confirmed", "confirmed"]);
    expect((await dossierPayments(d.dossierId))[0].status).toBe("expired");
    // Toujours payable ensuite.
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await expect(page.getByTestId("payment-link-pay")).toBeVisible();
  });

  test("Dossier entièrement annulé : page « Annulée », pas de bouton, le POST direct ne crée rien", async ({ page }) => {
    const d = await linkDossier();
    await pool.query("UPDATE bookings SET status = 'cancelled' WHERE dossier_id = $1", [d.dossierId]);
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await expect(page.getByTestId("payment-link-status")).toHaveText("Annulée");
    await expect(page.getByTestId("payment-link-pay")).toHaveCount(0);
    expect(stripe.sessions).toHaveLength(0);
  });

  test("annulé pendant que la page est ouverte : le clic ne crée pas de Checkout", async ({ page }) => {
    const d = await linkDossier();
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await pool.query("UPDATE bookings SET status = 'cancelled' WHERE dossier_id = $1", [d.dossierId]);
    await page.getByTestId("payment-link-pay").click();
    await expect(page.getByTestId("payment-link-status")).toHaveText("Annulée");
    expect(stripe.sessions).toHaveLength(0);
  });

  test("marqué réglé par l'hôte : page « Déjà réglée »", async ({ page }) => {
    const d = await linkDossier();
    await pool.query("UPDATE bookings SET paid_at = now() WHERE dossier_id = $1", [d.dossierId]);
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await expect(page.getByTestId("payment-link-status")).toHaveText("Déjà réglée");
    await expect(page.getByTestId("payment-link-pay")).toHaveCount(0);
  });

  test("montant nul (prix convenu 0 €) : « Rien à payer »", async ({ page }) => {
    const d = await linkDossier({ rooms: [roomA], totals: ["0.00"] });
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await expect(page.getByTestId("payment-link-status")).toHaveText("Rien à payer");
    await expect(page.getByTestId("payment-link-pay")).toHaveCount(0);
  });

  test("token inconnu, malformé ou vide → 404, jamais 500", async ({ page }) => {
    for (const t of [token(), "abc", "%27%3Bdrop", "x".repeat(500)]) {
      const res = await page.goto(`${BASE_URL}/payer/${t}`);
      expect(res?.status(), t).toBe(404);
    }
  });

  test("isolation : le token d'un Dossier de test-tenant sur le domaine de l'Hôtel Rival → 404", async ({ page }) => {
    const d = await linkDossier();
    const res = await page.goto(`${RIVAL}/payer/${d.token}`);
    expect(res?.status()).toBe(404);
    await expect(page.getByText("Lien Paiement")).toHaveCount(0);
  });

  test("tenant sans compte Stripe connecté : « Paiement indisponible », pas de bouton", async ({ page }) => {
    const d = await linkDossier({ tenantId: ctx.rivalTenantId, rooms: [ctx.rivalRoomId], totals: ["120.00"] });
    await page.goto(`${RIVAL}/payer/${d.token}`);
    await expect(page.getByTestId("payment-link-status")).toHaveText("Paiement indisponible");
    await expect(page.getByTestId("payment-link-pay")).toHaveCount(0);
  });

  test("XSS dans le prénom du voyageur : texte échappé, aucun dialog", async ({ page }) => {
    const xss = "<script>alert(1)</script>";
    const d = await linkDossier({ firstName: xss });
    let dialog = false;
    page.on("dialog", async (dl) => {
      dialog = true;
      await dl.dismiss();
    });
    await page.goto(`${BASE_URL}/payer/${d.token}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(xss);
    expect(dialog).toBe(false);
  });
});
