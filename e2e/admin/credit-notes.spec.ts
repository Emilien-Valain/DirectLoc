import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { confirmDialog } from "../helpers/confirm";
import { startFakeStripe, type FakeStripe } from "../helpers/fake-stripe";
import { startSmtpSink } from "../helpers/smtp-sink";
import { mailSubject } from "../helpers/mail-body";
import { sampleSnapshot } from "../helpers/invoice";

/**
 * Spécification : Tests de non-régression > Facturation > Avoirs
 * Issue `.scratch/facturation/issues/05-avoirs.md`, ADR-0014.
 *
 * Avoir automatique quand un remboursement d'un Dossier facturé devient « effectué » (tableau de bord
 * Stripe via webhook, ou bouton « Rembourser » de l'app), envoyé au voyageur avec le PDF ; avoir manuel
 * et « Annuler la facture » depuis la fiche Dossier, puis réémission. Stripe simulé, SMTP capté ; infos
 * vendeur et compte Stripe du tenant de test restaurés ; Dossiers, factures, avoirs et compteurs supprimés.
 */

const BASE_URL = "http://localhost:3001";
const CONNECT_SECRET = process.env.STRIPE_CONNECT_WEBHOOK_SECRET!;
const MAIN_ACCOUNT = "acct_test_e2e_main";

const ctx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8")) as {
  tenantId: string;
  apiRoomId: string;
  rivalTenantId: string;
};
const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const STAMP = Date.now().toString(36);
const EMAIL = `avoir-${STAMP}@example.com`;
let stripe: FakeStripe;
let sink: Awaited<ReturnType<typeof startSmtpSink>>;
let savedSeller: Record<string, unknown>;
let savedAccount: string | null;
let seq = 0;
const uid = (p: string) => `${p}_${STAMP}_${++seq}`;
const rivalIds: string[] = [];

const COLUMNS = ["legal_name", "siret", "legal_address", "vat_regime", "vat_number", "invoicing_enabled", "accommodation_vat_rate"] as const;

const sign = (payload: string) => {
  const t = Math.floor(Date.now() / 1000);
  return `t=${t},v1=${crypto.createHmac("sha256", CONNECT_SECRET).update(`${t}.${payload}`).digest("hex")}`;
};
async function send(request: APIRequestContext, type: string, object: unknown) {
  const payload = JSON.stringify({ id: uid("evt"), type, livemode: false, created: Math.floor(Date.now() / 1000), account: MAIN_ACCOUNT, data: { object } });
  return request.post(`${BASE_URL}/api/webhooks/stripe`, {
    data: payload,
    headers: { "content-type": "application/json", "stripe-signature": sign(payload) },
  });
}
const refundObj = (id: string, pi: string, amountCents: number, status = "succeeded", metadata: Record<string, string> = {}) => ({
  id, object: "refund", amount: amountCents, currency: "eur", payment_intent: pi, status, failure_reason: null, metadata,
});

/** Dossier séjour passé, une chambre confirmée de 200 €, payé en ligne sur le compte de l'hôtel. */
async function insertPaid() {
  const pi = uid("pi_test_avoir");
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
     VALUES ($1, now()::date - 3, now()::date - 1, 'Voyageur Avoir', $2) RETURNING id`,
    [ctx.tenantId, EMAIL],
  );
  const dossierId = rows[0].id as string;
  await pool.query(
    `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
     VALUES ($1, $2, $3, now()::date - 3, now()::date - 1, '200.00', 'confirmed', 'Voyageur Avoir', $4, 2, 'direct')`,
    [ctx.tenantId, dossierId, ctx.apiRoomId, EMAIL],
  );
  await pool.query(
    `INSERT INTO payments (tenant_id, dossier_id, stripe_session_id, stripe_payment_id, amount, currency, status, stripe_account_id)
     VALUES ($1, $2, $3, $4, '200.00', 'eur', 'paid', $5)`,
    [ctx.tenantId, dossierId, uid("cs_test_avoir"), pi, MAIN_ACCOUNT],
  );
  return { dossierId, pi };
}

const docsOf = async (dossierId: string) =>
  (
    await pool.query(
      `SELECT id, kind, number, refund_id, cancelled_at, (snapshot->'totals'->>'totalCents')::int AS total, snapshot->>'creditReason' AS reason
       FROM invoices WHERE dossier_id = $1 ORDER BY issued_at, kind, seq`,
      [dossierId],
    )
  ).rows as { id: string; kind: string; number: string; refund_id: string | null; cancelled_at: Date | null; total: number; reason: string | null }[];

const creditMails = () => sink.mails.filter((m) => m.to.includes(EMAIL) && mailSubject(m).startsWith("Votre avoir"));
const attachment = (raw: string) => /filename="?(avoir-A-\d{4}-\d{4}\.pdf)/.exec(raw)?.[1] ?? null;

async function openDossier(page: Page, dossierId: string) {
  await page.goto(`/admin/dossiers/${dossierId}`);
  await page.waitForLoadState("networkidle");
}
async function issueViaUi(page: Page, dossierId: string) {
  await openDossier(page, dossierId);
  await page.locator("[data-invoice-issue]").click();
  await confirmDialog(page);
  await expect(page.locator("[data-invoice-number]")).toBeVisible();
}

async function cleanup() {
  const { rows } = await pool.query("SELECT id FROM dossiers WHERE guest_email = $1", [EMAIL]);
  const ids = rows.map((r) => r.id as string);
  await pool.query("DELETE FROM invoices WHERE dossier_id = ANY($1::uuid[]) OR id = ANY($2::uuid[])", [ids, rivalIds]);
  await pool.query("DELETE FROM invoice_counters WHERE tenant_id = $1", [ctx.tenantId]);
  await pool.query("DELETE FROM refunds WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM payments WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM bookings WHERE dossier_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM dossiers WHERE id = ANY($1::uuid[])", [ids]);
  await deleteOrphanDossiers(pool);
}

test.describe.configure({ mode: "serial" });

test.describe("Admin — Avoirs", () => {
  test.beforeAll(async () => {
    stripe = await startFakeStripe();
    sink = await startSmtpSink();
    savedSeller = (await pool.query(`SELECT ${COLUMNS.join(", ")} FROM tenants WHERE id = $1`, [ctx.tenantId])).rows[0];
    savedAccount = (await pool.query("SELECT stripe_account_id FROM tenants WHERE id = $1", [ctx.tenantId])).rows[0].stripe_account_id;
    await pool.query(
      `UPDATE tenants SET legal_name = 'Mas Avoir SARL', siret = '12345678900012', legal_address = E'1 rue des Oliviers\\n84220 Gordes',
              vat_regime = 'assujetti', vat_number = 'FR12345678901', invoicing_enabled = true, accommodation_vat_rate = '10',
              stripe_account_id = $2 WHERE id = $1`,
      [ctx.tenantId, MAIN_ACCOUNT],
    );
    await cleanup();
  });
  test.beforeEach(() => {
    sink.mails.length = 0;
    stripe.refundError = null;
    stripe.refundStatus = "succeeded";
  });
  test.afterEach(cleanup);
  test.afterAll(async () => {
    await cleanup();
    await pool.query(`UPDATE tenants SET ${COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(", ")}, stripe_account_id = $${COLUMNS.length + 2} WHERE id = $1`, [
      ctx.tenantId,
      ...COLUMNS.map((c) => savedSeller[c]),
      savedAccount,
    ]);
    expect((await pool.query("SELECT count(*)::int AS n FROM dossiers WHERE guest_email = $1", [EMAIL])).rows[0].n).toBe(0);
    await stripe.close();
    await sink.stop();
    await pool.end();
  });

  test("remboursement fait dans Stripe sur un Dossier facturé : avoir + email avec le PDF ; webhook rejoué → aucun doublon ; le reste solde la facture ; tout remboursé → pas de réémission (net 0)", async ({ page, request }) => {
    const d = await insertPaid();
    await issueViaUi(page, d.dossierId);
    const [invoice] = await docsOf(d.dossierId);

    const r = refundObj(uid("re_dash"), d.pi, 7550);
    for (const type of ["refund.created", "refund.updated"]) expect((await send(request, type, r)).status()).toBe(200);
    expect((await send(request, "charge.refunded", { object: "charge", payment_intent: d.pi, refunds: { data: [r] } })).status()).toBe(200);

    let docs = await docsOf(d.dossierId);
    expect(docs.map((x) => [x.kind, x.total])).toEqual([
      ["invoice", 20000],
      ["credit_note", -7550],
    ]);
    expect(docs[1].refund_id).not.toBeNull();
    await expect.poll(() => creditMails().length).toBe(1);
    expect(mailSubject(creditMails()[0])).toMatch(new RegExp(`^Votre avoir ${docs[1].number} — `));
    expect(attachment(creditMails()[0].raw)).toBe(`avoir-${docs[1].number}.pdf`);

    await openDossier(page, d.dossierId);
    const row = page.locator(`[data-invoice-doc="${docs[1].number}"]`);
    await expect(row).toHaveAttribute("data-invoice-kind", "credit_note");
    await expect(row.locator("[data-invoice-amount]")).toHaveText(/^-75,50\s€$/);
    await expect(page.locator("[data-invoice-remaining]")).toHaveText(/^124,50\s€$/);
    const pdf = await page.request.get(`/api/admin/invoices/${docs[1].id}/pdf`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toContain("application/pdf");

    // Le reste : facture soldée (« Annulée »), le Dossier peut recevoir une nouvelle facture.
    const rest = refundObj(uid("re_dash"), d.pi, 12450);
    await send(request, "refund.updated", rest);
    await send(request, "refund.updated", rest);
    docs = await docsOf(d.dossierId);
    expect(docs.map((x) => x.total)).toEqual([20000, -7550, -12450]);
    expect(docs[0].cancelled_at).not.toBeNull();
    await expect.poll(() => creditMails().length).toBe(2);

    await openDossier(page, d.dossierId);
    await expect(page.locator(`[data-invoice-doc="${invoice.number}"] [data-invoice-cancelled]`)).toHaveText("Annulée");
    await expect(page.locator("[data-invoice-number]")).toHaveCount(0);
    // Tout a été remboursé : une nouvelle facture serait à 0 € → pas d'« Émettre maintenant » (ADR-0014).
    await expect(page.locator("[data-invoice-issue]")).toHaveCount(0);
    await expect(page.locator('[data-invoice-blocked="refunded"]')).toContainText("entièrement remboursé");
    // Facture annulée : le destinataire redevient modifiable.
    await expect(page.locator("[data-billing-locked]")).toHaveCount(0);
  });

  test("« Rembourser » depuis la fiche d'un Dossier facturé : avoir immédiat si Stripe l'effectue ; en cours → avoir quand le webhook le confirme", async ({ page, request }) => {
    const d = await insertPaid();
    await issueViaUi(page, d.dossierId);

    await page.locator("[data-refund-open]").click();
    const dialog = page.locator("dialog[data-refund-dialog][open]");
    await dialog.locator('input[name="amount"]').fill("40");
    await dialog.locator("[data-refund-submit]").click();
    await expect(page).toHaveURL(/\?rembourse=1$/);
    await expect(page.locator('[data-invoice-kind="credit_note"]')).toHaveCount(1);
    await expect(page.locator('[data-invoice-kind="credit_note"] [data-invoice-amount]')).toHaveText(/^-40,00\s€$/);

    stripe.refundStatus = "pending";
    await page.locator("[data-refund-open]").click();
    await dialog.locator('input[name="amount"]').fill("10");
    await dialog.locator("[data-refund-submit]").click();
    await expect
      .poll(async () => (await pool.query("SELECT count(*)::int AS n FROM refunds WHERE dossier_id = $1", [d.dossierId])).rows[0].n)
      .toBe(2);
    expect((await docsOf(d.dossierId)).filter((x) => x.kind === "credit_note")).toHaveLength(1);

    const pending = (await pool.query("SELECT stripe_refund_id FROM refunds WHERE dossier_id = $1 AND status = 'pending'", [d.dossierId])).rows[0].stripe_refund_id;
    expect((await send(request, "refund.updated", refundObj(pending, d.pi, 1000, "succeeded", { dossierId: d.dossierId }))).status()).toBe(200);
    expect((await docsOf(d.dossierId)).map((x) => x.total)).toEqual([20000, -4000, -1000]);
  });

  test("avoir manuel : au-delà du reste, montant invalide, sans motif → refusé dans le dialog ; motif hostile affiché échappé ; puis « Annuler la facture » et réémission", async ({ page }) => {
    const d = await insertPaid();
    await issueViaUi(page, d.dossierId);
    let dialogs = 0;
    page.on("dialog", () => dialogs++);

    const open = async () => {
      await page.locator("[data-credit-open]").click();
      const dlg = page.locator("dialog[open]:has([data-credit-dialog])");
      await expect(dlg.locator("[data-credit-cap]")).toHaveText(/^200,00\s€$/);
      return dlg;
    };
    const dlg = await open();
    await dlg.locator('input[name="amount"]').fill("200,01");
    await dlg.locator('textarea[name="reason"]').fill("Trop");
    await confirmDialog(page);
    await expect(dlg.getByRole("alert")).toHaveText(/C'est plus que ce qui reste à créditer sur la facture\. Au plus 200,00\s€\./);
    for (const bad of ["0", "-5", "abc", "1,234"]) {
      await dlg.locator('input[name="amount"]').fill(bad);
      await confirmDialog(page);
      await expect(dlg.getByRole("alert")).toContainText("Montant invalide");
    }
    await dlg.locator('input[name="amount"]').fill("30");
    await dlg.locator('textarea[name="reason"]').fill("   ");
    await confirmDialog(page);
    await expect(dlg.getByRole("alert")).toContainText("Indiquez le motif");
    expect((await docsOf(d.dossierId)).map((x) => x.kind)).toEqual(["invoice"]);

    await dlg.locator('textarea[name="reason"]').fill("<script>alert(1)</script> geste");
    await confirmDialog(page);
    await expect(page.locator('[data-invoice-kind="credit_note"] [data-credit-reason]')).toHaveText("<script>alert(1)</script> geste");
    await expect(page.locator("[data-invoice-remaining]")).toHaveText(/^170,00\s€$/);
    await expect.poll(() => creditMails().length).toBe(1);

    // Annuler la facture : avoir du restant, puis « Émettre maintenant » donne une nouvelle facture.
    await page.locator("[data-invoice-cancel]").click();
    await expect(page.locator("dialog[open]:has([data-cancel-invoice-dialog])")).toContainText("170,00");
    await page.locator('dialog[open] textarea[name="reason"]').fill("Erreur de destinataire");
    await confirmDialog(page);
    await expect(page.locator("[data-invoice-issue]")).toBeVisible();
    let docs = await docsOf(d.dossierId);
    expect(docs.map((x) => [x.kind, x.total])).toEqual([
      ["invoice", 20000],
      ["credit_note", -3000],
      ["credit_note", -17000],
    ]);
    expect(docs[2].reason).toBe("Annulation de la facture : Erreur de destinataire");

    await page.locator("[data-invoice-issue]").click();
    await confirmDialog(page);
    await expect(page.locator("[data-invoice-number]")).toBeVisible();
    docs = await docsOf(d.dossierId);
    expect(docs.map((x) => [x.kind, !!x.cancelled_at])).toEqual([
      ["invoice", true],
      ["credit_note", false],
      ["credit_note", false],
      ["invoice", false],
    ]);
    await expect(page.locator("[data-invoice-number]")).toHaveText(docs[3].number);
    await expect(page.locator("[data-invoice-docs] li")).toHaveCount(4);
    expect(dialogs).toBe(0);
  });

  test("avoir d'un autre tenant → PDF 404 ; actions sur un Dossier inconnu → refus propre", async ({ page }) => {
    const { rows } = await pool.query("SELECT id FROM dossiers WHERE tenant_id = $1 LIMIT 1", [ctx.rivalTenantId]);
    test.skip(rows.length === 0, "pas de Dossier chez le tenant rival");
    const rivalDossier = rows[0].id as string;
    const inv = await pool.query(
      `INSERT INTO invoices (tenant_id, dossier_id, kind, number, seq, snapshot) VALUES ($1, $2, 'invoice', $3, 1, $4) RETURNING id`,
      [ctx.rivalTenantId, rivalDossier, `F-RIVAL-${STAMP}`, sampleSnapshot()],
    );
    const cn = await pool.query(
      `INSERT INTO invoices (tenant_id, dossier_id, kind, number, seq, credits_invoice_id, snapshot) VALUES ($1, $2, 'credit_note', $3, 1, $4, $5) RETURNING id`,
      [ctx.rivalTenantId, rivalDossier, `A-RIVAL-${STAMP}`, inv.rows[0].id, sampleSnapshot({ creditsNumber: `F-RIVAL-${STAMP}` })],
    );
    rivalIds.push(cn.rows[0].id, inv.rows[0].id);
    expect((await page.request.get(`/api/admin/invoices/${cn.rows[0].id}/pdf`)).status()).toBe(404);
    await page.goto(`/admin/dossiers/${rivalDossier}`);
    await expect(page.locator("[data-invoice-docs]")).toHaveCount(0);
  });
});
