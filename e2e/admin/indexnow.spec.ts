import { test, expect } from "@playwright/test";
import http from "http";
import fs from "fs";
import path from "path";
import { eq } from "drizzle-orm";
import crypto from "crypto";
import { hashPassword } from "better-auth/crypto";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { tenants } from "../../db/schema";
import { confirmDialog } from "../helpers/confirm";
import { deleteRoomsByName } from "../helpers/intake";

/**
 * IndexNow (Bing → recherche ChatGPT) : fichier-clé, envois au fil des modifications, envoi initial.
 * Le faux point d'entrée IndexNow écoute sur INDEXNOW_ENDPOINT (playwright.config.ts, port 3997).
 * Spécification : Tests de non-régression > IndexNow
 */

const KEY = "test-indexnow-key-0123456789";
const DOMAIN = "test-tenant.example";
const VITRINE = "http://directloc.localhost:3001";
const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string };

type Submission = { host: string; key: string; keyLocation: string; urlList: string[] };

let pool: Pool;
let server: http.Server;
const received: Submission[] = [];

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      try { received.push(JSON.parse(body)); } catch {}
      res.writeHead(200).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(3997, resolve));
  // Un hôtel sans domaine n'envoie rien : on en donne un le temps du fichier.
  pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL! });
  await drizzle(pool).update(tenants).set({ domain: DOMAIN }).where(eq(tenants.id, ctx.tenantId));
});

test.afterAll(async () => {
  await drizzle(pool).update(tenants).set({ domain: null }).where(eq(tenants.id, ctx.tenantId));
  await pool.end();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("fichier-clé servi sur le site client et sur la vitrine", async ({ request }) => {
  for (const url of ["/indexnow.txt", `${VITRINE}/indexnow.txt`]) {
    const res = await request.get(url);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/plain");
    expect(await res.text()).toBe(KEY);
  }
});

test("création puis suppression d'une chambre → URL envoyées à IndexNow", async ({ page }) => {
  const name = `Chambre IndexNow ${Date.now().toString(36)}`;
  try {
    received.length = 0;
    await page.goto("/admin/chambres/new");
    await page.fill('[name="nom"]', name);
    await page.fill('[name="prix"]', "90");
    await page.fill('[name="capacite"]', "2");
    await page.click('[type="submit"]');
    await expect(page).toHaveURL("/admin/chambres");

    await expect.poll(() => received.length).toBeGreaterThan(0);
    const created = received[0];
    expect(created.host).toBe(DOMAIN);
    expect(created.key).toBe(KEY);
    expect(created.keyLocation).toBe(`https://${DOMAIN}/indexnow.txt`);
    expect(created.urlList).toContain(`https://${DOMAIN}/chambres`);
    const roomUrl = created.urlList.find((u) => u.includes("/chambres/chambre-indexnow-"));
    expect(roomUrl).toBeTruthy();

    // La suppression signale l'URL disparue (404 à désindexer).
    received.length = 0;
    await page.locator(`[data-room-name="${name}"]`).getByRole("button", { name: "Supprimer" }).click();
    await confirmDialog(page);
    await expect(page.locator(`[data-room-name="${name}"]`)).toHaveCount(0);
    await expect.poll(() => received.flatMap((s) => s.urlList)).toContain(roomUrl);
  } finally {
    await deleteRoomsByName(ctx.tenantId, name);
  }
});

test("hôtel sans domaine → aucun envoi", async ({ page }) => {
  await drizzle(pool).update(tenants).set({ domain: null }).where(eq(tenants.id, ctx.tenantId));
  const suffix = Date.now().toString(36);
  const name = `Chambre SansDomaine ${suffix}`;
  const control = `Chambre Temoin ${suffix}`;
  const create = async (nom: string) => {
    await page.goto("/admin/chambres/new");
    await page.fill('[name="nom"]', nom);
    await page.fill('[name="prix"]', "90");
    await page.fill('[name="capacite"]', "1");
    await page.click('[type="submit"]');
    await expect(page).toHaveURL("/admin/chambres");
  };
  try {
    received.length = 0;
    await create(name);

    // Signal positif plutôt qu'un sleep : le domaine est rendu, une 2e chambre (témoin) DOIT être envoyée ;
    // quand son envoi est arrivé, celui de la chambre sans domaine (créée avant) aurait dû l'être aussi.
    await drizzle(pool).update(tenants).set({ domain: DOMAIN }).where(eq(tenants.id, ctx.tenantId));
    await create(control);
    await expect.poll(() => received.flatMap((s) => s.urlList).some((u) => u.includes("/chambres/chambre-temoin-"))).toBe(true);
    expect(received.flatMap((s) => s.urlList).some((u) => u.includes("chambre-sansdomaine-"))).toBe(false);
  } finally {
    await deleteRoomsByName(ctx.tenantId, name);
    await deleteRoomsByName(ctx.tenantId, control);
    await drizzle(pool).update(tenants).set({ domain: DOMAIN }).where(eq(tenants.id, ctx.tenantId));
  }
});

test("envoi initial : sans Authorization → 401 (ou 500 si CRON_SECRET absent)", async ({ request }) => {
  const res = await request.get("/api/cron/indexnow");
  expect([401, 500]).toContain(res.status());
  expect((await request.get("/api/cron/indexnow", { headers: { Authorization: "Bearer faux" } })).status()).not.toBe(200);
});

test("envoi initial : toutes les pages de l'hôtel + accueil vitrine", async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  test.skip(!secret, "CRON_SECRET non configuré dans l'environnement de test");
  received.length = 0;
  const res = await request.get("/api/cron/indexnow", { headers: { Authorization: `Bearer ${secret}` } });
  expect(res.status()).toBe(200);
  const site = received.find((s) => s.host === DOMAIN);
  expect(site?.urlList).toEqual(expect.arrayContaining([`https://${DOMAIN}/`, `https://${DOMAIN}/chambres`, `https://${DOMAIN}/chambres/chambre-api-test`]));
  expect(received.find((s) => s.host === "directloc.localhost")?.urlList).toEqual(["https://directloc.localhost/"]);
});

test("hôtel démo : aucun envoi, hôtel normal : un envoi", async ({ browser }) => {
  const suffix = Date.now().toString(36);
  const demoHost = `demo-${suffix}.example`;
  const demoName = `Chambre Demo ${suffix}`;
  const control = `Chambre Normal ${suffix}`;
  const email = `indexnow-demo-${suffix}@example.com`;
  const password = "indexnow-demo-password-123";
  const userId = crypto.randomBytes(16).toString("base64url");
  let demoId: string | undefined;
  let createdTenant = false;
  let previousDomain: string | null = null;
  try {
    const existing = await pool.query("SELECT id, domain FROM tenants WHERE slug = 'demo-tenant'");
    if (existing.rows[0]) {
      demoId = existing.rows[0].id;
      previousDomain = existing.rows[0].domain;
    } else {
      demoId = (await pool.query("INSERT INTO tenants (name, slug) VALUES ('Hôtel Démo', 'demo-tenant') RETURNING id")).rows[0].id;
      createdTenant = true;
    }
    // Un domaine est posé : sans le garde démo, l'envoi partirait bel et bien.
    await pool.query("UPDATE tenants SET domain = $2 WHERE id = $1", [demoId, demoHost]);
    await pool.query("INSERT INTO users (id, name, email, email_verified) VALUES ($1, 'IndexNow Demo', $2, true)", [userId, email]);
    await pool.query(
      "INSERT INTO accounts (id, account_id, provider_id, user_id, password) VALUES ($1, $2, 'credential', $2, $3)",
      [crypto.randomBytes(16).toString("base64url"), userId, await hashPassword(password)],
    );
    await pool.query("INSERT INTO user_tenants (user_id, tenant_id) VALUES ($1, $2)", [userId, demoId]);

    const create = async (page: import("@playwright/test").Page, base: string, nom: string) => {
      await page.goto(`${base}/admin/chambres/new`);
      await page.fill('[name="nom"]', nom);
      await page.fill('[name="prix"]', "90");
      await page.fill('[name="capacite"]', "1");
      await page.click('[type="submit"]');
      await expect(page).toHaveURL(/\/admin\/chambres$/);
    };

    received.length = 0;
    const demoCtx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const demoPage = await demoCtx.newPage();
    const demoBase = "http://demo-tenant.localhost:3001";
    await demoPage.goto(`${demoBase}/login`);
    await demoPage.fill('[name="email"]', email);
    await demoPage.fill('[name="password"]', password);
    await Promise.all([demoPage.waitForURL(/\/admin/), demoPage.click('button[type="submit"]')]);
    await create(demoPage, demoBase, demoName);
    await demoCtx.close();

    // Témoin : l'hôtel normal (domaine posé) DOIT envoyer ; son envoi arrivé, celui de la démo (avant) l'aurait été aussi.
    const normal = await browser.newContext({ storageState: "e2e/.auth/admin.json" });
    const normalPage = await normal.newPage();
    await create(normalPage, "http://localhost:3001", control);
    await normal.close();
    await expect.poll(() => received.filter((s) => s.host === DOMAIN).length).toBe(1);
    expect(received.filter((s) => s.host === DOMAIN)[0].urlList.some((u) => u.includes("/chambres/chambre-normal-"))).toBe(true);
    expect(received.filter((s) => s.host === demoHost)).toHaveLength(0);
    expect(received.flatMap((s) => s.urlList).some((u) => u.includes("chambre-demo-"))).toBe(false);
  } finally {
    await deleteRoomsByName(ctx.tenantId, control);
    if (demoId) await deleteRoomsByName(demoId, demoName);
    await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    if (demoId && createdTenant) await pool.query("DELETE FROM tenants WHERE id = $1", [demoId]);
    else if (demoId) await pool.query("UPDATE tenants SET domain = $2 WHERE id = $1", [demoId, previousDomain]);
  }
});
