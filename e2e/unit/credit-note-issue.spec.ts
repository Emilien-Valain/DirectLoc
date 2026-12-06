import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

/**
 * Spécification : Tests de non-régression > Facturation > Avoirs (intégration)
 * Référence : .scratch/facturation/issues/05-avoirs.md, ADR-0014
 *
 * `creditRefund`, `creditLostDispute`, `issueManualCreditNote`, `cancelDossierInvoice` appelés par une
 * sonde (sous-processus tsx) contre la DB de test : un tenant assujetti et un hôtel démo créés pour
 * l'occasion, supprimés à la fin avec leurs factures, avoirs et compteurs.
 */

const ctx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8")) as {
  rivalTenantId: string;
};

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const STAMP = Date.now().toString(36);
const DEMO_SLUG = `cn-demo-${STAMP}`;

function probe(args: string[], env: Record<string, string> = {}) {
  const out = execFileSync("npx", ["tsx", path.join(__dirname, "credit-note-probe.ts"), ...args], {
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, ...env },
  });
  return JSON.parse(out.trim().split("\n").pop()!);
}

const ids = { tenant: "", room: "", demo: "", demoRoom: "", rivalDossiers: [] as string[] };

async function tenant(slug: string, regime: "assujetti" | "franchise") {
  const { rows } = await pool.query(
    `INSERT INTO tenants (slug, name, config, legal_name, legal_form, siret, legal_address, vat_regime, vat_number)
     VALUES ($1, 'Hôtel Avoir', '{"email":"hotel@example.com"}', 'Avoir Test SARL', 'SARL', '12345678900011',
             E'1 place du Test\\n85000 La Roche', $2, $3) RETURNING id`,
    [slug, regime, regime === "assujetti" ? "FR12345678901" : null],
  );
  const t = rows[0].id as string;
  const prop = (await pool.query("INSERT INTO properties (tenant_id, name) VALUES ($1, 'P') RETURNING id", [t])).rows[0].id;
  const room = (
    await pool.query(
      "INSERT INTO rooms (tenant_id, property_id, name, slug, price_per_night) VALUES ($1, $2, 'Chambre Verte', $3, '100') RETURNING id",
      [t, prop, `verte-${STAMP}`],
    )
  ).rows[0].id as string;
  return { t, room };
}

/**
 * Dossier payé en ligne : 200 € d'hébergement + 30 € d'Extra (10 %), 20 € de parking (20 %),
 * 4 € de taxe de séjour = 254 €.
 */
async function paidDossier(tenantId = ids.tenant, roomId = ids.room) {
  const dossierId = (
    await pool.query(
      `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
       VALUES ($1, '2037-05-10', '2037-05-12', 'Paul Avoir', 'paul-avoir@example.com') RETURNING id`,
      [tenantId],
    )
  ).rows[0].id as string;
  const bookingId = (
    await pool.query(
      `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
       VALUES ($1, $2, $3, '2037-05-10', '2037-05-12', '254.00', 'confirmed', 'Paul Avoir', 'paul-avoir@example.com', 2, 'direct') RETURNING id`,
      [tenantId, dossierId, roomId],
    )
  ).rows[0].id as string;
  await pool.query(
    `INSERT INTO booking_lines (booking_id, kind, label, unit, unit_price, vat_rate, quantity, total) VALUES
     ($1, 'extra', 'Petit-déjeuner', 'per_guest', '15.00', '10', 2, '30.00'),
     ($1, 'fee', 'Parking', 'per_stay', '20.00', '20', 1, '20.00'),
     ($1, 'tax', 'Taxe de séjour', 'per_guest_night', '1.00', NULL, 4, '4.00')`,
    [bookingId],
  );
  const paymentId = (
    await pool.query(
      `INSERT INTO payments (tenant_id, dossier_id, amount, status, stripe_payment_id) VALUES ($1, $2, '254.00', 'paid', $3) RETURNING id`,
      [tenantId, dossierId, `pi_cn_${STAMP}_${dossierId.slice(0, 8)}`],
    )
  ).rows[0].id as string;
  return { dossierId, paymentId, tenantId };
}

let rk = 0;
async function refund(
  d: { dossierId: string; paymentId: string; tenantId: string },
  amount: string,
  o: { status?: string; createdAt?: string; bookingId?: string } = {},
) {
  const key = `cn_${STAMP}_${++rk}`;
  return (
    await pool.query(
      `INSERT INTO refunds (tenant_id, dossier_id, payment_id, amount, status, stripe_refund_id, idempotency_key, created_at, booking_id)
       VALUES ($1, $2, $3, $4, $5, $6, $6, COALESCE($7::timestamp, now()), $8) RETURNING id`,
      [d.tenantId, d.dossierId, d.paymentId, amount, o.status ?? "succeeded", `re_${key}`, o.createdAt ?? null, o.bookingId ?? null],
    )
  ).rows[0].id as string;
}

/** Ajoute au Dossier une chambre annulée de 146 € et porte le paiement à 400 € (payé avant l'annulation). */
async function cancelledRoom(d: { dossierId: string; paymentId: string; tenantId: string }) {
  const bookingId = (
    await pool.query(
      `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
       VALUES ($1, $2, $3, '2037-05-10', '2037-05-12', '146.00', 'cancelled', 'Paul Avoir', 'paul-avoir@example.com', 1, 'direct') RETURNING id`,
      [d.tenantId, d.dossierId, ids.room],
    )
  ).rows[0].id as string;
  await pool.query("UPDATE payments SET amount = '400.00' WHERE id = $1", [d.paymentId]);
  return bookingId;
}

const invoiceOf = async (dossierId: string) =>
  (
    await pool.query(
      `SELECT snapshot->'rooms' AS rooms, snapshot->'totals' AS totals, snapshot->>'paidAt' AS "paidAt"
       FROM invoices WHERE dossier_id = $1 AND kind = 'invoice'`,
      [dossierId],
    )
  ).rows[0] as {
    rooms: { name: string; lines: { kind: string; vatRate: number | null; totalCents: number }[] }[];
    totals: { byRate: { rate: number; htCents: number; vatCents: number; ttcCents: number }[]; totalCents: number; touristTaxCents: number };
    paidAt: string | null;
  };

const docsOf = async (dossierId: string) =>
  (
    await pool.query(
      `SELECT id, kind, number, seq, demo, credits_invoice_id, refund_id, dispute_id, cancelled_at,
              (snapshot->'totals'->>'totalCents')::int AS total, snapshot->>'creditReason' AS reason
       FROM invoices WHERE dossier_id = $1 ORDER BY issued_at, kind, seq`,
      [dossierId],
    )
  ).rows;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const a = await tenant(`cn-${STAMP}`, "assujetti");
  const demo = await tenant(DEMO_SLUG, "franchise");
  Object.assign(ids, { tenant: a.t, room: a.room, demo: demo.t, demoRoom: demo.room });
});

test.afterAll(async () => {
  const tenants = [ids.tenant, ids.demo].filter(Boolean);
  await pool.query("DELETE FROM invoices WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM invoice_counters WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM disputes WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM refunds WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM payments WHERE tenant_id = ANY($1::uuid[]) OR dossier_id = ANY($2::uuid[])", [tenants, ids.rivalDossiers]);
  await pool.query("DELETE FROM booking_lines WHERE booking_id IN (SELECT id FROM bookings WHERE tenant_id = ANY($1::uuid[]))", [tenants]);
  await pool.query("DELETE FROM bookings WHERE tenant_id = ANY($1::uuid[]) OR dossier_id = ANY($2::uuid[])", [tenants, ids.rivalDossiers]);
  await pool.query("DELETE FROM dossiers WHERE tenant_id = ANY($1::uuid[]) OR id = ANY($2::uuid[])", [tenants, ids.rivalDossiers]);
  await pool.query("DELETE FROM rooms WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM properties WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM tenants WHERE id = ANY($1::uuid[])", [tenants]);
  expect((await pool.query("SELECT count(*)::int AS n FROM tenants WHERE id = ANY($1::uuid[])", [tenants])).rows[0].n).toBe(0);
  await pool.end();
});

test("remboursement partiel puis total : 2 avoirs, total crédité = facturé, facture soldée ; rejeu simultané → aucun doublon", async () => {
  const d = await paidDossier();
  const inv = probe(["issue", ids.tenant, d.dossierId]);
  expect(inv).toMatchObject({ ok: true, created: true });

  const r1 = await refund(d, "100.00");
  // Trois livraisons simultanées du même remboursement (webhook rejoué + app) → un seul avoir.
  const first = probe(["refund", ids.tenant, r1, r1, r1]);
  expect(first.filter((x: { created: boolean }) => x.created)).toHaveLength(1);
  expect(new Set(first.map((x: { number: string }) => x.number)).size).toBe(1);
  expect(first[0].number).toMatch(/^A-\d{4}-0001$/);
  expect(probe(["refund", ids.tenant, r1])).toMatchObject([{ ok: true, created: false, number: first[0].number }]);

  const r2 = await refund(d, "154.00");
  expect(probe(["refund", ids.tenant, r2])).toMatchObject([{ ok: true, created: true, seq: 2 }]);

  const docs = await docsOf(d.dossierId);
  expect(docs.map((x) => [x.kind, x.total])).toEqual([
    ["invoice", 25400],
    ["credit_note", -10000],
    ["credit_note", -15400],
  ]);
  expect(docs[1]).toMatchObject({ credits_invoice_id: inv.id, refund_id: r1 });
  expect(docs[2]).toMatchObject({ credits_invoice_id: inv.id, refund_id: r2 });
  expect(docs[1].reason).toMatch(/^Remboursement du /);
  expect(docs[0].cancelled_at).not.toBeNull();
  expect(docs[1].total + docs[2].total).toBe(-docs[0].total);

  // PDF de l'avoir : référence à la facture, montant négatif.
  const text = probe(["pdf", ids.tenant, docs[1].id]) as string;
  expect(text).toContain("AVOIR");
  expect(text).toContain(`Avoir sur la facture ${inv.number}`);
  expect(text).toContain("-100,00 €");
});

test("remboursement avant émission → pas d'avoir, la facture reste en vigueur ; en cours / échoué → rien", async () => {
  const d = await paidDossier();
  const early = await refund(d, "50.00", { createdAt: "2020-01-01T00:00:00" });
  probe(["issue", ids.tenant, d.dossierId]);
  expect(probe(["refund", ids.tenant, early])).toEqual([{ ok: false, reason: "no_invoice" }]);
  const pending = await refund(d, "20.00", { status: "pending" });
  const failed = await refund(d, "20.00", { status: "failed" });
  expect(probe(["refund", ids.tenant, pending, failed])).toEqual([
    { ok: false, reason: "not_found" },
    { ok: false, reason: "not_found" },
  ]);
  const docs = await docsOf(d.dossierId);
  expect(docs.map((x) => x.kind)).toEqual(["invoice"]);
  expect(docs[0].cancelled_at).toBeNull();
  // Le remboursement antérieur est déduit de la facture (remise), pas les mouvements postérieurs.
  expect(docs[0].total).toBe(20400);
});

test("remboursement partiel avant émission (geste, chambre maintenue) → facture au net : remise négative par taux, acquittée ; remboursement après → avoir sur le net", async () => {
  const d = await paidDossier();
  await refund(d, "30.00", { createdAt: "2020-01-01T00:00:00" });
  const inv = probe(["issue", ids.tenant, d.dossierId]);
  expect(inv).toMatchObject({ ok: true, created: true });
  const s = await invoiceOf(d.dossierId);
  const remise = s.rooms.at(-1)!;
  expect(remise.name).toBe("Remise");
  expect(remise.lines.every((l) => l.kind === "discount" && l.totalCents < 0 && l.vatRate !== null)).toBe(true);
  expect(remise.lines.reduce((n, l) => n + l.totalCents, 0)).toBe(-3000);
  expect(s.totals.totalCents).toBe(22400);
  expect(s.totals.touristTaxCents).toBe(400);
  for (const r of s.totals.byRate) expect(r.htCents + r.vatCents).toBe(r.ttcCents);
  // Payé 254 €, remboursé 30 € : rien à payer, facture de 224 € acquittée (cohérent avec dossierMoney).
  expect(s.paidAt).not.toBeNull();
  expect(probe(["refund", ids.tenant, await refund(d, "10.00")])).toMatchObject([{ ok: true, created: true }]);
  // Le reste créditable est le net (224 €) : solder ne crédite que 214 €.
  expect(probe(["cancel", ids.tenant, d.dossierId])).toMatchObject({ ok: true, created: true });
  expect((await docsOf(d.dossierId)).map((x) => x.total)).toEqual([22400, -1000, -21400]);
  const text = probe(["pdf", ids.tenant, inv.id]) as string;
  expect(text).toContain("REMISE");
  expect(text).toContain("Remise (geste commercial)");
  expect(text).not.toContain("0 voyageur");
});

test("remboursement d'une chambre annulée avant émission → jamais déduit une 2e fois ; retenue d'annulation + geste → seul le geste est déduit", async () => {
  // Remboursement lié à la chambre annulée : la facture ne porte que la chambre maintenue, sans remise.
  const a = await paidDossier();
  const ca = await cancelledRoom(a);
  await refund(a, "146.00", { createdAt: "2020-01-01T00:00:00", bookingId: ca });
  expect(probe(["issue", ids.tenant, a.dossierId])).toMatchObject({ ok: true, created: true });
  let s = await invoiceOf(a.dossierId);
  expect(s.rooms.map((r) => r.name)).toEqual(["Chambre Verte"]);
  expect(s.totals.totalCents).toBe(25400);
  expect(s.paidAt).not.toBeNull();

  // Même chose sans lien vers la chambre : le trop-perçu absorbe le remboursement.
  const b = await paidDossier();
  await cancelledRoom(b);
  await refund(b, "146.00", { createdAt: "2020-01-01T00:00:00" });
  probe(["issue", ids.tenant, b.dossierId]);
  expect((await invoiceOf(b.dossierId)).totals.totalCents).toBe(25400);

  // Annulation avec retenue (100 € rendus sur 146 €) puis geste de 20 € : seul le geste est déduit.
  const c = await paidDossier();
  const cc = await cancelledRoom(c);
  await refund(c, "100.00", { createdAt: "2020-01-01T00:00:00", bookingId: cc });
  await refund(c, "20.00", { createdAt: "2020-01-02T00:00:00" });
  probe(["issue", ids.tenant, c.dossierId]);
  s = await invoiceOf(c.dossierId);
  expect(s.totals.totalCents).toBe(23400);
  expect(s.rooms.at(-1)!.name).toBe("Remise");
});

test("tout remboursé avant émission (montant net 0) → aucune facture, aucun numéro consommé ; litige perdu avant émission → déduit", async () => {
  const counter = async () =>
    (await pool.query("SELECT last FROM invoice_counters WHERE tenant_id = $1 AND kind = 'invoice'", [ids.tenant])).rows[0]?.last ?? 0;
  const before = await counter();
  const d = await paidDossier();
  await refund(d, "254.00", { createdAt: "2020-01-01T00:00:00" });
  expect(probe(["issue", ids.tenant, d.dossierId])).toEqual({ ok: false, reason: "refunded" });
  expect(await docsOf(d.dossierId)).toEqual([]);
  expect(await counter()).toBe(before);

  const l = await paidDossier();
  await pool.query(
    `INSERT INTO disputes (tenant_id, dossier_id, payment_id, stripe_dispute_id, amount, reason, status, closed_at)
     VALUES ($1, $2, $3, $4, '54.00', 'fraudulent', 'lost', '2020-01-01')`,
    [l.tenantId, l.dossierId, l.paymentId, `dp_cn_${STAMP}_${++rk}`],
  );
  probe(["issue", ids.tenant, l.dossierId]);
  expect((await invoiceOf(l.dossierId)).totals.totalCents).toBe(20000);
});

test("Dossier jamais facturé : remboursement sans avoir ; remboursement au-delà du facturé → avoir plafonné au reste", async () => {
  const none = await paidDossier();
  expect(probe(["refund", ids.tenant, await refund(none, "30.00")])).toEqual([{ ok: false, reason: "no_invoice" }]);
  expect(await docsOf(none.dossierId)).toEqual([]);

  const d = await paidDossier();
  probe(["issue", ids.tenant, d.dossierId]);
  expect(probe(["manual", ids.tenant, d.dossierId, "25000"])).toMatchObject([{ ok: true, created: true }]);
  // Reste 4 € : un remboursement de 50 € ne crédite que 4 €, puis plus rien.
  expect(probe(["refund", ids.tenant, await refund(d, "50.00")])).toMatchObject([{ ok: true, created: true }]);
  expect(probe(["refund", ids.tenant, await refund(d, "10.00")])).toEqual([{ ok: false, reason: "no_invoice" }]);
  const docs = await docsOf(d.dossierId);
  expect(docs.map((x) => x.total)).toEqual([25400, -25000, -400]);
});

test("avoir manuel : au-delà du reste, 0 ou négatif refusé ; deux avoirs simultanés qui dépassent ensemble → un seul passe", async () => {
  const d = await paidDossier();
  expect(probe(["manual", ids.tenant, d.dossierId, "1000"])).toEqual([{ ok: false, reason: "no_invoice" }]);
  probe(["issue", ids.tenant, d.dossierId]);
  expect(probe(["manual", ids.tenant, d.dossierId, "25401"])).toEqual([{ ok: false, reason: "over_remaining", remainingCents: 25400 }]);
  expect(probe(["manual", ids.tenant, d.dossierId, "0,-5,1.5"])).toEqual([
    { ok: false, reason: "invalid_amount", remainingCents: 25400 },
    { ok: false, reason: "invalid_amount", remainingCents: 25400 },
    { ok: false, reason: "invalid_amount", remainingCents: 25400 },
  ]);
  const both = probe(["manual", ids.tenant, d.dossierId, "15000,15000"]);
  expect(both.filter((x: { ok: boolean }) => x.ok)).toHaveLength(1);
  expect(both.find((x: { ok: boolean }) => !x.ok)).toEqual({ ok: false, reason: "over_remaining", remainingCents: 10400 });
  expect((await docsOf(d.dossierId)).map((x) => x.total)).toEqual([25400, -15000]);
});

test("annuler la facture : avoir du restant, puis nouvelle facture (F suivante) ; ré-annulation → refusée", async () => {
  const d = await paidDossier();
  const first = probe(["issue", ids.tenant, d.dossierId]);
  probe(["manual", ids.tenant, d.dossierId, "5000"]);
  expect(probe(["cancel", ids.tenant, d.dossierId])).toMatchObject({ ok: true, created: true });
  expect(probe(["cancel", ids.tenant, d.dossierId])).toEqual({ ok: false, reason: "no_invoice" });

  const second = probe(["issue", ids.tenant, d.dossierId]);
  expect(second).toMatchObject({ ok: true, created: true });
  expect(second.id).not.toBe(first.id);
  expect(Number(second.number.slice(-4))).toBe(Number(first.number.slice(-4)) + 1);
  // Idempotent sur la nouvelle facture en vigueur.
  expect(probe(["issue", ids.tenant, d.dossierId])).toMatchObject({ created: false, id: second.id });

  const docs = await docsOf(d.dossierId);
  expect(docs.map((x) => [x.kind, x.total, !!x.cancelled_at])).toEqual([
    ["invoice", 25400, true],
    ["credit_note", -5000, false],
    ["credit_note", -20400, false],
    ["invoice", 25400, false],
  ]);
  expect(docs[2].reason).toBe("Annulation de la facture");
});

test("litige perdu après émission → avoir (un seul, même rejoué) ; litige ouvert → rien", async () => {
  const d = await paidDossier();
  probe(["issue", ids.tenant, d.dossierId]);
  const dispute = async (status: string) =>
    (
      await pool.query(
        `INSERT INTO disputes (tenant_id, dossier_id, payment_id, stripe_dispute_id, amount, reason, status, closed_at)
         VALUES ($1, $2, $3, $4, '254.00', 'fraudulent', $5, CASE WHEN $5 = 'lost' THEN now() END) RETURNING id`,
        [d.tenantId, d.dossierId, d.paymentId, `dp_cn_${STAMP}_${++rk}`, status],
      )
    ).rows[0].id as string;
  const open = await dispute("needs_response");
  expect(probe(["dispute", ids.tenant, open])).toEqual([{ ok: false, reason: "not_found" }]);
  const lost = await dispute("lost");
  const out = probe(["dispute", ids.tenant, lost, lost]);
  expect(out.filter((x: { created: boolean }) => x.created)).toHaveLength(1);
  const docs = await docsOf(d.dossierId);
  expect(docs.map((x) => [x.kind, x.total, x.dispute_id])).toEqual([
    ["invoice", 25400, null],
    ["credit_note", -25400, lost],
  ]);
  expect(docs[1].reason).toContain("Litige perdu");
});

test("isolation : Dossier, remboursement ou litige d'un autre tenant → introuvable, rien d'écrit chez lui", async () => {
  const d = await paidDossier();
  probe(["issue", ids.tenant, d.dossierId]);
  const r = await refund(d, "10.00");
  // Le tenant rival tente de créditer le Dossier et le remboursement du tenant A.
  expect(probe(["manual", ctx.rivalTenantId, d.dossierId, "1000"])).toEqual([{ ok: false, reason: "not_found" }]);
  expect(probe(["cancel", ctx.rivalTenantId, d.dossierId])).toEqual({ ok: false, reason: "not_found" });
  expect(probe(["refund", ctx.rivalTenantId, r])).toEqual([{ ok: false, reason: "not_found" }]);
  expect(probe(["manual", ids.tenant, "pas-un-uuid", "1000"])).toEqual([{ ok: false, reason: "not_found" }]);
  expect(probe(["refund", ids.tenant, "pas-un-uuid"])).toEqual([{ ok: false, reason: "not_found" }]);
  expect((await docsOf(d.dossierId)).map((x) => x.kind)).toEqual(["invoice"]);
  expect((await pool.query("SELECT count(*)::int AS n FROM invoices WHERE tenant_id = $1", [ctx.rivalTenantId])).rows[0].n).toBe(0);
});

test("démo : avoir SPÉCIMEN dans sa propre séquence", async () => {
  const d = await paidDossier(ids.demo, ids.demoRoom);
  expect(probe(["issue", ids.demo, d.dossierId], { DEMO_TENANT_SLUG: DEMO_SLUG })).toMatchObject({ ok: true });
  expect(probe(["manual", ids.demo, d.dossierId, "1000"], { DEMO_TENANT_SLUG: DEMO_SLUG })).toMatchObject([{ ok: true, demo: true, seq: 1 }]);
  expect((await pool.query("SELECT kind, demo, last FROM invoice_counters WHERE tenant_id = $1 ORDER BY kind", [ids.demo])).rows).toEqual([
    { kind: "invoice", demo: true, last: 1 },
    { kind: "credit_note", demo: true, last: 1 },
  ]);
});

test("contraintes en base : facture rattachée à une facture ou un remboursement, avoir orphelin, avoir « annulé », deux factures en vigueur → refusés", async () => {
  const d = await paidDossier();
  const inv = probe(["issue", ids.tenant, d.dossierId]);
  const insert = (kind: string, extra: Record<string, unknown>) => {
    const cols = ["tenant_id", "dossier_id", "kind", "number", "seq", "snapshot", ...Object.keys(extra)];
    const vals = [ids.tenant, d.dossierId, kind, `X-${STAMP}-${++rk}`, 9000 + rk, "{}", ...Object.values(extra)];
    return pool.query(`INSERT INTO invoices (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, vals);
  };
  const r = await refund(d, "1.00");
  await expect(insert("invoice", { credits_invoice_id: inv.id, cancelled_at: new Date() })).rejects.toMatchObject({ code: "23514" });
  await expect(insert("invoice", { refund_id: r, cancelled_at: new Date() })).rejects.toMatchObject({ code: "23514" });
  await expect(insert("credit_note", {})).rejects.toMatchObject({ code: "23514" });
  await expect(insert("credit_note", { credits_invoice_id: inv.id, cancelled_at: new Date() })).rejects.toMatchObject({ code: "23514" });
  await expect(insert("invoice", {})).rejects.toMatchObject({ code: "23505" });
  expect((await docsOf(d.dossierId)).map((x) => x.kind)).toEqual(["invoice"]);
});
