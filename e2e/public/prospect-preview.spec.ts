import { test, expect, type APIRequestContext } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import sharp from "sharp";
import { fillGuestContact } from "../helpers/guest";
import { startSmtpSink } from "../helpers/smtp-sink";

/**
 * Spécification : Tests de non-régression > Public > Démos de prospects
 * Le CRM crée la démo sur le domaine vitrine, le prospect l'ouvre par son lien secret.
 */
const HOST = "http://apercu.localhost:3001";
const headers = { Authorization: "Bearer " + process.env.AUDIT_PUBLISH_KEY };
const api = (token: string) => `http://directloc.localhost:3001/apercu/${token}`;
const newToken = () => randomBytes(24).toString("hex");
const DATA = {
  name: "Gîtes <script>alert(1)</script>",
  town: "Les Epesses",
  template: "standard",
  email: "prospect@example.com",
  unitWord: "gites",
  story: "Trois gîtes au calme.",
  rooms: [
    { name: "Le Tilleul", description: "Gîte de plain-pied.", capacity: 4, price: 120 },
    { name: "La Grange", description: "", capacity: 6, price: null },
  ],
};

let pool: Pool;
const created: string[] = [];
test.beforeAll(() => {
  pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
});
test.afterEach(async ({ request }) => {
  for (const t of created.splice(0)) await request.delete(api(t), { headers });
});
test.afterAll(async () => {
  const left = await pool.query("SELECT count(*)::int n FROM tenants WHERE slug LIKE 'apercu-%'");
  await pool.end();
  expect(left.rows[0].n).toBe(0);
});

async function create(request: APIRequestContext, data: object = DATA) {
  const token = newToken();
  created.push(token);
  const res = await request.put(api(token), { data, headers });
  expect(res.status()).toBe(201);
  const { rows } = await pool.query("SELECT id FROM tenants WHERE slug = $1", ["apercu-" + token]);
  return { token, id: rows[0].id as string };
}
const image = () => sharp({ create: { width: 40, height: 30, channels: 3, background: "#884422" } }).jpeg().toBuffer();

test("API : clé exigée, données strictes, jeton unique", async ({ request }) => {
  const token = newToken();
  expect((await request.put(api(token), { data: DATA })).status()).toBe(404);
  expect((await request.put(api("pas-un-jeton"), { data: DATA, headers })).status()).toBe(404);
  for (const bad of [{ rooms: [] }, { notes: "privé" }, { template: "inconnu" }, { primaryColor: "red;}" }, { rooms: [{ ...DATA.rooms[0], price: 0 }] }]) {
    expect((await request.put(api(token), { data: { ...DATA, ...bad }, headers })).status()).toBe(400);
  }
  const made = await create(request);
  expect((await request.put(api(made.token), { data: DATA, headers })).status()).toBe(409);
  for (const method of ["get", "post", "patch", "delete"] as const) {
    expect((await request[method](api(made.token))).status()).toBe(404);
  }
  expect((await request.get(api(made.token), { headers })).status()).toBe(200);
});

test("Lien secret : bandeau, noindex, formule, contenu échappé ; rien sans le lien", async ({ request, page }) => {
  const { token } = await create(request);
  expect((await request.get(HOST + "/")).status()).toBe(404);
  expect((await request.get(`${HOST}/p/${newToken()}`)).status()).toBe(404);

  let dialog = false;
  page.on("dialog", (d) => { dialog = true; void d.dismiss(); });
  const res = await page.goto(`${HOST}/p/${token}`);
  expect(res?.status()).toBe(200);
  expect(res?.headers()["x-robots-tag"]).toContain("noindex");
  expect(page.url()).toBe(HOST + "/"); // le jeton ne reste pas dans l'adresse
  const banner = page.getByTestId("preview-banner");
  await expect(banner).toContainText("pas le site officiel");
  await expect(banner).toContainText("Non référencée sur internet");
  await expect(banner).toContainText("69 € / mois");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("<script>");
  expect(dialog).toBe(false);

  await page.goto(`${HOST}/chambres/la-grange-2`);
  await expect(page.getByText("Tarif affiché à titre d'exemple.")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("Administration sans mot de passe, réservations d'exemple, écritures sensibles refusées", async ({ request, page }) => {
  const first = await create(request);
  const second = await create(request, { ...DATA, name: "Autre gîte" });
  await page.goto(`${HOST}/p/${first.token}`);
  await page.getByRole("link", { name: "Essayer l'administration" }).click();
  await page.waitForURL(/\/admin/);
  await expect(page.getByTestId("demo-banner")).toContainText("réservations d'exemple");
  await page.goto(`${HOST}/admin/reservations`);
  await expect(page.getByText(/\(exemple\)/).first()).toBeVisible();
  expect((await page.request.post(`${HOST}/api/admin/stripe/connect`)).status()).toBe(403);
  expect((await page.request.delete(`${HOST}/api/admin/hero-photo`)).status()).toBe(403);

  // Autre démo dans le même navigateur : sa propre administration, jamais celle de la première.
  await page.goto(`${HOST}/p/${second.token}`);
  expect((await page.request.post(`${HOST}/api/admin/ical-sync`)).status()).toBe(403);
  await page.goto(`${HOST}/admin`);
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByText("Autre gîte").filter({ visible: true }).first()).toBeVisible();
});

test("Réservation : arrêt avant le paiement, rien de conservé, aucun email", async ({ request, page }) => {
  const { token, id } = await create(request);
  const count = async () => (await pool.query("SELECT count(*)::int n FROM dossiers WHERE tenant_id = $1", [id])).rows[0].n;
  const before = await count();
  const { rows } = await pool.query("SELECT id FROM rooms WHERE tenant_id = $1 ORDER BY created_at LIMIT 1", [id]);
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const sink = await startSmtpSink();
  try {
    await page.goto(`${HOST}/p/${token}`);
    await page.goto(`${HOST}/reserver/${rows[0].id}?checkIn=${day(60)}&checkOut=${day(63)}`);
    await expect(page.getByTestId("demo-test-card")).toHaveCount(0);
    await fillGuestContact(page, { lastName: "Test", email: "ada@example.com" });
    await page.locator('form button[type="submit"]').last().click();
    await page.waitForURL(/\/reserver\/fin-demo/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("votre voyageur paie");
    expect(await count()).toBe(before);
    expect(sink.mails).toHaveLength(0);
  } finally {
    await sink.stop();
  }
});

test("Photos : plafond de 10, image invalide refusée, tout est effacé avec la démo", async ({ request }) => {
  const { token, id } = await create(request);
  const send = (body: Buffer, room?: number) =>
    request.post(api(token) + (room === undefined ? "" : `?room=${room}`), { headers: { ...headers, "Content-Type": "application/octet-stream" }, data: body });
  expect((await send(Buffer.from("<svg onload=alert(1)>"))).status()).toBe(400);
  expect((await send(await image(), 9)).status()).toBe(400);
  for (let i = 0; i < 10; i++) expect((await send(await image(), i < 2 ? i : undefined)).status()).toBe(204);
  expect((await send(await image())).status()).toBe(400);

  const { rows } = await pool.query("SELECT config FROM tenants WHERE id = $1", [id]);
  expect(rows[0].config.galleryPhotos).toHaveLength(7);
  expect((await request.get(HOST + rows[0].config.heroPhoto.url)).status()).toBe(200);
  const root = process.env.UPLOADS_DIR ?? path.join(process.cwd(), "uploads");
  expect(existsSync(path.join(root, "tenants", id))).toBe(true);

  expect((await request.delete(api(token), { headers })).status()).toBe(204);
  for (const kind of ["tenants", "rooms"]) expect(existsSync(path.join(root, kind, id))).toBe(false);
  expect((await pool.query("SELECT 1 FROM users WHERE email = $1", [`apercu-${token}@apercu.invalid`])).rowCount).toBe(0);
});

test("Le prospect supprime sa démo : lien mort tout de suite", async ({ request, page }) => {
  const { token } = await create(request);
  await page.goto(`${HOST}/p/${token}`);
  await page.getByRole("link", { name: "Supprimer cette démo" }).click();
  await page.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(page.getByRole("heading", { name: "La démo est supprimée" })).toBeVisible();
  expect((await page.goto(`${HOST}/p/${token}`))?.status()).toBe(404);
  expect((await request.get(api(token), { headers })).status()).toBe(404);
});

test("Expiration : lien fermé, purge nocturne, prolongation, hôtel signé jamais effacé", async ({ request }) => {
  const [expired, kept, signed] = [await create(request), await create(request), await create(request)];
  await pool.query("UPDATE tenants SET demo_expires_at = now() - interval '1 day' WHERE id = ANY($1)", [[expired.id, kept.id]]);
  expect((await request.get(`${HOST}/p/${expired.token}`)).status()).toBe(404);
  expect((await request.patch(api(kept.token), { headers })).status()).toBe(200);
  // Signature : slug et date retirés, le vrai site ne peut plus être visé par la purge ni par l'API.
  const slug = `signe-${Date.now()}`;
  await pool.query("UPDATE tenants SET slug = $2, demo_expires_at = NULL WHERE id = $1", [signed.id, slug]);
  try {
    const res = await request.get("/api/cron/demo-reset", { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
    expect(res.status()).toBe(200);
    expect((await res.json()).previews).toBe(1);
    await request.delete(api(signed.token), { headers });
    const { rows } = await pool.query("SELECT id FROM tenants WHERE id = ANY($1)", [[expired.id, kept.id, signed.id]]);
    expect(rows.map((r) => r.id).sort()).toEqual([kept.id, signed.id].sort());
    expect((await request.get(`${HOST}/p/${kept.token}`)).status()).toBe(200);
  } finally {
    await pool.query("UPDATE tenants SET slug = $2, demo_expires_at = now() WHERE id = $1", [signed.id, "apercu-" + signed.token]);
  }
});
