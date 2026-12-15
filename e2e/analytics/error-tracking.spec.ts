import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { startPosthogSink, type CapturedEvent } from "../helpers/posthog-sink";

/**
 * Spécification : Tests de non-régression > Error tracking (PostHog)
 * Serveur de la suite analytics : ERROR_TRACKING=1 (envoi hors production, vers le faux PostHog :3998)
 * et E2E_TEST_ROUTES=1 (/test-error plante exprès). Rien ne sort de la machine.
 */

const SITE = "http://localhost:3001";
const VITRINE = "http://directloc.localhost:3001";

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; rivalTenantId: string };

// Une IP neuve par test (limite : 20 envois / 10 min / IP sur /api/client-error).
let ipSeq = 0;
const freshIp = () => `10.31.${Math.floor(Math.random() * 250)}.${++ipSeq}`;
test.describe.configure({ mode: "serial" });

let sink: Awaited<ReturnType<typeof startPosthogSink>>;
const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL! });

test.beforeAll(async () => {
  sink = await startPosthogSink();
});
test.afterAll(async () => {
  await sink.stop();
  await pool.end();
});
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshIp() });
  // Le SDK navigateur (analytics) ne sort jamais de la machine.
  await context.route(/posthog\.com/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
});

const exceptions = () => sink.find("$exception");
const text = (e: CapturedEvent) => JSON.stringify(e);
const beaconReady = (page: Page) => expect(page.locator("html[data-error-beacon=on]")).toHaveCount(1);
const withMarker = (marker: string) => exceptions().filter((e) => text(e).includes(marker));
const post = (request: APIRequestContext, data: unknown, base = SITE, headers: Record<string, string> = {}) =>
  request.post(`${base}/api/client-error`, { data, headers: { "x-forwarded-for": freshIp(), ...headers } });

test("erreur serveur (rendu) : issue $exception nettoyée ; page d'erreur avec le contact de l'hôtel et « Réessayer »", async ({ page }) => {
  const res = await page.goto(`${SITE}/test-error`);
  expect(res?.status()).toBe(500);
  await expect(page.getByTestId("site-error")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Un problème est survenu" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Réessayer" })).toBeVisible();
  const contact = page.getByTestId("site-error-contact");
  await expect(contact).toContainText("+33 4 90 00 00 00");
  await expect(contact).toContainText("contact@mas-provencal.fr");

  // Serveur (onRequestError) : where next.render, route, tenant, sans email ni jeton.
  await expect.poll(() => exceptions().filter((e) => e.properties.where === "next.render").length).toBeGreaterThan(0);
  const server = exceptions().find((e) => e.properties.where === "next.render")!;
  expect(server.properties).toMatchObject({ surface: "server", tenant_id: ctx.tenantId, path: "/test-error" });
  expect(server.properties.$exception_list).toBeTruthy();
  expect(text(server)).not.toContain("voyageur@example.com");
  expect(text(server)).not.toContain("SECRET123");
});

test("erreur JS d'un site d'hôtel → /api/client-error → $exception, tenant de l'hôte, nettoyée", async ({ page }) => {
  await page.goto(`${SITE}/`);
  await beaconReady(page);
  const marker = `boom-site-${Date.now()}`;
  await page.evaluate((m) => {
    setTimeout(() => {
      throw new Error(`${m} pour client@hotel.fr`);
    });
  }, marker);
  await expect.poll(() => withMarker(marker).length).toBe(1);
  const ev = withMarker(marker)[0];
  expect(ev.properties).toMatchObject({ surface: "tenant_site", tenant_id: ctx.tenantId, where: "browser.error", path: "/" });
  expect(text(ev)).not.toContain("client@hotel.fr");
  expect(text(ev)).toContain("[email]");
  // Promesse rejetée non attrapée : aussi remontée.
  const rej = `rejet-${Date.now()}`;
  await page.evaluate((m) => void Promise.reject(new Error(m)), rej);
  await expect.poll(() => withMarker(rej).length).toBe(1);
  expect(withMarker(rej)[0].properties.where).toBe("browser.unhandledrejection");
});

test("navigateur : au plus 5 envois par page, jamais deux fois le même message, bruit ignoré", async ({ page }) => {
  await page.goto(`${SITE}/chambres`);
  await beaconReady(page);
  const marker = `rafale-${Date.now()}`;
  const calls: string[] = [];
  page.on("request", (r) => r.url().endsWith("/api/client-error") && calls.push(r.url()));
  await page.evaluate((m) => {
    for (let i = 0; i < 3; i++) setTimeout(() => { throw new Error(`${m}-même`); });
    for (let i = 0; i < 8; i++) setTimeout(() => { throw new Error(`${m}-${i}`); });
    setTimeout(() => { throw new Error("ResizeObserver loop limit exceeded"); });
  }, marker);
  await page.waitForTimeout(1500);
  expect(calls).toHaveLength(5);
  await expect.poll(() => withMarker(marker).length).toBe(5);
  expect(withMarker(`${marker}-même`)).toHaveLength(1);
});

test("x-tenant-id envoyé par le client ignoré : le tenant vient toujours de l'hôte", async ({ request }) => {
  const marker = `forge-${Date.now()}`;
  const res = await post(request, { kind: "error", name: "Error", message: marker, path: "/" }, SITE, { "x-tenant-id": ctx.rivalTenantId });
  expect(res.status()).toBe(204);
  await expect.poll(() => withMarker(marker).length).toBe(1);
  expect(withMarker(marker)[0].properties.tenant_id).toBe(ctx.tenantId);

  const v = `forge-vitrine-${Date.now()}`;
  expect((await post(request, { kind: "error", name: "Error", message: v, path: "/" }, VITRINE, { "x-tenant-id": ctx.rivalTenantId })).status()).toBe(204);
  await expect.poll(() => withMarker(v).length).toBe(1);
  // Sans hôtel : pas de tenant_id (le SDK retire les propriétés nulles).
  expect(withMarker(v)[0].properties.surface).toBe("vitrine");
  expect(withMarker(v)[0].properties.tenant_id ?? null).toBeNull();
});

test("corps invalides : toujours 204, rien d'envoyé (JSON cassé, tableau, sans message, type inconnu, > 16 Ko)", async ({ request }) => {
  const marker = `invalide-${Date.now()}`;
  const before = exceptions().length;
  const bodies: (string | object)[] = [
    "{pas du json",
    [{ message: marker }],
    { kind: "error" },
    { kind: "inconnu", message: marker },
    { kind: "error", message: 42 },
    { kind: "error", message: "Script error." },
    { kind: "error", message: `${marker}-gros`, stack: "x".repeat(17 * 1024) },
  ];
  for (const data of bodies) {
    const res = await request.post(`${SITE}/api/client-error`, {
      data: typeof data === "string" ? data : JSON.stringify(data),
      headers: { "Content-Type": "application/json", "x-forwarded-for": freshIp() },
    });
    expect(res.status()).toBe(204);
  }
  await new Promise((r) => setTimeout(r, 1000));
  expect(exceptions().length).toBe(before);
  // GET : pas de route.
  expect((await request.get(`${SITE}/api/client-error`)).status()).toBe(405);
});

test("XSS : un message <script> est transmis comme texte, la page d'erreur ne l'affiche pas", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss(); });
  const marker = `xss-${Date.now()}`;
  await page.goto(`${SITE}/`);
  await beaconReady(page);
  await page.evaluate((m) => setTimeout(() => { throw new Error(`<script>alert(1)</script>${m}`); }), marker);
  await expect.poll(() => withMarker(marker).length).toBe(1);
  await page.goto(`${SITE}/test-error`);
  await expect(page.getByTestId("site-error")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("<script>");
  expect(dialogs).toEqual([]);
});

test("limite : au-delà de 20 envois par IP en 10 min, 204 sans rien envoyer", async ({ request }) => {
  // IP neuve : les tests précédents ne comptent pas.
  const headers = { "x-forwarded-for": `10.32.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` };
  const marker = `limite-${Date.now()}`;
  for (let i = 0; i < 25; i++) {
    const res = await post(request, { kind: "error", name: "Error", message: `${marker}-${i}`, path: "/" }, SITE, headers);
    expect(res.status()).toBe(204);
  }
  await expect.poll(() => withMarker(marker).length).toBe(20);
  await new Promise((r) => setTimeout(r, 800));
  expect(withMarker(marker)).toHaveLength(20);
});

test("/test-error n'existe que pour les tests : la route est un 404 sans E2E_TEST_ROUTES (vérifié par le code)", async () => {
  const src = fs.readFileSync(path.join(process.cwd(), "app", "test-error", "page.tsx"), "utf-8");
  expect(src).toContain('process.env.E2E_TEST_ROUTES !== "1"');
  expect(src).toContain("notFound()");
});
