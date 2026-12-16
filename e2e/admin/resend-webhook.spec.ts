import { test, expect, type APIRequestContext } from "@playwright/test";
import http from "node:http";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { startSmtpSink } from "../helpers/smtp-sink";
import { mailBody, mailSubject } from "../helpers/mail-body";

/**
 * Spécification : Tests de non-régression > Admin > Email refusé (webhook Resend)
 *
 * Resend signale un email refusé par la messagerie du voyageur (`email.bounced`, ex. La Poste
 * LPN007_510) → chaque admin de l'hôte qui a un Dossier récent à cette adresse est alerté (nom,
 * téléphone, séjour, réponse du serveur). Aucun Dossier → l'opérateur. Signature Svix obligatoire.
 * Données : Dossiers au nom unique (STAMP), supprimés en afterAll.
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string; rivalTenantId: string; rivalRoomId: string };

const SECRET = process.env.RESEND_WEBHOOK_SECRET!;
const OPERATOR = "operateur@directloc.test";
const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const STAMP = Date.now().toString(36);
const EMAIL = `bounce-${STAMP}@example.com`;
const SHARED = `bounce-shared-${STAMP}@example.com`;
const created: string[] = [];

async function insertDossier(
  tenantId: string,
  roomId: string,
  email: string,
  guestName: string,
  phone: string | null,
  opts: { status?: "confirmed" | "cancelled"; checkIn?: string; checkOut?: string } = {},
) {
  const [checkIn, checkOut] = [opts.checkIn ?? "2036-07-28", opts.checkOut ?? "2036-07-29"];
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email, guest_phone)
     VALUES ($1, $5, $6, $2, $3, $4) RETURNING id`,
    [tenantId, guestName, email, phone, checkIn, checkOut],
  );
  const dossierId = rows[0].id as string;
  created.push(dossierId);
  const { rows: b } = await pool.query(
    `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_phone, guest_count, source)
     VALUES ($1, $2, $3, $7, $8, '131.58', $9, $4, $5, $6, 2, 'direct') RETURNING id`,
    [tenantId, dossierId, roomId, guestName, email, phone, checkIn, checkOut, opts.status ?? "confirmed"],
  );
  bookingOf.set(dossierId, b[0].id);
  return dossierId;
}
const bookingOf = new Map<string, string>();

const bouncesOf = async (dossierId: string) =>
  (await pool.query("SELECT tenant_id, kind, subject, reason, transient FROM email_bounces WHERE dossier_id = $1 ORDER BY kind", [dossierId])).rows;

const admins = async (tenantId: string) =>
  (await pool.query("SELECT u.email FROM user_tenants ut JOIN users u ON u.id = ut.user_id WHERE ut.tenant_id = $1", [tenantId])).rows.map(
    (r) => r.email as string,
  );

function signed(body: string, opts: { secret?: string; ts?: number } = {}) {
  const id = `msg_${STAMP}_${Math.random().toString(36).slice(2)}`;
  const ts = opts.ts ?? Math.floor(Date.now() / 1000);
  const key = Buffer.from((opts.secret ?? SECRET).replace(/^whsec_/, ""), "base64");
  const sig = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
  return { "content-type": "application/json", "svix-id": id, "svix-timestamp": String(ts), "svix-signature": `v1,${sig}` };
}

const bounced = (to: string, extra: { subject?: string; message?: string; type?: string; from?: string } = {}) =>
  JSON.stringify({
    type: "email.bounced",
    created_at: new Date().toISOString(),
    data: {
      email_id: `em_${STAMP}`,
      // Expéditeur configuré du serveur de test (SMTP_FROM, playwright.config.ts) : le webhook ignore les autres domaines.
      from: extra.from ?? `Hôtel Test via DirectLoc <${process.env.SMTP_FROM ?? "test@directloc.test"}>`,
      to: [to],
      subject: extra.subject ?? "Confirmation de réservation — Hôtel Test",
      bounce: { message: extra.message ?? "550 5.7.1 Suspicion de contenu non sollicite LPN007_510", type: extra.type ?? "Transient", subType: "General" },
    },
  });

const post = (request: APIRequestContext, body: string, headers: Record<string, string>) =>
  // Buffer : Playwright envoie les octets tels quels (une chaîne JSON invalide serait ré-encodée).
  request.post("/api/webhooks/resend", { data: Buffer.from(body), headers });

const settle = () => new Promise((r) => setTimeout(r, 1500));

test.describe.configure({ mode: "serial" });
test.afterAll(async () => {
  await pool.query("DELETE FROM bookings WHERE dossier_id = ANY($1::uuid[])", [created]);
  await pool.query("DELETE FROM dossiers WHERE id = ANY($1::uuid[])", [created]);
  await pool.end();
});

test.describe("Webhook Resend — email refusé", () => {
  test("bounce d'une confirmation → alerte à chaque admin de l'hôte : voyageur, téléphone, séjour, réponse du serveur ; XSS échappé", async ({ request }) => {
    const name = `<script>alert(1)</script> Kropp ${STAMP}`;
    const dossierId = await insertDossier(ctx.tenantId, ctx.apiRoomId, EMAIL, name, "06 12 34 56 78");
    const tenantAdmins = await admins(ctx.tenantId);
    const sink = await startSmtpSink();
    try {
      // Destinataire en majuscules : la recherche ignore la casse.
      const body = bounced(EMAIL.toUpperCase(), { message: "550 <img src=x onerror=alert(1)> LPN007_510", subject: "Confirmation de réservation — <b>x</b>" });
      const res = await post(request, body, signed(body));
      expect(res.status()).toBe(200);
      expect((await res.json()).alerts).toBe(tenantAdmins.length);
      const alerts = () => sink.mails.filter((m) => mailSubject(m).startsWith("Email non délivré") && mailSubject(m).includes(STAMP));
      await expect.poll(() => alerts().length).toBe(tenantAdmins.length);
      expect(alerts().flatMap((m) => m.to).sort()).toEqual([...tenantAdmins].sort());

      const html = mailBody(alerts()[0]);
      expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt; Kropp");
      expect(html).toContain(EMAIL);
      expect(html).toContain("06 12 34 56 78");
      expect(html).toContain("LPN007_510");
      expect(html).toContain("filtre anti-spam");
      expect(html).toContain("renvoyer la confirmation");
      expect(html).toContain("accueil");
      expect(html).not.toContain("<script>alert(1)</script>");
      expect(html).not.toContain("<img src=x");
      expect(html).not.toContain("<b>x</b>");
      // Rien au voyageur (son adresse rejette) ni à l'opérateur.
      expect(sink.mails.some((m) => m.to.includes(EMAIL) || m.to.includes(OPERATOR))).toBe(false);
      // Le refus est enregistré pour le Dossier, avec son type reconnu par l'objet.
      expect(await bouncesOf(dossierId)).toEqual([
        {
          tenant_id: ctx.tenantId,
          kind: "confirmation",
          subject: "Confirmation de réservation — <b>x</b>",
          reason: "550 <img src=x onerror=alert(1)> LPN007_510",
          transient: true,
        },
      ]);
    } finally {
      await sink.stop();
    }
  });

  test("même email refusé à nouveau, permanent cette fois → l'alerte demande une autre adresse ; une seule ligne, mise à jour", async ({ request }) => {
    const sink = await startSmtpSink();
    try {
      const body = bounced(EMAIL, { type: "Permanent", message: "550 5.1.1 User unknown" });
      expect((await post(request, body, signed(body))).status()).toBe(200);
      await expect.poll(() => sink.mails.length).toBeGreaterThan(0);
      expect(mailBody(sink.mails[0])).toContain("une autre adresse");
      const dossierId = created[0];
      expect(await bouncesOf(dossierId)).toEqual([expect.objectContaining({ kind: "confirmation", reason: "550 5.1.1 User unknown", transient: false })]);
    } finally {
      await sink.stop();
    }
  });

  test("isolation : même adresse chez deux hôtes → chacun reçoit l'alerte de SON Dossier, jamais celle de l'autre", async ({ request }) => {
    const dossierA = await insertDossier(ctx.tenantId, ctx.apiRoomId, SHARED, `Voyageur Hôte A ${STAMP}`, null);
    const dossierB = await insertDossier(ctx.rivalTenantId, ctx.rivalRoomId, SHARED, `Voyageur Hôte B ${STAMP}`, null);
    // Admin temporaire du tenant rival (le seed ne lui en donne pas), supprimé en fin de test.
    const rivalUser = `rival-admin-${STAMP}`;
    await pool.query("INSERT INTO users (id, name, email) VALUES ($1, 'Rival', $2)", [rivalUser, `${rivalUser}@directloc.test`]);
    await pool.query("INSERT INTO user_tenants (user_id, tenant_id) VALUES ($1, $2)", [rivalUser, ctx.rivalTenantId]);
    const own = await admins(ctx.tenantId);
    const rival = await admins(ctx.rivalTenantId);
    const sink = await startSmtpSink();
    try {
      const body = bounced(SHARED);
      expect((await post(request, body, signed(body))).status()).toBe(200);
      await expect.poll(() => sink.mails.length).toBe(own.length + rival.length);
      for (const m of sink.mails) {
        const html = mailBody(m);
        if (own.some((a) => m.to.includes(a))) {
          expect(html).toContain(`Voyageur Hôte A ${STAMP}`);
          expect(html).not.toContain(`Voyageur Hôte B ${STAMP}`);
        } else {
          expect(rival.some((a) => m.to.includes(a))).toBe(true);
          expect(html).toContain(`Voyageur Hôte B ${STAMP}`);
          expect(html).not.toContain(`Voyageur Hôte A ${STAMP}`);
        }
      }
      // Chaque hôte a SON refus, sur SON Dossier.
      expect((await bouncesOf(dossierA)).map((b) => b.tenant_id)).toEqual([ctx.tenantId]);
      expect((await bouncesOf(dossierB)).map((b) => b.tenant_id)).toEqual([ctx.rivalTenantId]);
    } finally {
      await sink.stop();
      await pool.query("DELETE FROM users WHERE id = $1", [rivalUser]);
    }
  });

  test("aucun Dossier à cette adresse → alerte à l'opérateur ; bounce de l'opérateur lui-même → rien (pas de boucle)", async ({ request }) => {
    const sink = await startSmtpSink();
    try {
      const body = bounced(`inconnu-${STAMP}@example.com`);
      expect((await post(request, body, signed(body))).status()).toBe(200);
      await expect.poll(() => sink.mails.length).toBe(1);
      expect(sink.mails[0].to).toEqual([OPERATOR]);
      expect(mailBody(sink.mails[0])).toContain(`inconnu-${STAMP}@example.com`);

      const loop = bounced(OPERATOR);
      const res = await post(request, loop, signed(loop));
      expect(res.status()).toBe(200);
      expect((await res.json()).alerts).toBe(0);
      await settle();
      expect(sink.mails).toHaveLength(1);
    } finally {
      await sink.stop();
    }
  });

  test("compte Resend partagé : email parti d'un autre domaine (Stigey) → ignoré, aucune alerte", async ({ request }) => {
    const sink = await startSmtpSink();
    try {
      const body = bounced(`inconnu-stigey-${STAMP}@example.com`, { from: "Stigey <reservations@stigey.com>" });
      const res = await post(request, body, signed(body));
      expect(res.status()).toBe(200);
      expect((await res.json()).alerts).toBe(0);
      await settle();
      expect(sink.mails).toHaveLength(0);
    } finally {
      await sink.stop();
    }
  });

  test("compte Resend partagé : refus d'un email de Stigey → relayé tel quel (corps, signature) au site Stigey, aucune alerte ici", async ({ request }) => {
    const received: { body: string; headers: http.IncomingHttpHeaders }[] = [];
    const stigey = http.createServer((req, res) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => {
        received.push({ body: data, headers: req.headers });
        res.writeHead(200).end("{}");
      });
    });
    await new Promise<void>((r) => stigey.listen(3998, r));
    const sink = await startSmtpSink();
    try {
      const body = bounced(`client-stigey-${STAMP}@example.com`, { from: "Stigey <contact@stigey.test>" });
      const headers = signed(body);
      const res = await post(request, body, headers);
      expect(res.status()).toBe(200);
      expect(await res.json()).toMatchObject({ alerts: 0, relayed: 200 });
      expect(received).toHaveLength(1);
      expect(received[0].body).toBe(body);
      expect(received[0].headers["svix-id"]).toBe(headers["svix-id"]);
      expect(received[0].headers["svix-timestamp"]).toBe(headers["svix-timestamp"]);
      expect(received[0].headers["svix-signature"]).toBe(headers["svix-signature"]);
      // Signature invalide → refusée avant tout relais.
      expect((await post(request, body, { ...headers, "svix-signature": "v1,AAAA" })).status()).toBe(401);
      expect(received).toHaveLength(1);
      await settle();
      expect(sink.mails).toHaveLength(0);
    } finally {
      await sink.stop();
      await new Promise((r) => stigey.close(r));
    }
  });

  test("compte Resend partagé : site Stigey injoignable → 200 quand même (le webhook n'est pas désactivé), aucune alerte", async ({ request }) => {
    const sink = await startSmtpSink();
    try {
      const body = bounced(`client-stigey-down-${STAMP}@example.com`, { from: "Stigey <contact@stigey.test>" });
      const res = await post(request, body, signed(body));
      expect(res.status()).toBe(200);
      expect(await res.json()).toMatchObject({ alerts: 0, relayed: null });
      await settle();
      expect(sink.mails).toHaveLength(0);
    } finally {
      await sink.stop();
    }
  });

  test("sécurité : sans signature, signature fausse, rejouée trop tard → 401 et aucun email", async ({ request }) => {
    const sink = await startSmtpSink();
    try {
      const body = bounced(EMAIL);
      expect((await post(request, body, { "content-type": "application/json" })).status()).toBe(401);
      const wrong = "whsec_" + Buffer.from("pas-le-bon-secret").toString("base64");
      expect((await post(request, body, signed(body, { secret: wrong }))).status()).toBe(401);
      expect((await post(request, body, signed(body, { ts: Math.floor(Date.now() / 1000) - 3600 }))).status()).toBe(401);
      // Corps modifié après signature.
      const headers = signed(body);
      expect((await post(request, body.replace(EMAIL, `autre-${STAMP}@example.com`), headers)).status()).toBe(401);
      await settle();
      expect(sink.mails).toHaveLength(0);
    } finally {
      await sink.stop();
    }
  });

  test("événement non géré, JSON invalide, payload sans destinataire → jamais 500, aucun email", async ({ request }) => {
    const sink = await startSmtpSink();
    try {
      const delivered = JSON.stringify({ type: "email.delivered", data: { to: [EMAIL] } });
      expect((await post(request, delivered, signed(delivered))).status()).toBe(200);
      const junk = "{pas du json";
      expect((await post(request, junk, signed(junk))).status()).toBe(400);
      const empty = JSON.stringify({ type: "email.bounced", data: { to: [] } });
      expect((await post(request, empty, signed(empty))).status()).toBe(200);
      await settle();
      expect(sink.mails).toHaveLength(0);
    } finally {
      await sink.stop();
    }
  });

  test("refus qui ne compte plus (Dossier annulé, confirmation) → enregistré sans alerte ; annulation refusée sur Dossier annulé → alerte", async ({ request }) => {
    const email = `bounce-cancelled-${STAMP}@example.com`;
    const dossierId = await insertDossier(ctx.tenantId, ctx.apiRoomId, email, `Annulé ${STAMP}`, null, { status: "cancelled" });
    const sink = await startSmtpSink();
    try {
      const conf = bounced(email, { subject: "Confirmation de réservation — Hôtel Test" });
      const r1 = await post(request, conf, signed(conf));
      expect((await r1.json()).alerts).toBe(0);
      await settle();
      expect(sink.mails).toHaveLength(0);
      const cancel = bounced(email, { subject: "Réservation annulée — Hôtel Test" });
      const r2 = await post(request, cancel, signed(cancel));
      expect((await r2.json()).alerts).toBeGreaterThan(0);
      await expect.poll(() => sink.mails.length).toBeGreaterThan(0);
      expect(mailBody(sink.mails[0])).toContain("renvoyer l&#039;annulation");
      expect((await bouncesOf(dossierId)).map((b) => b.kind)).toEqual(["cancellation", "confirmation"]);
    } finally {
      await sink.stop();
    }
  });

  test("bandeaux par email refusé (fiche Dossier, fiche réservation), bloc de l'accueil ; renvoi et « traité » les font disparaître", async ({ page, request }) => {
    const email = `bounce-banner-${STAMP}@example.com`;
    const name = `<script>alert(1)</script> Bandeau ${STAMP}`;
    const dossierId = await insertDossier(ctx.tenantId, ctx.apiRoomId, email, name, "06 98 76 54 32", { checkIn: "2036-02-10", checkOut: "2036-02-12" });
    const bookingId = bookingOf.get(dossierId)!;
    // Arrivée plus tardive : listée après sur l'accueil.
    const laterEmail = `bounce-later-${STAMP}@example.com`;
    await insertDossier(ctx.tenantId, ctx.apiRoomId, laterEmail, `Plus tard ${STAMP}`, null, { checkIn: "2036-09-01", checkOut: "2036-09-03" });
    // Dossier annulé, confirmation refusée : jamais sur l'accueil.
    const cancelledEmail = `bounce-cxl-${STAMP}@example.com`;
    await insertDossier(ctx.tenantId, ctx.apiRoomId, cancelledEmail, `Annulé accueil ${STAMP}`, null, { status: "cancelled", checkIn: "2036-01-05", checkOut: "2036-01-06" });
    let dialog = false;
    page.on("dialog", (d) => { dialog = true; void d.dismiss(); });
    const sink = await startSmtpSink();
    try {
      await page.goto(`/admin/dossiers/${dossierId}`);
      await expect(page.locator("[data-confirmation-resend]")).toBeVisible();
      await expect(page.locator("[data-email-bounced]")).toHaveCount(0);

      const send = async (to: string, extra: Parameters<typeof bounced>[1]) => {
        const b = bounced(to, extra);
        expect((await post(request, b, signed(b))).status()).toBe(200);
      };
      await send(email, { subject: "Confirmation de réservation — Hôtel Test", message: "550 <b>LPN007_510</b>" });
      await send(email, { subject: "Rappel : votre séjour dans 3 jours — Hôtel Test", type: "Permanent", message: "550 5.1.1 unknown" });
      await send(laterEmail, { subject: "Confirmation de réservation — Hôtel Test" });
      await send(cancelledEmail, { subject: "Confirmation de réservation — Hôtel Test" });

      // Fiche Dossier : un bandeau par email refusé.
      await page.goto(`/admin/dossiers/${dossierId}`);
      const conf = page.locator('[data-email-bounced="confirmation"]');
      const remind = page.locator('[data-email-bounced="reminder"]');
      await expect(conf).toContainText("Email non délivré · Confirmation de réservation");
      await expect(conf).toContainText(email);
      await expect(conf).toContainText("filtre anti-spam");
      await expect(conf).toContainText("06 98 76 54 32");
      await expect(conf).toContainText("<script>alert(1)</script> Bandeau");
      await expect(conf.locator("[data-email-bounce-reason]")).toHaveText("Réponse du serveur : 550 <b>LPN007_510</b>");
      await expect(conf.locator("b")).toHaveCount(0);
      await expect(conf.locator("[data-email-bounce-edit]")).toHaveCount(0); // anti-spam : l'adresse est bonne
      await expect(conf.locator("[data-bounce-resend]")).toHaveText("Renvoyer la confirmation");
      await expect(remind).toContainText("Rappel avant l'arrivée");
      await expect(remind).toContainText("adresse peut-être inexistante");
      await expect(remind.locator("[data-email-bounce-edit]")).toHaveAttribute("href", `/admin/reservations/${bookingId}/modifier`);
      await expect(remind.locator("[data-bounce-resend]")).toHaveText("Renvoyer le rappel");

      // Fiche réservation : mêmes bandeaux, sans action, lien vers le Dossier.
      await page.goto(`/admin/reservations/${bookingId}`);
      await expect(page.locator("[data-email-bounced]")).toHaveCount(2);
      await expect(page.locator("[data-bounce-resend]")).toHaveCount(0);
      await expect(page.locator("[data-email-bounce-dossier]").first()).toHaveAttribute("href", `/admin/dossiers/${dossierId}`);

      // Accueil : une ligne par email refusé, arrivée la plus proche d'abord, Dossier annulé absent.
      await page.goto("/admin");
      const block = page.locator("[data-email-bounces]");
      await expect(block).toContainText("Email non délivré");
      // Lignes de CE test (les tests précédents ont aussi laissé des refus qui comptent).
      const lines = block.locator("li").filter({ hasText: new RegExp(`(Bandeau|Plus tard) ${STAMP}`) });
      await expect(lines).toHaveCount(3);
      await expect(lines.nth(0)).toContainText("Bandeau");
      await expect(lines.nth(1)).toContainText("Bandeau");
      await expect(lines.nth(2)).toContainText(`Plus tard ${STAMP}`);
      await expect(block).not.toContainText(`Annulé accueil ${STAMP}`);
      await expect(block.locator("li").filter({ hasText: "Rappel avant l'arrivée" }).filter({ hasText: STAMP })).toContainText("adresse invalide");
      await expect(lines.nth(0).getByRole("link", { name: "Voir le dossier" })).toHaveAttribute("href", `/admin/dossiers/${dossierId}`);
      await expect(lines.nth(0).locator('a[href^="tel:"]')).toHaveAttribute("href", "tel:0698765432");

      // Renvoyer la confirmation depuis son bandeau : message, bandeau et ligne d'accueil disparus.
      await page.goto(`/admin/dossiers/${dossierId}`);
      await conf.locator("[data-bounce-resend]").click();
      await expect(page.locator("[data-bounce-flash]")).toHaveText(`Email renvoyé à ${email}.`);
      await expect(conf).toHaveCount(0);
      await expect(remind).toHaveCount(1);
      await expect.poll(() => sink.mails.filter((m) => m.to.includes(email) && mailSubject(m).startsWith("Confirmation de réservation")).length).toBe(1);

      // Marquer le rappel comme traité : plus aucun bandeau, aucun email.
      const before = sink.mails.length;
      await remind.locator("[data-bounce-dismiss]").click();
      await expect(page.locator("[data-bounce-flash]")).toHaveText("Marqué comme traité.");
      await expect(page.locator("[data-email-bounced]")).toHaveCount(0);
      expect(sink.mails.length).toBe(before);
      expect(await bouncesOf(dossierId)).toEqual([]);

      await page.goto("/admin");
      await expect(page.locator("[data-email-bounces] li").filter({ hasText: "Bandeau" })).toHaveCount(0);
      await expect(page.locator("[data-email-bounces] li").filter({ hasText: `Plus tard ${STAMP}` })).toHaveCount(1);
      expect(dialog).toBe(false);
    } finally {
      await sink.stop();
    }
  });
});
