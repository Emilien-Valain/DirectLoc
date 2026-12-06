import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

/**
 * Spécification : Tests de non-régression > Facturation > Émission d'une facture (intégration)
 * Référence : .scratch/facturation/issues/03-facture-coeur.md, ADR-0014
 *
 * `issueInvoice` appelé par une sonde (sous-processus tsx) contre la DB de test : deux tenants
 * créés pour l'occasion (un vendeur assujetti, un hôtel démo en franchise), supprimés à la fin.
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { rivalTenantId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const STAMP = Date.now().toString(36);
const DEMO_SLUG = `inv-demo-${STAMP}`;

function probe(args: string[], env: Record<string, string> = {}) {
  const out = execFileSync("npx", ["tsx", path.join(__dirname, "invoice-issue-probe.ts"), ...args], {
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, ...env },
  });
  return JSON.parse(out.trim().split("\n").pop()!);
}

type Ids = { tenant: string; demo: string; room: string; demoRoom: string; d: Record<string, string>; rivalDossier: string };
const ids = {} as Ids;

async function tenant(slug: string, regime: "assujetti" | "franchise") {
  const { rows } = await pool.query(
    `INSERT INTO tenants (slug, name, config, legal_name, legal_form, siret, legal_address, vat_regime, vat_number)
     VALUES ($1, 'Hôtel Facture', '{"email":"hotel@example.com","phone":"0251000000"}', 'Facture Test SARL', 'SARL',
             '12345678900011', E'1 place du Test\\n85000 La Roche', $2, $3) RETURNING id`,
    [slug, regime, regime === "assujetti" ? "FR12345678901" : null],
  );
  const t = rows[0].id as string;
  const prop = (await pool.query("INSERT INTO properties (tenant_id, name) VALUES ($1, 'P') RETURNING id", [t])).rows[0].id;
  const room = (
    await pool.query(
      "INSERT INTO rooms (tenant_id, property_id, name, slug, price_per_night) VALUES ($1, $2, 'Chambre Bleue', $3, '100') RETURNING id",
      [t, prop, `bleue-${STAMP}`],
    )
  ).rows[0].id as string;
  return { t, room };
}

async function dossier(tenantId: string, opts: { company?: string } = {}) {
  return (
    await pool.query(
      `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email, guest_address, billing_company, billing_address, billing_vat_number)
       VALUES ($1, '2037-03-10', '2037-03-12', 'Jeanne Facture', 'jeanne-facture@example.com', '3 rue des Lilas', $2, $3, $4) RETURNING id`,
      [tenantId, opts.company ?? null, opts.company ? "5 rue Pro, 69002 Lyon" : null, opts.company ? "FR99999999999" : null],
    )
  ).rows[0].id as string;
}

async function booking(tenantId: string, dossierId: string, roomId: string, o: { total: string; status?: string; source?: string; paidAt?: string }) {
  return (
    await pool.query(
      `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source, paid_at)
       VALUES ($1, $2, $3, '2037-03-10', '2037-03-12', $4, $5, 'Jeanne Facture', 'jeanne-facture@example.com', 2, $6, $7) RETURNING id`,
      [tenantId, dossierId, roomId, o.total, o.status ?? "confirmed", o.source ?? "direct", o.paidAt ?? null],
    )
  ).rows[0].id as string;
}

const invoicesOf = async (tenantId: string) =>
  (await pool.query("SELECT * FROM invoices WHERE tenant_id = $1 ORDER BY seq", [tenantId])).rows;
const counterOf = async (tenantId: string) =>
  (await pool.query("SELECT kind, demo, last FROM invoice_counters WHERE tenant_id = $1", [tenantId])).rows;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const a = await tenant(`inv-${STAMP}`, "assujetti");
  const demo = await tenant(DEMO_SLUG, "franchise");
  Object.assign(ids, { tenant: a.t, room: a.room, demo: demo.t, demoRoom: demo.room, d: {} });

  // A : une chambre confirmée avec Extra 10 %, Fee 20 %, taxe de séjour ; une chambre annulée ; payé en ligne.
  ids.d.A = await dossier(a.t, { company: "Acme <b>SAS</b>" });
  const bA = await booking(a.t, ids.d.A, a.room, { total: "254.00" });
  await pool.query(
    `INSERT INTO booking_lines (booking_id, kind, label, unit, unit_price, vat_rate, quantity, total) VALUES
     ($1, 'extra', 'Petit-déjeuner', 'per_guest', '15.00', '10', 2, '30.00'),
     ($1, 'fee', 'Parking', 'per_stay', '20.00', '20', 1, '20.00'),
     ($1, 'tax', 'Taxe de séjour', 'per_guest_night', '1.00', NULL, 4, '4.00')`,
    [bA],
  );
  await booking(a.t, ids.d.A, a.room, { total: "100.00", status: "cancelled" });
  await pool.query(
    "INSERT INTO payments (tenant_id, dossier_id, amount, status, created_at) VALUES ($1, $2, '254.00', 'paid', '2037-02-01T10:00:00Z')",
    [a.t, ids.d.A],
  );
  // B : terminée, réglée sur place. C : confirmée, rien payé.
  ids.d.B = await dossier(a.t);
  await booking(a.t, ids.d.B, a.room, { total: "100.00", status: "completed", paidAt: "2037-03-12T09:00:00Z" });
  ids.d.C = await dossier(a.t);
  await booking(a.t, ids.d.C, a.room, { total: "80.00" });
  // Refus : en attente seulement, annulée seulement, OTA, sans chambre.
  ids.d.pending = await dossier(a.t);
  await booking(a.t, ids.d.pending, a.room, { total: "80.00", status: "pending" });
  ids.d.cancelled = await dossier(a.t);
  await booking(a.t, ids.d.cancelled, a.room, { total: "80.00", status: "cancelled" });
  ids.d.ota = await dossier(a.t);
  await booking(a.t, ids.d.ota, a.room, { total: "80.00", source: "airbnb" });
  ids.d.empty = await dossier(a.t);
  // Démo (franchise).
  ids.d.demo = await dossier(demo.t);
  await booking(demo.t, ids.d.demo, demo.room, { total: "90.00", paidAt: "2037-03-10T12:00:00Z" });
  ids.rivalDossier = await dossier(ctx.rivalTenantId);
});

test.afterAll(async () => {
  const tenants = [ids.tenant, ids.demo].filter(Boolean);
  await pool.query("DELETE FROM invoices WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM invoice_counters WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM payments WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM bookings WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM dossiers WHERE tenant_id = ANY($1::uuid[]) OR id = $2", [tenants, ids.rivalDossier]);
  await pool.query("DELETE FROM rooms WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM properties WHERE tenant_id = ANY($1::uuid[])", [tenants]);
  await pool.query("DELETE FROM tenants WHERE id = ANY($1::uuid[])", [tenants]);
  await pool.end();
});

test("refus sans rien écrire : pas de chambre confirmée, OTA, Dossier d'un autre tenant ou inconnu, facturation coupée, infos incomplètes", async () => {
  const t = ids.tenant;
  const out = probe(["issue", t, ids.d.pending, ids.d.cancelled, ids.d.empty, ids.d.ota, ids.rivalDossier, "00000000-0000-4000-8000-000000000000", "pas-un-uuid"]);
  expect(out.map((r: { reason: string }) => r.reason)).toEqual(["no_room", "no_room", "no_room", "ota", "not_found", "not_found", "not_found"]);
  expect(probe(["issue", "pas-un-uuid", ids.d.C])).toEqual([{ ok: false, reason: "not_found" }]);

  await pool.query("UPDATE tenants SET invoicing_enabled = false WHERE id = $1", [t]);
  expect(probe(["issue", t, ids.d.C])).toEqual([{ ok: false, reason: "disabled" }]);
  await pool.query("UPDATE tenants SET invoicing_enabled = true, siret = NULL, vat_number = '' WHERE id = $1", [t]);
  expect(probe(["issue", t, ids.d.C])).toEqual([
    { ok: false, reason: "incomplete", missing: ["SIRET", "n° de TVA intracommunautaire"] },
  ]);
  await pool.query("UPDATE tenants SET siret = '12345678900011', vat_number = 'FR12345678901' WHERE id = $1", [t]);

  expect(await invoicesOf(t)).toEqual([]);
  expect(await counterOf(t)).toEqual([]);
});

test("émissions simultanées : une facture par Dossier, numéros consécutifs sans trou", async () => {
  const t = ids.tenant;
  const out = probe(["issue", t, ids.d.A, ids.d.B, ids.d.A, ids.d.B, ids.d.A]);
  expect(out.every((r: { ok: boolean }) => r.ok)).toBe(true);
  const byDossier = (d: string) => out.filter((_: unknown, i: number) => [ids.d.A, ids.d.B, ids.d.A, ids.d.B, ids.d.A][i] === d);
  for (const d of [ids.d.A, ids.d.B]) {
    const rs = byDossier(d);
    expect(new Set(rs.map((r: { id: string }) => r.id)).size).toBe(1);
    expect(rs.filter((r: { created: boolean }) => r.created)).toHaveLength(1);
  }
  const rows = await invoicesOf(t);
  expect(rows.map((r) => r.seq)).toEqual([1, 2]);
  const year = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric" }).format(new Date());
  expect(rows.map((r) => r.number)).toEqual([`F-${year}-0001`, `F-${year}-0002`]);
  expect(rows.every((r) => r.kind === "invoice" && r.demo === false && r.credits_invoice_id === null)).toBe(true);
  expect(await counterOf(t)).toEqual([{ kind: "invoice", demo: false, last: 2 }]);

  // Rejouer (cron le lendemain) : la même facture, rien de neuf ; le suivant prend le rang 3.
  expect(probe(["issue", t, ids.d.A])[0]).toMatchObject({ ok: true, created: false, seq: rows.find((r) => r.dossier_id === ids.d.A).seq });
  expect(probe(["issue", t, ids.d.C])[0]).toMatchObject({ ok: true, created: true, seq: 3, number: `F-${year}-0003` });
});

test("instantané : vendeur, société acheteuse, chambres confirmées seules, TVA par taux, taxe hors TVA, acquittée", async () => {
  const [a] = (await pool.query("SELECT snapshot FROM invoices WHERE dossier_id = $1", [ids.d.A])).rows;
  const s = a.snapshot;
  expect(s.seller).toEqual({
    name: "Facture Test SARL",
    tradeName: "Hôtel Facture",
    legalForm: "SARL",
    siret: "12345678900011",
    address: "1 place du Test\n85000 La Roche",
    vatRegime: "assujetti",
    vatNumber: "FR12345678901",
    email: "hotel@example.com",
    phone: "0251000000",
  });
  expect(s.buyer).toMatchObject({ name: "Acme <b>SAS</b>", company: true, guestName: "Jeanne Facture", address: "5 rue Pro, 69002 Lyon", vatNumber: "FR99999999999" });
  expect(s.stay).toEqual({ checkIn: "2037-03-10", checkOut: "2037-03-12", nights: 2 });
  expect(s.rooms).toHaveLength(1); // la chambre annulée n'y est pas
  expect(s.rooms[0].lines.map((l: { kind: string; totalCents: number; vatRate: number | null }) => [l.kind, l.totalCents, l.vatRate])).toEqual([
    ["accommodation", 20000, 10],
    ["fee", 2000, 20], // ordre des lignes de la réservation (création, puis libellé)
    ["extra", 3000, 10],
    ["tax", 400, null],
  ]);
  expect(s.totals).toEqual({
    byRate: [
      { rate: 10, htCents: 20909, vatCents: 2091, ttcCents: 23000 },
      { rate: 20, htCents: 1667, vatCents: 333, ttcCents: 2000 },
    ],
    htCents: 22576,
    vatCents: 2424,
    ttcCents: 25000,
    touristTaxCents: 400,
    totalCents: 25400,
  });
  expect(s.paidAt).toBe("2037-02-01T10:00:00.000Z");

  const paid = (d: string) => pool.query("SELECT snapshot->>'paidAt' AS p FROM invoices WHERE dossier_id = $1", [d]).then((r) => r.rows[0].p);
  expect(await paid(ids.d.B)).toBe("2037-03-12T09:00:00.000Z"); // réglée sur place
  expect(await paid(ids.d.C)).toBeNull(); // rien payé : émise quand même, pas acquittée
});

test("immuable : Dossier, voyageur et vendeur modifiés après émission → même PDF, destinataire verrouillé", async () => {
  const t = ids.tenant;
  const [inv] = (await pool.query("SELECT id, number FROM invoices WHERE dossier_id = $1", [ids.d.A])).rows;
  const before = probe(["pdf", t, inv.id]);
  expect(before.found).toBe(true);
  expect(before.text).toContain(`N° ${inv.number}`);
  expect(before.text).toContain("Acme <b>SAS</b>");
  expect(before.text).toContain("Acquittée le 1 février 2037");

  await pool.query("UPDATE bookings SET total_price = '999.00' WHERE dossier_id = $1", [ids.d.A]);
  await pool.query("UPDATE dossiers SET billing_company = 'Autre SA', guest_name = 'Changé' WHERE id = $1", [ids.d.A]);
  await pool.query("UPDATE tenants SET legal_name = 'Nouveau Nom SAS', vat_regime = 'franchise' WHERE id = $1", [t]);

  const after = probe(["pdf", t, inv.id]);
  expect(after.sha).toBe(before.sha);
  expect(after.text).not.toContain("Autre SA");
  expect(after.text).not.toContain("999,00");
  expect(probe(["issue", t, ids.d.A])[0]).toMatchObject({ ok: true, created: false, id: inv.id });
  expect(probe(["billing", t, ids.d.A])).toBe("locked");
  // Non émis : modifiable ; autre tenant : introuvable, jamais d'erreur.
  expect(probe(["billing", t, ids.d.pending])).toBe(true);
  expect(probe(["pdf", ctx.rivalTenantId, inv.id])).toEqual({ found: false });
});

test("démo : séquence à part, facture marquée démo, filigrane SPÉCIMEN, franchise art. 293 B", async () => {
  const out = probe(["issue", ids.demo, ids.d.demo], { DEMO_TENANT_SLUG: DEMO_SLUG });
  expect(out[0]).toMatchObject({ ok: true, created: true, seq: 1, demo: true });
  expect(await counterOf(ids.demo)).toEqual([{ kind: "invoice", demo: true, last: 1 }]);
  const [row] = await invoicesOf(ids.demo);
  expect(row.snapshot.totals.byRate).toEqual([]);
  expect(row.snapshot.totals.vatCents).toBe(0);
  const pdf = probe(["pdf", ids.demo, row.id]);
  expect(pdf.text).toContain("SPÉCIMEN");
  expect(pdf.text).toContain("TVA non applicable, art. 293 B du CGI");
});
