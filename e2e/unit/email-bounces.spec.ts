import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { startSmtpSink, type CapturedMail } from "../helpers/smtp-sink";
import { mailBody, mailPlainText, mailSubject } from "../helpers/mail-body";
import { deleteOrphanDossiers } from "../helpers/dossier";

/**
 * Emails refusés, logique serveur (`lib/email-bounces.ts`) via une sonde tsx (arguments des server
 * actions chiffrés par Next) : « Renvoyer la confirmation », renvoi de CHAQUE type d'email refusé
 * depuis l'état actuel du Dossier, « Marquer comme traité », isolation multi-tenant, dédoublonnage.
 * Données : Dossiers au voyageur unique par cas, factures/avoirs et vendeur restaurés, tout supprimé.
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string; rivalTenantId: string; rivalRoomId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const STAMP = Date.now().toString(36);
const mail = (label: string) => `bnc-${label}-${STAMP}@example.com`;
const SELLER = ["legal_name", "siret", "legal_address", "vat_regime", "vat_number", "invoicing_enabled"] as const;
const created: string[] = [];
let saved: Record<string, unknown>;

const isoDay = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

async function insertDossier(
  label: string,
  rooms: ("pending" | "confirmed" | "cancelled" | "completed")[],
  opts: { tenantId?: string; roomId?: string; checkIn?: string; checkOut?: string; payment?: string } = {},
) {
  const tenantId = opts.tenantId ?? ctx.tenantId;
  const [checkIn, checkOut] = [opts.checkIn ?? "2036-05-10", opts.checkOut ?? "2036-05-12"];
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [tenantId, checkIn, checkOut, `Voyageur <b>${label}</b> ${STAMP}`, mail(label)],
  );
  const dossierId = rows[0].id as string;
  created.push(dossierId);
  for (const [i, status] of rooms.entries()) {
    await pool.query(
      `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source, created_at)
       VALUES ($1, $2, $3, $4, $5, '180.00', $6, $7, $8, 2, 'direct', now() + ($9 || ' milliseconds')::interval)`,
      [tenantId, dossierId, opts.roomId ?? ctx.apiRoomId, checkIn, checkOut, status, `Voyageur <b>${label}</b> ${STAMP}`, mail(label), String(i)],
    );
  }
  let paymentId: string | null = null;
  if (opts.payment) {
    const p = await pool.query(
      `INSERT INTO payments (tenant_id, dossier_id, stripe_session_id, amount, currency, status) VALUES ($1, $2, $3, '180.00', 'eur', $4) RETURNING id`,
      [tenantId, dossierId, `cs_bnc_${label}_${STAMP}`, opts.payment],
    );
    paymentId = p.rows[0].id;
  }
  return { dossierId, paymentId };
}

async function bounce(tenantId: string, dossierId: string, kind: string, subject = "") {
  const { rows } = await pool.query(
    `INSERT INTO email_bounces (tenant_id, dossier_id, kind, subject, reason, transient) VALUES ($1, $2, $3, $4, '550 LPN007_510', true) RETURNING id`,
    [tenantId, dossierId, kind, subject],
  );
  return rows[0].id as string;
}

test.beforeAll(async () => {
  saved = (await pool.query(`SELECT ${SELLER.join(", ")} FROM tenants WHERE id = $1`, [ctx.tenantId])).rows[0];
});

test.afterAll(async () => {
  await pool.query("DELETE FROM invoices WHERE dossier_id = ANY($1::uuid[]) AND kind = 'credit_note'", [created]);
  await pool.query("DELETE FROM invoices WHERE dossier_id = ANY($1::uuid[])", [created]);
  await pool.query("DELETE FROM invoice_counters WHERE tenant_id = $1", [ctx.tenantId]);
  await pool.query("DELETE FROM refunds WHERE dossier_id = ANY($1::uuid[])", [created]);
  await pool.query("DELETE FROM payments WHERE dossier_id = ANY($1::uuid[])", [created]);
  await pool.query("DELETE FROM bookings WHERE dossier_id = ANY($1::uuid[])", [created]);
  await pool.query("DELETE FROM dossiers WHERE id = ANY($1::uuid[])", [created]); // email_bounces : cascade
  await deleteOrphanDossiers(pool);
  await pool.query(`UPDATE tenants SET ${SELLER.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [ctx.tenantId, ...SELLER.map((c) => saved[c])]);
  await pool.end();
});

test("renvoi de chaque email refusé (état actuel du Dossier), « traité », isolation, dédoublonnage", async () => {
  test.setTimeout(90_000);
  await pool.query(
    "UPDATE tenants SET legal_name = 'Appart Test SARL', siret = '12345678900012', legal_address = '1 rue des Oliviers\n84220 Gordes', vat_regime = 'franchise', vat_number = NULL, invoicing_enabled = true WHERE id = $1",
    [ctx.tenantId],
  );
  const hotel = (await pool.query("SELECT name FROM tenants WHERE id = $1", [ctx.tenantId])).rows[0].name as string;

  const conf = await insertDossier("conf", ["confirmed"]);
  const modif = await insertDossier("modif", ["confirmed", "pending"]);
  const remind = await insertDossier("remind", ["confirmed"]);
  const other = await insertDossier("other", ["confirmed"]);
  const cancel = await insertDossier("cancel", ["cancelled", "cancelled"], { payment: "paid" });
  const expired = await insertDossier("expired", ["cancelled"], { payment: "expired" });
  const partial = await insertDossier("partial", ["confirmed", "cancelled"]);
  const refund = await insertDossier("refund", ["confirmed"], { payment: "paid" });
  await pool.query(
    `INSERT INTO refunds (tenant_id, dossier_id, payment_id, amount, status, idempotency_key) VALUES ($1, $2, $3, '25.00', 'succeeded', $4)`,
    [ctx.tenantId, refund.dossierId, refund.paymentId, randomUUID()],
  );
  const past = await insertDossier("past", ["completed"], { checkIn: isoDay(-12), checkOut: isoDay(-10) });
  const started = await insertDossier("started", ["confirmed"], { checkIn: isoDay(-1), checkOut: isoDay(2) });
  const pending = await insertDossier("pending", ["pending"]);
  const rival = await insertDossier("rival", ["confirmed"], { tenantId: ctx.rivalTenantId, roomId: ctx.rivalRoomId });

  const ownBounces = {
    confirmation: await bounce(ctx.tenantId, conf.dossierId, "confirmation"),
    modification: await bounce(ctx.tenantId, modif.dossierId, "modification"),
    reminder: await bounce(ctx.tenantId, remind.dossierId, "reminder"),
    other: await bounce(ctx.tenantId, other.dossierId, "other"),
    cancellation: await bounce(ctx.tenantId, cancel.dossierId, "cancellation"),
    cancellationExpired: await bounce(ctx.tenantId, expired.dossierId, "cancellation"),
    partial: await bounce(ctx.tenantId, partial.dossierId, "partial_cancellation"),
    refund: await bounce(ctx.tenantId, refund.dossierId, "refund"),
    thank_you: await bounce(ctx.tenantId, past.dossierId, "thank_you"),
    pastReminder: await bounce(ctx.tenantId, past.dossierId, "reminder"),
    startedReminder: await bounce(ctx.tenantId, started.dossierId, "reminder"),
  };
  const dismissBounce = await bounce(ctx.tenantId, cancel.dossierId, "modification");
  const rivalBounce = await bounce(ctx.rivalTenantId, rival.dossierId, "confirmation");

  const sink = await startSmtpSink();
  try {
    const { stdout } = await promisify(execFile)(
      "npx",
      [
        "tsx",
        path.join(__dirname, "email-bounces-probe.ts"),
        JSON.stringify({
          tenantA: ctx.tenantId,
          confirmed: conf.dossierId,
          pending: pending.dossierId,
          rival: rival.dossierId,
          rivalBounce,
          unknown: randomUUID(),
          ownBounces,
          dismissBounce,
          pastDossier: past.dossierId,
          hotel,
        }),
      ],
      { encoding: "utf8", timeout: 60_000, env: { ...process.env, DEMO_TENANT_SLUG: "" } },
    );
    const r = JSON.parse(stdout.trim().split("\n").pop()!);
    const to = (label: string): CapturedMail[] => sink.mails.filter((m) => m.to.includes(mail(label)));
    const only = (label: string) => {
      const ms = to(label);
      expect(ms, label).toHaveLength(1);
      return ms[0];
    };

    // « Renvoyer la confirmation » : refus sans email pour autre tenant, en attente, inconnu, invalide.
    expect(r.confRival.error).toBeTruthy();
    expect(r.confPending.error).toContain("Aucune chambre confirmée");
    expect(r.confUnknown.error).toBeTruthy();
    expect(r.confNotUuid).toEqual({ error: "Dossier introuvable." });

    // Isolation : refus d'un autre tenant introuvable, toujours en base, rien envoyé chez lui.
    expect(r.resendRival).toEqual({ error: "Email refusé introuvable." });
    expect(r.dismissRival).toEqual({ error: "Email refusé introuvable." });
    expect(r.resendNotUuid).toEqual({ error: "Email refusé introuvable." });
    expect(to("rival")).toHaveLength(0);
    expect((await pool.query("SELECT 1 FROM email_bounces WHERE id = $1", [rivalBounce])).rows).toHaveLength(1);
    // « Traité » : supprimé, une seconde fois introuvable.
    expect(r.dismissOwn).toEqual({ ok: true, dossierId: cancel.dossierId });
    expect(r.dismissAgain.error).toBeTruthy();

    // Chaque type renvoyé = le même type d'email, à jour.
    expect(r.resend_confirmation).toMatchObject({ ok: true, email: mail("conf") });
    expect(mailSubject(only("conf"))).toMatch(/^Confirmation de réservation/);
    expect(r.resend_modification).toMatchObject({ ok: true, email: mail("modif") });
    expect(mailSubject(only("modif"))).toMatch(/^Votre réservation a été modifiée/);
    expect(r.resend_reminder).toMatchObject({ ok: true });
    expect(mailSubject(only("remind"))).toMatch(/^Rappel : votre séjour dans \d+ jours/);
    expect(r.resend_other).toMatchObject({ ok: true });
    expect(mailSubject(only("other"))).toMatch(/^Confirmation de réservation/);
    expect(r.resend_cancellation).toMatchObject({ ok: true });
    const cancelMail = only("cancel");
    expect(mailSubject(cancelMail)).toMatch(/^Réservation annulée/);
    expect(mailPlainText(cancelMail)).toContain("Motif : Annulée par l'établissement");
    expect(mailPlainText(only("expired"))).toContain("Motif : Paiement non finalisé");
    expect(r.resend_partial).toMatchObject({ ok: true });
    expect(mailSubject(only("partial"))).toMatch(/^Annulation partielle/);
    expect(r.resend_refund).toMatchObject({ ok: true, email: mail("refund") });
    expect(mailSubject(only("refund"))).toMatch(/^Remboursement de 25,00 € pour votre réservation/);
    // Séjour passé : remerciement + facture + avoir ; le rappel n'a plus de sens.
    expect(r.resend_thank_you).toMatchObject({ ok: true });
    expect(r.resend_pastReminder.error).toContain("Aucune chambre confirmée");
    expect(r.resend_startedReminder.error).toContain("Le séjour a commencé");
    expect(to("started")).toHaveLength(0);
    expect(r.resend_invoice).toMatchObject({ ok: true });
    expect(r.resend_credit_note).toMatchObject({ ok: true });
    const pastSubjects = to("past").map(mailSubject);
    expect(pastSubjects.filter((s) => s.startsWith("Merci pour votre séjour"))).toHaveLength(1);
    expect(pastSubjects.filter((s) => s.startsWith(`Votre facture ${r.invoiceNumber}`))).toHaveLength(1);
    // Avoir : envoyé à son émission, puis renvoyé.
    expect(pastSubjects.filter((s) => s.startsWith(`Votre avoir ${r.creditNumber}`))).toHaveLength(2);
    // Tous en HTML + texte, nom du voyageur échappé dans le HTML.
    for (const m of to("conf")) {
      // Nom encodé (accent de « Hôtel Test ») : =?UTF-8?Q?H=C3=B4tel_Test_via_DirectLoc?=
      expect(m.raw).toMatch(/^From: .*via[ _]DirectLoc.* <test@directloc\.test>/m);
      expect(m.raw).toMatch(/multipart\/alternative/);
      expect(mailPlainText(m)).not.toMatch(/<(table|td|p|h2|div)[\s>]/);
      expect(mailPlainText(m)).toContain("Réservation confirmée");
      // Confirmation : salué par son prénom (« À …, Voyageur. ») ; le reste du nom piégé n'est jamais interprété.
      expect(mailBody(m)).toMatch(/Voyageur(\.| &lt;b&gt;conf&lt;\/b&gt;)/);
      expect(mailBody(m)).not.toContain("<b>conf</b>");
    }

    // Renvoi réussi = refus supprimé ; échec = refus conservé.
    const left = (await pool.query("SELECT id, kind FROM email_bounces WHERE dossier_id = ANY($1::uuid[]) AND tenant_id = $2", [created, ctx.tenantId])).rows;
    const kept = new Set([ownBounces.pastReminder, ownBounces.startedReminder]);
    expect(left.filter((b) => kept.has(b.id))).toHaveLength(2);
    // Plus la ligne du test de dédoublonnage (rappel du Dossier « conf »), rien d'autre.
    expect(left.filter((b) => !kept.has(b.id)).map((b) => b.kind)).toEqual(["reminder"]);
    // Même email refusé deux fois : une ligne, dernière cause.
    expect(r.dedupe).toEqual([{ reason: "second", transient: false }]);
  } finally {
    await sink.stop();
  }
});
