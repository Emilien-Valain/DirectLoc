import { test, expect, request as playwrightRequest, type Browser, type Page } from "@playwright/test";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { hashPassword } from "better-auth/crypto";
import { unzipSync } from "fflate";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { pdfText, sampleSnapshot } from "../helpers/invoice";
import type { InvoiceSnapshot } from "../../lib/invoice-snapshot";

/**
 * Spécification : Tests de non-régression > Admin > Page Factures, export CSV, ZIP
 * Issue `.scratch/facturation/issues/06-page-factures.md`, ADR-0014.
 *
 * Documents insérés en SQL en mars 2099 (mois sans autre donnée), numéros propres à ce run,
 * supprimés en afterAll avec leurs Dossiers. Le tenant démo (`demo-tenant`) reçoit un SPÉCIMEN.
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; rivalTenantId: string };

const DEMO = "http://demo-tenant.localhost:3001";
const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const S = Date.now().toString(36);
const EMAIL = `invoices-page-${S}@example.com`;
const XSS = "<script>alert(1)</script>";
const FORMULA = "=2+2";
const nA = `F-2099-${S}A`;
const nB = `F-2099-${S}B`;
const nC = `A-2099-${S}A`;
const nD = `F-2099-${S}D`;
const nR = `F-2099-${S}R`;
const nS = `F-2099-${S}S`;

type Doc = {
  tenantId: string;
  number: string;
  seq: number;
  kind?: "invoice" | "credit_note";
  issuedAt: string;
  snap: InvoiceSnapshot;
  demo?: boolean;
  cancelled?: boolean;
  credits?: string;
};

async function insertDoc(d: Doc): Promise<string> {
  const dossierId = (
    await pool.query(
      `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
       VALUES ($1, '2037-03-10', '2037-03-12', 'Voyageur Page', $2) RETURNING id`,
      [d.tenantId, EMAIL],
    )
  ).rows[0].id as string;
  return (
    await pool.query(
      `INSERT INTO invoices (tenant_id, dossier_id, kind, number, seq, credits_invoice_id, issued_at, snapshot, demo, cancelled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [
        d.tenantId, dossierId, d.kind ?? "invoice", d.number, d.seq, d.credits ?? null, d.issuedAt,
        JSON.stringify(d.snap), d.demo ?? false, d.cancelled ? "2099-04-02T10:00:00Z" : null,
      ],
    )
  ).rows[0].id as string;
}

const withBuyer = (name: string, extra: Partial<InvoiceSnapshot["buyer"]> = {}, over: Partial<InvoiceSnapshot> = {}) => {
  const s = sampleSnapshot(over);
  s.buyer = { ...s.buyer, name, guestName: name, ...extra };
  return s;
};

const franchiseSnap = (name: string) => {
  const s = withBuyer(name, { company: true, guestName: "Contact Pro", vatNumber: "+33123" }, {
    paidAt: "2099-03-10T10:00:00.000Z",
    totals: { byRate: [], htCents: 5000, vatCents: 0, ttcCents: 5000, touristTaxCents: 0, totalCents: 5000 },
  });
  s.seller.vatRegime = "franchise";
  s.seller.vatNumber = null;
  return s;
};

let idA: string;
let idB: string;
let idC: string;
let idR: string;
let demoTenantId: string;
let createdDemoTenant = false;
let userId: string;
const DEMO_PASSWORD = "invoices-page-password-123";

test.beforeAll(async () => {
  idA = await insertDoc({ tenantId: ctx.tenantId, number: nA, seq: 1, issuedAt: "2099-03-05T09:00:00Z", snap: withBuyer(XSS) });
  idB = await insertDoc({ tenantId: ctx.tenantId, number: nB, seq: 2, issuedAt: "2099-03-10T09:00:00Z", snap: franchiseSnap(FORMULA) });
  const credit = withBuyer(XSS, {}, {
    creditsNumber: nA,
    creditReason: "Remboursement",
    totals: {
      byRate: [{ rate: 10, htCents: -9091, vatCents: -909, ttcCents: -10000 }],
      htCents: -9091, vatCents: -909, ttcCents: -10000, touristTaxCents: 0, totalCents: -10000,
    },
  });
  idC = await insertDoc({ tenantId: ctx.tenantId, number: nC, seq: 1, kind: "credit_note", issuedAt: "2099-03-20T09:00:00Z", snap: credit, credits: idA });
  // 31 mars 22 h 30 UTC = 1er avril 0 h 30 à Paris (heure d'été) : appartient à avril.
  await insertDoc({ tenantId: ctx.tenantId, number: nD, seq: 3, issuedAt: "2099-03-31T22:30:00Z", snap: withBuyer("Client Avril"), cancelled: true });
  idR = await insertDoc({ tenantId: ctx.rivalTenantId, number: nR, seq: 1, issuedAt: "2099-03-05T09:00:00Z", snap: withBuyer("Secret Rival SA") });

  const existing = await pool.query("SELECT id FROM tenants WHERE slug = 'demo-tenant'");
  if (existing.rows[0]) demoTenantId = existing.rows[0].id;
  else {
    demoTenantId = (await pool.query("INSERT INTO tenants (name, slug) VALUES ('Hôtel Démo', 'demo-tenant') RETURNING id")).rows[0].id;
    createdDemoTenant = true;
  }
  await insertDoc({ tenantId: demoTenantId, number: nS, seq: 1, demo: true, issuedAt: "2099-03-12T09:00:00Z", snap: withBuyer("Client Spécimen") });
  // Même numéro de mois côté tenant normal : une facture démo du tenant de test ne doit jamais sortir.
  await insertDoc({ tenantId: ctx.tenantId, number: `${nS}x`, seq: 9, demo: true, issuedAt: "2099-03-12T09:00:00Z", snap: withBuyer("Spécimen Interdit") });

  userId = crypto.randomBytes(16).toString("base64url");
  await pool.query("INSERT INTO users (id, name, email, email_verified) VALUES ($1, 'Invoices Page', $2, true)", [userId, EMAIL]);
  await pool.query(
    "INSERT INTO accounts (id, account_id, provider_id, user_id, password) VALUES ($1, $2, 'credential', $2, $3)",
    [crypto.randomBytes(16).toString("base64url"), userId, await hashPassword(DEMO_PASSWORD)],
  );
  await pool.query("INSERT INTO user_tenants (user_id, tenant_id) VALUES ($1, $2)", [userId, demoTenantId]);
});

test.afterAll(async () => {
  await pool.query("DELETE FROM invoices WHERE dossier_id IN (SELECT id FROM dossiers WHERE guest_email = $1)", [EMAIL]);
  await pool.query("DELETE FROM dossiers WHERE guest_email = $1", [EMAIL]);
  await deleteOrphanDossiers(pool);
  await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  if (createdDemoTenant) await pool.query("DELETE FROM tenants WHERE id = $1", [demoTenantId]);
  await pool.end();
});

test.describe("Admin — page Factures", () => {
  test("liste du mois : factures puis avoirs par rang, statuts, liens, totaux ; ni autre tenant, ni démo, ni autre mois", async ({ page }) => {
    let dialogs = 0;
    page.on("dialog", async (d) => {
      dialogs++;
      await d.dismiss();
    });
    const res = await page.goto("/admin/factures?mois=2099-03");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Factures", level: 1 })).toBeVisible();
    const rows = page.locator("[data-testid=invoice-table] tbody tr");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText(nA);
    await expect(rows.nth(1)).toContainText(nB);
    await expect(rows.nth(2)).toContainText(nC);
    // XSS : le texte apparaît tel quel, échappé
    await expect(rows.nth(0)).toContainText(XSS);
    await expect(rows.nth(0)).toContainText("224,00");
    await expect(rows.nth(0)).toContainText("05/03/2099");
    await expect(rows.nth(1)).toContainText("Acquittée");
    await expect(rows.nth(1)).toContainText("Contact Pro"); // voyageur sous la société
    await expect(rows.nth(2)).toContainText(`Avoir sur ${nA}`);
    await expect(rows.nth(2)).toContainText("-100,00");
    await expect(rows.nth(0)).toContainText("Émise");
    expect(await rows.nth(0).getByRole("link", { name: /PDF/ }).getAttribute("href")).toBe(`/api/admin/invoices/${idA}/pdf`);
    expect(await rows.nth(0).getByRole("link", { name: "Dossier" }).getAttribute("href")).toMatch(/^\/admin\/dossiers\/[0-9a-f-]{36}$/);
    // Totaux : 224 + 50 − 100 = 174 ; TVA 10 % = 18,18 − 9,09 ; TVA 20 % = 3,33 ; taxe de séjour 4,00
    const totals = page.getByTestId("invoice-totals");
    await expect(totals).toContainText("TVA 10 %");
    await expect(totals).toContainText("9,09 €");
    await expect(totals).toContainText("TVA 20 %");
    await expect(totals).toContainText("3,33 €");
    await expect(totals).toContainText("4,00 €");
    await expect(totals).toContainText("174,00 €");
    // Rien d'autre
    const body = await page.locator("main").innerText();
    for (const x of ["Secret Rival", nR, nD, "Client Avril", nS, "Spécimen Interdit", "SPÉCIMEN"]) expect(body, x).not.toContain(x);
    await expect(page.getByRole("link", { name: /Export CSV/ })).toHaveAttribute("href", "/api/admin/factures/csv?mois=2099-03");
    await expect(page.getByRole("link", { name: /ZIP/ })).toHaveAttribute("href", "/api/admin/factures/zip?mois=2099-03");
    expect(dialogs).toBe(0);
  });

  test("navigation de mois : précédent / suivant ; le 1er avril 0 h 30 (Paris) est d'avril, facture annulée signalée", async ({ page }) => {
    // « Suivant » s'arrête au mois courant : depuis le mois dernier, on y arrive, et plus loin il disparaît.
    const d = new Date();
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 15)).toISOString().slice(0, 7);
    const cur = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 15)).toISOString().slice(0, 7);
    await page.goto(`/admin/factures?mois=${last}`);
    await page.getByRole("link", { name: /Mois suivant/ }).click();
    await expect(page).toHaveURL(new RegExp(`mois=${cur}`));
    await expect(page.getByRole("link", { name: /Mois suivant/ })).toHaveCount(0);
    await page.goto("/admin/factures?mois=2099-04");
    const rows = page.locator("[data-testid=invoice-table] tbody tr");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(nD);
    await expect(rows.first()).toContainText("Annulée");
    await expect(rows.first()).toContainText("01/04/2099");
    await expect(page.getByRole("link", { name: /Mois suivant/ })).toHaveCount(0);
    await page.getByRole("link", { name: /Mois précédent/ }).click();
    await expect(page).toHaveURL(/mois=2099-03/);
    await expect(page.locator("[data-testid=invoice-table] tbody tr")).toHaveCount(3);
  });

  test("querystring malformée : toujours 200 sur le mois courant, jamais 500", async ({ page }) => {
    const now = new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "Europe/Paris" });
    for (const q of ["abc", "2026-13", "2026-00", "9999-01", "1999-12", "2026-1", "'%20OR%201=1--", "%00", "2026-12-01", "%3Cscript%3E"]) {
      const res = await page.goto(`/admin/factures?mois=${q}`);
      expect(res?.status(), q).toBe(200);
      await expect(page.getByRole("navigation", { name: "Mois" }), q).toContainText(new RegExp(now, "i"));
    }
    expect((await page.goto("/admin/factures?mois=a&mois=b"))?.status()).toBe(200);
    expect((await page.goto("/admin/factures"))?.status()).toBe(200);
  });

  test("mois vide : état vide soigné, pas d'export ; CSV en-têtes seuls, ZIP 404", async ({ page, request }) => {
    await page.goto("/admin/factures?mois=2098-01");
    await expect(page.getByText("Aucune facture ce mois-ci")).toBeVisible();
    await expect(page.getByRole("link", { name: /Export CSV/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /ZIP/ })).toHaveCount(0);
    const csv = await request.get("/api/admin/factures/csv?mois=2098-01");
    expect(csv.status()).toBe(200);
    expect((await csv.text()).trim().split(/\r?\n/)).toHaveLength(1);
    expect((await request.get("/api/admin/factures/zip?mois=2098-01")).status()).toBe(404);
  });

  test("navigation latérale : l'entrée « Factures » mène à la page", async ({ page }) => {
    await page.goto("/admin");
    await page.getByRole("navigation").getByRole("link", { name: "Factures" }).first().click();
    await expect(page).toHaveURL(/\/admin\/factures/);
  });
});

test.describe("Admin — export CSV du mois", () => {
  test("séparateur ;, virgule décimale, BOM UTF-8, une ligne par document, avoir négatif, formules neutralisées", async ({ request }) => {
    const res = await request.get("/api/admin/factures/csv?mois=2099-03");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(res.headers()["content-disposition"]).toContain("factures-2099-03.csv");
    const buf = await res.body();
    expect([...buf.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = buf.toString("utf-8").slice(1).trim().split("\r\n");
    expect(lines).toHaveLength(4);
    const head = lines[0].split(";");
    expect(head.slice(0, 8)).toEqual(["Numéro", "Type", "Date", "Facture d'origine", "Client", "N° TVA client", "HT", "TVA"]);
    for (const h of ["HT 0 %", "TVA 5,5 %", "HT 10 %", "TVA 20 %", "Taxe de séjour", "TTC"]) expect(head).toContain(h);
    const cell = (line: string, col: string) => line.split(";")[head.indexOf(col)];
    const [a, b, c] = lines.slice(1);
    expect(a.split(";")[0]).toBe(nA);
    expect(cell(a, "Type")).toBe("Facture");
    expect(cell(a, "Date")).toBe("05/03/2099");
    expect(cell(a, "HT 10 %")).toBe("181,82");
    expect(cell(a, "TVA 10 %")).toBe("18,18");
    expect(cell(a, "HT 20 %")).toBe("16,67");
    expect(cell(a, "TVA 20 %")).toBe("3,33");
    expect(cell(a, "HT 5,5 %")).toBe("");
    expect(cell(a, "Taxe de séjour")).toBe("4,00");
    expect(cell(a, "TTC")).toBe("224,00");
    expect(cell(a, "Client")).toBe(XSS);
    // Formules neutralisées (nom et n° de TVA du client)
    expect(b.split(";")[0]).toBe(nB);
    expect(cell(b, "Client")).toBe(`'${FORMULA}`);
    expect(cell(b, "N° TVA client")).toBe("'+33123");
    expect(cell(b, "HT")).toBe("50,00");
    expect(cell(b, "TVA")).toBe("0,00");
    // Avoir : négatif, facture d'origine
    expect(c.split(";")[0]).toBe(nC);
    expect(cell(c, "Type")).toBe("Avoir");
    expect(cell(c, "Facture d'origine")).toBe(nA);
    expect(cell(c, "TTC")).toBe("-100,00");
    expect(cell(c, "TVA 10 %")).toBe("-9,09");
    // Aucune fuite
    const text = buf.toString("utf-8");
    for (const x of ["Secret Rival", nR, nD, nS, "Spécimen"]) expect(text, x).not.toContain(x);
  });

  test("mois invalide → mois courant (jamais 500) ; mois d'avril : une seule ligne", async ({ request }) => {
    for (const q of ["abc", "2026-13", "%00", "'--"]) expect((await request.get(`/api/admin/factures/csv?mois=${q}`)).status(), q).toBe(200);
    const apr = (await (await request.get("/api/admin/factures/csv?mois=2099-04")).text()).trim().split("\r\n");
    expect(apr).toHaveLength(2);
    expect(apr[1]).toContain(nD);
  });
});

test.describe("Admin — ZIP des PDF du mois", () => {
  test("un PDF par numéro, valides, contenu rendu depuis l'instantané ; rien d'un autre tenant ni de la démo", async ({ request }) => {
    const res = await request.get("/api/admin/factures/zip?mois=2099-03");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("application/zip");
    expect(res.headers()["content-disposition"]).toContain("factures-2099-03.zip");
    const files = unzipSync(new Uint8Array(await res.body()));
    expect(Object.keys(files).sort()).toEqual([`${nA}.pdf`, `${nB}.pdf`, `${nC}.pdf`].sort());
    for (const [name, bytes] of Object.entries(files)) {
      expect(bytes.length).toBeGreaterThan(500);
      expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
      expect(pdfText(bytes)).toContain(name.replace(".pdf", ""));
    }
    expect(pdfText(files[`${nC}.pdf`])).toContain("AVOIR");
    // Même octets que le téléchargement unitaire
    const single = await (await request.get(`/api/admin/invoices/${idB}/pdf`)).body();
    expect(Buffer.from(files[`${nB}.pdf`]).equals(single)).toBe(true);
  });
});

test.describe("Admin — accès et isolation", () => {
  test("sans session : pages et exports → /login ou 401, jamais de données ni 500", async ({ baseURL }) => {
    const anon = await playwrightRequest.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    const page = await anon.get("/admin/factures?mois=2099-03", { maxRedirects: 0 });
    expect([302, 303, 307, 308]).toContain(page.status());
    expect(page.headers()["location"]).toContain("/login");
    for (const p of ["/api/admin/factures/csv?mois=2099-03", "/api/admin/factures/zip?mois=2099-03"]) {
      const r = await anon.get(p, { maxRedirects: 0 });
      expect(r.status(), p).toBe(401);
      expect(await r.text()).not.toContain(nA);
    }
    await anon.dispose();
  });

  test("le PDF d'une facture d'un autre tenant reste 404 depuis la page", async ({ request }) => {
    expect((await request.get(`/api/admin/invoices/${idR}/pdf`)).status()).toBe(404);
    expect((await request.get(`/api/admin/invoices/${idC}/pdf`)).status()).toBe(200);
  });
});

test.describe("Démo — spécimens", () => {
  async function demoAdmin(browser: Browser): Promise<Page> {
    const page = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();
    await page.goto(`${DEMO}/login`);
    await page.fill('[name="email"]', EMAIL);
    await page.fill('[name="password"]', DEMO_PASSWORD);
    await Promise.all([page.waitForURL(/\/admin/), page.click('button[type="submit"]')]);
    return page;
  }

  test("la page démo affiche ses factures avec la mention SPÉCIMEN, sans export ; exports refusés (403)", async ({ browser }) => {
    const page = await demoAdmin(browser);
    await page.goto(`${DEMO}/admin/factures?mois=2099-03`);
    const rows = page.locator("[data-testid=invoice-table] tbody tr");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(nS);
    await expect(rows.first()).toContainText("SPÉCIMEN");
    await expect(page.getByRole("link", { name: /Export CSV/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /ZIP/ })).toHaveCount(0);
    for (const p of ["csv", "zip"]) {
      const r = await page.request.get(`${DEMO}/api/admin/factures/${p}?mois=2099-03`);
      expect(r.status(), p).toBe(403);
      expect(await r.text()).not.toContain(nS);
    }
    await page.context().close();
  });
});

test.describe("Conservation", () => {
  test("supprimer un tenant qui a des factures est refusé par la base (FK sans cascade) : rien n'est perdu", async () => {
    const tenantId = (await pool.query("INSERT INTO tenants (name, slug) VALUES ('Conservation', $1) RETURNING id", [`conservation-${S}`])).rows[0].id as string;
    const num = `F-2098-${S}`;
    await insertDoc({ tenantId, number: num, seq: 1, issuedAt: "2098-03-05T09:00:00Z", snap: withBuyer("Client Conservé") });
    await expect(pool.query("DELETE FROM tenants WHERE id = $1", [tenantId])).rejects.toMatchObject({ code: "23503" });
    expect((await pool.query("SELECT 1 FROM invoices WHERE number = $1", [num])).rowCount).toBe(1);
    // Nettoyage : factures puis Dossiers puis tenant.
    await pool.query("DELETE FROM invoices WHERE tenant_id = $1", [tenantId]);
    await pool.query("DELETE FROM dossiers WHERE tenant_id = $1", [tenantId]);
    await pool.query("DELETE FROM tenants WHERE id = $1", [tenantId]);
  });
});
