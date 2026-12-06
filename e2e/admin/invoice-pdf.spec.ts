import { test, expect, request as playwrightRequest } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { pdfText, sampleSnapshot } from "../helpers/invoice";

/**
 * Spécification : Tests de non-régression > Admin > Téléchargement d'une facture (PDF)
 * Issue `.scratch/facturation/issues/03-facture-coeur.md`, ADR-0014.
 *
 * Factures insérées en SQL (l'émission elle-même est couverte par `e2e/unit/invoice-issue.spec.ts`),
 * numéros `F-2099-…` propres à ce run, supprimées en afterAll avec leurs Dossiers.
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; rivalTenantId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const STAMP = Date.now().toString(36);
const EMAIL = `invoice-pdf-${STAMP}@example.com`;

async function insertInvoice(tenantId: string, opts: { number: string; buyer?: string; demo?: boolean }) {
  const dossierId = (
    await pool.query(
      `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email)
       VALUES ($1, '2037-03-10', '2037-03-12', 'Voyageur PDF', $2) RETURNING id`,
      [tenantId, EMAIL],
    )
  ).rows[0].id as string;
  const snap = sampleSnapshot();
  if (opts.buyer) snap.buyer = { ...snap.buyer, name: opts.buyer, guestName: opts.buyer };
  const id = (
    await pool.query(
      `INSERT INTO invoices (tenant_id, dossier_id, kind, number, seq, issued_at, snapshot, demo)
       VALUES ($1, $2, 'invoice', $3, 1, '2026-12-06T09:00:00Z', $4, $5) RETURNING id`,
      [tenantId, dossierId, opts.number, JSON.stringify(snap), opts.demo ?? false],
    )
  ).rows[0].id as string;
  return { id, dossierId };
}

let own: { id: string; dossierId: string };
let rival: { id: string; dossierId: string };

test.beforeAll(async () => {
  own = await insertInvoice(ctx.tenantId, { number: `F-2099-${STAMP}`, buyer: "<script>alert(1)</script>" });
  rival = await insertInvoice(ctx.rivalTenantId, { number: `F-2099-R${STAMP}`, buyer: "Secret Rival SA" });
});

test.afterAll(async () => {
  await pool.query("DELETE FROM invoices WHERE dossier_id IN (SELECT id FROM dossiers WHERE guest_email = $1)", [EMAIL]);
  await pool.query("DELETE FROM dossiers WHERE guest_email = $1", [EMAIL]);
  await deleteOrphanDossiers(pool);
  await pool.end();
});

test.describe("Admin — téléchargement d'une facture", () => {
  test("facture du tenant : PDF rendu depuis l'instantané, nommé d'après son numéro, texte échappé", async ({ request }) => {
    const res = await request.get(`/api/admin/invoices/${own.id}/pdf`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("application/pdf");
    expect(res.headers()["content-disposition"]).toContain(`facture-F-2099-${STAMP}.pdf`);
    const body = await res.body();
    expect(body.subarray(0, 5).toString()).toBe("%PDF-");
    const text = pdfText(body);
    expect(text).toContain(`N° F-2099-${STAMP}`);
    expect(text).toContain("<script>alert(1)</script>"); // un PDF n'exécute rien : le texte est tel quel
    // Deux téléchargements : mêmes octets (instantané figé, dates du document = date d'émission).
    expect((await (await request.get(`/api/admin/invoices/${own.id}/pdf`)).body()).equals(body)).toBe(true);
  });

  test("facture d'un autre tenant, UUID inexistant, id invalide : 404, jamais 500, rien ne fuit", async ({ request }) => {
    for (const id of [rival.id, "00000000-0000-4000-8000-000000000000", "pas-un-uuid", "%27%20OR%201=1", rival.dossierId]) {
      const res = await request.get(`/api/admin/invoices/${id}/pdf`);
      expect(res.status(), id).toBe(404);
      expect(await res.text()).not.toContain("Secret Rival");
    }
  });

  test("sans session : 401, aucun PDF", async ({ baseURL }) => {
    const anon = await playwrightRequest.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    const res = await anon.get(`/api/admin/invoices/${own.id}/pdf`, { maxRedirects: 0 });
    expect(res.status()).toBe(401);
    expect(res.headers()["content-type"] ?? "").not.toContain("pdf");
    await anon.dispose();
  });
});
