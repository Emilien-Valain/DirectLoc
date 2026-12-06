import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { confirmDialog } from "../helpers/confirm";
import { startSmtpSink } from "../helpers/smtp-sink";
import { mailSubject } from "../helpers/mail-body";

/**
 * Spécification : Tests de non-régression > Facturation > Émission au départ et envoi
 * Issue `.scratch/facturation/issues/04-emission-envoi.md`, ADR-0014.
 *
 * Le cron `booking-emails` émet la facture des Dossiers dont le départ était hier et la joint au
 * remerciement ; la fiche Dossier propose « Émettre maintenant » (confirmation), « Télécharger »,
 * « Renvoyer par email ». Les infos vendeur du tenant de test sont sauvegardées puis restaurées ;
 * Dossiers, factures et compteur créés ici sont supprimés à chaque test.
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string; rivalTenantId: string; rivalRoomId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const STAMP = Date.now().toString(36);
const DOMAIN = `emission-${STAMP}.example`;
const EMAIL = `voyageur@${DOMAIN}`;
const GUEST = "Voyageur Émission";

const COLUMNS = ["legal_name", "siret", "legal_address", "vat_regime", "vat_number", "invoicing_enabled"] as const;
let saved: Record<string, unknown>;

async function setSeller(o: Partial<Record<(typeof COLUMNS)[number], unknown>> = {}) {
  const v: Record<string, unknown> = {
    legal_name: "Mas Emission SARL",
    siret: "12345678900012",
    legal_address: "1 rue des Oliviers\n84220 Gordes",
    vat_regime: "franchise",
    vat_number: null,
    invoicing_enabled: true,
    ...o,
  };
  await pool.query(`UPDATE tenants SET ${COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`, [
    ctx.tenantId,
    ...COLUMNS.map((c) => v[c]),
  ]);
}

const utcInDays = (n: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function insertDossier(
  o: { checkIn?: string; checkOut?: string; status?: string; source?: string; email?: string; tenantId?: string; roomId?: string } = {},
) {
  const tenantId = o.tenantId ?? ctx.tenantId;
  const checkIn = o.checkIn ?? utcInDays(-3);
  const checkOut = o.checkOut ?? utcInDays(-1);
  const email = o.email ?? EMAIL;
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
     VALUES ($1, $2, $3, 'Voyageur Émission', $4) RETURNING id`,
    [tenantId, checkIn, checkOut, email],
  );
  const dossierId = rows[0].id as string;
  await pool.query(
    `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
     VALUES ($1, $2, $3, $4, $5, '200.00', $6, 'Voyageur Émission', $7, 2, $8)`,
    [tenantId, dossierId, o.roomId ?? ctx.apiRoomId, checkIn, checkOut, o.status ?? "confirmed", email, o.source ?? "manual"],
  );
  return dossierId;
}

const invoicesOf = async (dossierId: string) =>
  (await pool.query("SELECT id, number, kind FROM invoices WHERE dossier_id = $1", [dossierId])).rows as { id: string; number: string; kind: string }[];

async function cleanup() {
  // Le test « sans email » vide l'adresse du Dossier : on retrouve aussi les siens par le nom.
  await pool.query("DELETE FROM invoices WHERE dossier_id IN (SELECT id FROM dossiers WHERE guest_email LIKE $1 OR (guest_name = $2 AND guest_email = ''))", [`%@${DOMAIN}`, GUEST]);
  await pool.query("DELETE FROM invoice_counters WHERE tenant_id = $1", [ctx.tenantId]);
  await pool.query("DELETE FROM bookings WHERE guest_email LIKE $1", [`%@${DOMAIN}`]);
  await pool.query("DELETE FROM dossiers WHERE guest_email LIKE $1 OR (guest_name = $2 AND guest_email = '')", [`%@${DOMAIN}`, GUEST]);
  await deleteOrphanDossiers(pool);
}

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  saved = (await pool.query(`SELECT ${COLUMNS.join(", ")} FROM tenants WHERE id = $1`, [ctx.tenantId])).rows[0];
  await cleanup();
});
test.afterEach(async () => {
  await cleanup();
  await setSeller(saved);
});
test.afterAll(async () => {
  await cleanup();
  await pool.end();
});

const runCron = async (request: APIRequestContext) => {
  const res = await request.get("/api/cron/booking-emails", { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  expect(res.status()).toBe(200);
  return (await res.json()) as { thankYous: number; invoices: number; errors: number };
};
const settle = () => new Promise((r) => setTimeout(r, 1200));
const mailsTo = (sink: Awaited<ReturnType<typeof startSmtpSink>>, email = EMAIL) => sink.mails.filter((m) => m.to.includes(email));
const attachmentName = (raw: string) => /filename="?(facture-F-\d{4}-\d{4}\.pdf)/.exec(raw)?.[1] ?? null;

test.describe("Cron — émission de la facture au départ", () => {
  test("départ hier, infos complètes : facture émise, jointe au remerciement ; cron relancé 2 fois et en parallèle → une facture, un email", async ({ request }) => {
    await setSeller();
    const dossierId = await insertDossier();
    const sink = await startSmtpSink();
    try {
      await Promise.all([runCron(request), runCron(request)]);
      await runCron(request);
      await settle();
      const inv = await invoicesOf(dossierId);
      expect(inv).toHaveLength(1);
      expect(inv[0].number).toMatch(/^F-\d{4}-\d{4}$/);
      const mails = mailsTo(sink);
      expect(mails).toHaveLength(1);
      expect(mailSubject(mails[0])).toContain("Merci pour votre séjour");
      expect(attachmentName(mails[0].raw)).toBe(`facture-${inv[0].number}.pdf`);
      expect(mails[0].raw).toContain("application/pdf");
    } finally {
      await sink.stop();
    }
  });

  test("infos vendeur incomplètes : aucune facture, remerciement parti sans pièce jointe", async ({ request }) => {
    await setSeller({ legal_address: null });
    const dossierId = await insertDossier();
    const sink = await startSmtpSink();
    try {
      const body = await runCron(request);
      await settle();
      expect(body.errors).toBe(0);
      expect(await invoicesOf(dossierId)).toHaveLength(0);
      const mails = mailsTo(sink);
      expect(mails).toHaveLength(1);
      expect(attachmentName(mails[0].raw)).toBeNull();
    } finally {
      await sink.stop();
    }
  });

  test("facturation désactivée ou réservation Airbnb : remerciement seul, aucune facture", async ({ request }) => {
    await setSeller({ invoicing_enabled: false });
    const off = await insertDossier();
    const ota = await insertDossier({ source: "airbnb", email: `ota@${DOMAIN}` });
    const sink = await startSmtpSink();
    try {
      await runCron(request);
      await setSeller();
      await settle();
      expect(await invoicesOf(off)).toHaveLength(0);
      expect(await invoicesOf(ota)).toHaveLength(0);
      expect(mailsTo(sink)).toHaveLength(1);
      expect(attachmentName(mailsTo(sink)[0].raw)).toBeNull();
    } finally {
      await sink.stop();
    }
  });

  test("Dossier annulé, départ pas hier ou autre tenant incomplet : rien n'est émis ni envoyé", async ({ request }) => {
    await setSeller();
    const cancelled = await insertDossier({ status: "cancelled" });
    const future = await insertDossier({ checkIn: utcInDays(1), checkOut: utcInDays(3), email: `later@${DOMAIN}` });
    const old = await insertDossier({ checkIn: utcInDays(-10), checkOut: utcInDays(-8), email: `old@${DOMAIN}` });
    const rival = await insertDossier({ tenantId: ctx.rivalTenantId, roomId: ctx.rivalRoomId, email: `rival@${DOMAIN}` });
    const sink = await startSmtpSink();
    try {
      await runCron(request);
      await settle();
      for (const id of [cancelled, future, old, rival]) expect(await invoicesOf(id)).toHaveLength(0);
      expect(sink.mails.filter((m) => m.to.some((t) => t.endsWith(`@${DOMAIN}`) && t !== `rival@${DOMAIN}`))).toHaveLength(0);
    } finally {
      await sink.stop();
      await pool.query("DELETE FROM bookings WHERE tenant_id = $1 AND guest_email LIKE $2", [ctx.rivalTenantId, `%@${DOMAIN}`]);
    }
  });

  test("un email qui ne part pas n'annule pas l'émission : facture conservée, renvoyée au passage suivant sans doublon", async ({ request }) => {
    await setSeller();
    const dossierId = await insertDossier();
    // Aucun serveur SMTP : l'envoi échoue.
    const first = await runCron(request);
    expect(first.errors).toBeGreaterThan(0);
    const inv = await invoicesOf(dossierId);
    expect(inv).toHaveLength(1);
    expect((await pool.query("SELECT thank_you_sent_at FROM dossiers WHERE id = $1", [dossierId])).rows[0].thank_you_sent_at).toBeNull();

    const sink = await startSmtpSink();
    try {
      await runCron(request);
      await settle();
      const again = await invoicesOf(dossierId);
      expect(again.map((i) => i.id)).toEqual(inv.map((i) => i.id));
      const mails = mailsTo(sink);
      expect(mails).toHaveLength(1);
      expect(attachmentName(mails[0].raw)).toBe(`facture-${inv[0].number}.pdf`);
    } finally {
      await sink.stop();
    }
  });

  test("hôtel de démonstration : facture SPÉCIMEN émise mais aucun email ne part", async ({ request }) => {
    const demo = (await pool.query("SELECT id FROM tenants WHERE slug = 'demo-tenant'")).rows[0]?.id as string | undefined;
    test.skip(!demo, "pas de tenant de démo dans la base de test");
    const prev = (await pool.query("SELECT legal_name, siret, legal_address, vat_regime FROM tenants WHERE id = $1", [demo])).rows[0];
    const prop = (await pool.query("INSERT INTO properties (tenant_id, name) VALUES ($1, 'P') RETURNING id", [demo])).rows[0].id;
    const room = (
      await pool.query(
        "INSERT INTO rooms (tenant_id, property_id, name, slug, price_per_night) VALUES ($1, $2, 'Chambre Démo', $3, '100') RETURNING id",
        [demo, prop, `demo-emission-${STAMP}`],
      )
    ).rows[0].id as string;
    await pool.query(
      "UPDATE tenants SET legal_name = 'Démo SARL', siret = '12345678900012', legal_address = '1 rue Démo', vat_regime = 'franchise' WHERE id = $1",
      [demo],
    );
    const dossierId = await insertDossier({ tenantId: demo, roomId: room, email: `demo@${DOMAIN}` });
    const sink = await startSmtpSink();
    try {
      await runCron(request);
      await settle();
      const { rows } = await pool.query("SELECT demo FROM invoices WHERE dossier_id = $1", [dossierId]);
      expect(rows).toEqual([{ demo: true }]);
      expect(mailsTo(sink, `demo@${DOMAIN}`)).toHaveLength(0);
    } finally {
      await sink.stop();
      await pool.query("DELETE FROM invoices WHERE tenant_id = $1", [demo]);
      await pool.query("DELETE FROM invoice_counters WHERE tenant_id = $1", [demo]);
      await pool.query("DELETE FROM bookings WHERE tenant_id = $1 AND guest_email LIKE $2", [demo, `%@${DOMAIN}`]);
      await pool.query("DELETE FROM dossiers WHERE tenant_id = $1 AND guest_email LIKE $2", [demo, `%@${DOMAIN}`]);
      await pool.query("DELETE FROM rooms WHERE id = $1", [room]);
      await pool.query("DELETE FROM properties WHERE id = $1", [prop]);
      await pool.query("UPDATE tenants SET legal_name = $2, siret = $3, legal_address = $4, vat_regime = $5 WHERE id = $1", [
        demo, prev.legal_name, prev.siret, prev.legal_address, prev.vat_regime,
      ]);
    }
  });
});

async function openDossier(page: Page, dossierId: string) {
  await page.goto(`/admin/dossiers/${dossierId}`);
  await page.waitForLoadState("networkidle");
}

test.describe("Admin — fiche Dossier : émettre, télécharger, renvoyer", () => {
  test("« Émettre maintenant » demande confirmation (Retour = rien), émet, affiche numéro, date et Télécharger ; le cron n'émet pas de doublon et joint la même facture", async ({ page, request }) => {
    await setSeller();
    const dossierId = await insertDossier({ checkIn: utcInDays(-3), checkOut: utcInDays(-1) });
    await openDossier(page, dossierId);
    await page.locator("[data-invoice-issue]").click();
    await expect(page.locator("dialog[open]")).toContainText("ne pourra");
    await page.locator("dialog[open]").getByRole("button", { name: "Retour" }).click();
    expect(await invoicesOf(dossierId)).toHaveLength(0);

    await page.locator("[data-invoice-issue]").click();
    await confirmDialog(page);
    await expect(page.locator("[data-invoice-number]")).toBeVisible();
    const inv = await invoicesOf(dossierId);
    expect(inv).toHaveLength(1);
    await expect(page.locator("[data-invoice-number]")).toHaveText(inv[0].number);
    await expect(page.locator("[data-invoice-issue]")).toHaveCount(0);
    const link = page.locator("[data-invoice-download]");
    await expect(link).toHaveAttribute("href", `/api/admin/invoices/${inv[0].id}/pdf`);
    const pdf = await page.request.get(`/api/admin/invoices/${inv[0].id}/pdf`);
    expect(pdf.status()).toBe(200);

    const sink = await startSmtpSink();
    try {
      await runCron(request);
      await settle();
      expect(await invoicesOf(dossierId)).toEqual(inv);
      expect(attachmentName(mailsTo(sink)[0].raw)).toBe(`facture-${inv[0].number}.pdf`);
    } finally {
      await sink.stop();
    }
  });

  test("« Renvoyer par email » envoie la facture au voyageur et le confirme ; sans email : message à la place", async ({ page }) => {
    await setSeller();
    const dossierId = await insertDossier();
    await openDossier(page, dossierId);
    await page.locator("[data-invoice-issue]").click();
    await confirmDialog(page);
    await expect(page.locator("[data-invoice-number]")).toBeVisible();
    const [inv] = await invoicesOf(dossierId);

    const sink = await startSmtpSink();
    try {
      await page.locator("[data-invoice-resend]").click();
      await expect(page.locator("[data-invoice-resent]")).toContainText(EMAIL);
      await settle();
      const mails = mailsTo(sink);
      expect(mails).toHaveLength(1);
      expect(mailSubject(mails[0])).toContain(`Votre facture ${inv.number}`);
      expect(attachmentName(mails[0].raw)).toBe(`facture-${inv.number}.pdf`);
    } finally {
      await sink.stop();
    }
    // SMTP à nouveau absent : erreur claire, facture intacte.
    await page.locator("[data-invoice-resend]").click();
    await expect(page.locator("[data-invoice-error]")).toBeVisible();
    expect(await invoicesOf(dossierId)).toHaveLength(1);

    await pool.query("UPDATE dossiers SET guest_email = '' WHERE id = $1", [dossierId]);
    await pool.query("UPDATE invoices SET snapshot = jsonb_set(snapshot, '{buyer,email}', 'null') WHERE dossier_id = $1", [dossierId]);
    await openDossier(page, dossierId);
    await expect(page.locator("[data-invoice-resend]")).toHaveCount(0);
    await expect(page.locator("[data-invoice-no-email]")).toBeVisible();
  });

  test("facturation impossible : pas de bouton, message qui explique (infos manquantes + lien, désactivée, Airbnb, annulé)", async ({ page }) => {
    const d = await insertDossier();
    await setSeller({ legal_address: null, siret: null });
    await openDossier(page, d);
    await expect(page.locator("[data-invoice-issue]")).toHaveCount(0);
    const blocked = page.locator("[data-invoice-blocked]");
    await expect(blocked).toHaveAttribute("data-invoice-blocked", "incomplete");
    await expect(blocked).toContainText("SIRET");
    await expect(blocked).toContainText("adresse du siège");
    await blocked.getByRole("link", { name: /Paramètres/ }).click();
    await expect(page).toHaveURL(/\/admin\/parametres\?tab=documents/);

    await setSeller({ invoicing_enabled: false });
    await openDossier(page, d);
    await expect(page.locator("[data-invoice-blocked]")).toHaveAttribute("data-invoice-blocked", "disabled");

    await setSeller();
    const ota = await insertDossier({ source: "airbnb", email: `ota@${DOMAIN}` });
    await openDossier(page, ota);
    await expect(page.locator("[data-invoice-blocked]")).toHaveAttribute("data-invoice-blocked", "ota");
    const cancelled = await insertDossier({ status: "cancelled", email: `cancelled@${DOMAIN}` });
    await openDossier(page, cancelled);
    await expect(page.locator("[data-invoice-blocked]")).toHaveAttribute("data-invoice-blocked", "no_room");
    await expect(page.locator("[data-invoice-issue]")).toHaveCount(0);
  });

  test("émission refusée côté serveur si les infos disparaissent entre l'affichage et la confirmation : message dans le dialogue, aucune facture", async ({ page }) => {
    await setSeller();
    const dossierId = await insertDossier();
    await openDossier(page, dossierId);
    await page.locator("[data-invoice-issue]").click();
    await setSeller({ siret: null });
    await confirmDialog(page);
    await expect(page.locator("dialog[open] [role=alert]")).toContainText("Complétez");
    expect(await invoicesOf(dossierId)).toHaveLength(0);
  });

  test("« Émettre maintenant » : case « Envoyer par email » cochée par défaut → facture émise ET envoyée (PDF joint, une seule fois), bandeau de succès", async ({ page }) => {
    await setSeller();
    const dossierId = await insertDossier();
    await openDossier(page, dossierId);
    const sink = await startSmtpSink();
    try {
      await page.locator("[data-invoice-issue]").click();
      const dialog = page.locator("dialog[open]");
      await expect(dialog.locator("[data-issue-send]")).toBeChecked();
      await expect(dialog).toContainText(EMAIL);
      await confirmDialog(page);
      await expect(page.locator("[data-invoice-flash]")).toContainText("envoyée");
      const [inv] = await invoicesOf(dossierId);
      await settle();
      const mails = mailsTo(sink);
      expect(mails).toHaveLength(1);
      expect(mailSubject(mails[0])).toContain(`Votre facture ${inv.number}`);
      expect(attachmentName(mails[0].raw)).toBe(`facture-${inv.number}.pdf`);
    } finally {
      await sink.stop();
    }
  });

  test("« Émettre maintenant » : case décochée → facture émise, aucun email, aucun bandeau d'envoi", async ({ page }) => {
    await setSeller();
    const dossierId = await insertDossier();
    await openDossier(page, dossierId);
    const sink = await startSmtpSink();
    try {
      await page.locator("[data-invoice-issue]").click();
      await page.locator("dialog[open] [data-issue-send]").uncheck();
      await confirmDialog(page);
      await expect(page.locator("[data-invoice-number]")).toBeVisible();
      await settle();
      expect(await invoicesOf(dossierId)).toHaveLength(1);
      expect(mailsTo(sink)).toHaveLength(0);
      await expect(page.locator("[data-invoice-flash]")).toHaveCount(0);
    } finally {
      await sink.stop();
    }
  });

  test("« Émettre maintenant » sans email voyageur : pas de case, texte « téléchargement », émission sans envoi", async ({ page }) => {
    await setSeller();
    const dossierId = await insertDossier();
    await pool.query("UPDATE dossiers SET guest_email = '' WHERE id = $1", [dossierId]);
    await openDossier(page, dossierId);
    const sink = await startSmtpSink();
    try {
      await page.locator("[data-invoice-issue]").click();
      const dialog = page.locator("dialog[open]");
      await expect(dialog.locator("[data-issue-send]")).toHaveCount(0);
      await expect(dialog.locator("[data-issue-no-email]")).toContainText("Aucun email voyageur");
      await confirmDialog(page);
      await expect(page.locator("[data-invoice-number]")).toBeVisible();
      await settle();
      expect(sink.mails).toHaveLength(0);
      expect(await invoicesOf(dossierId)).toHaveLength(1);
    } finally {
      await sink.stop();
    }
  });

  test("« Émettre maintenant » : SMTP en panne → la facture reste émise, bandeau d'avertissement « Renvoyer par email »", async ({ page }) => {
    await setSeller();
    const dossierId = await insertDossier();
    await openDossier(page, dossierId);
    // Aucun serveur SMTP : l'envoi échoue.
    await page.locator("[data-invoice-issue]").click();
    await confirmDialog(page);
    await expect(page.locator("[data-invoice-flash]")).toContainText("l'email n'a pas pu partir");
    await expect(page.locator("[data-invoice-number]")).toBeVisible();
    expect(await invoicesOf(dossierId)).toHaveLength(1);
    await expect(page.locator("[data-invoice-resend]")).toBeVisible();
  });
});
