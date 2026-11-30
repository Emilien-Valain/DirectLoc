import { test, expect } from "@playwright/test";
import fs from "fs";
import http from "http";
import type { AddressInfo } from "net";
import path from "path";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { icalBlocks, icalSources } from "../../db/schema";

/**
 * Spécification : Tests de non-régression > Admin > Synchronisation iCal
 *
 * Une plateforme qui répond 200 avec une page HTML (erreur, maintenance, login)
 * ne doit pas être lue comme « plus aucune réservation » : sinon tous les blocs
 * importés sont effacés et la chambre paraît libre sur le site direct.
 *
 * Le flux est servi par un petit serveur local (ICAL_ALLOW_PRIVATE=1 côté webServer) :
 * d'abord un vrai calendrier, puis une page HTML en 200 (audit 2026-10b/07).
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string };

const ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//test//html-guard//FR",
  "BEGIN:VEVENT",
  "UID:html-guard-test",
  "DTSTART;VALUE=DATE:20310310",
  "DTEND;VALUE=DATE:20310314",
  "SUMMARY:Réservé Airbnb",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");
const HTML = "<!DOCTYPE html><html><body><h1>Maintenance</h1></body></html>";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL! });
const db = drizzle(pool);
let body = ICS;
let custom: ((res: http.ServerResponse) => void) | null = null;
const server = http.createServer((_req, res) => {
  if (custom) return custom(res);
  res.writeHead(200, { "Content-Type": body === ICS ? "text/calendar" : "text/html" });
  res.end(body);
});
let sourceId: string;

test.beforeAll(async () => {
  // Écoute IPv4+IPv6 : seul le nom `localhost` est exempté du garde anti-SSRF.
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const [source] = await db
    .insert(icalSources)
    .values({
      tenantId: ctx.tenantId,
      roomId: ctx.apiRoomId,
      name: "Source HTML (test)",
      url: `http://localhost:${port}/feed.ics`,
    })
    .returning({ id: icalSources.id });
  sourceId = source.id;
});

test.afterAll(async () => {
  await db.delete(icalBlocks).where(eq(icalBlocks.sourceId, sourceId));
  await db.delete(icalSources).where(eq(icalSources.id, sourceId));
  await pool.end();
  server.close();
});

test("iCal : une réponse HTML en 200 n'efface pas les blocs déjà importés", async ({ page }) => {
  const blocks = () => db.select().from(icalBlocks).where(eq(icalBlocks.sourceId, sourceId));

  // 1. Flux valide : le bloc est importé.
  const first = await page.request.post("/api/admin/ical-sync");
  expect(first.ok()).toBeTruthy();
  expect(await blocks()).toHaveLength(1);

  // 2. La plateforme sert une page HTML en 200 : erreur signalée, bloc conservé.
  body = HTML;
  const second = await page.request.post("/api/admin/ical-sync");
  expect(second.ok()).toBeTruthy();
  expect((await second.json()).errors).toBe((await first.json()).errors + 1);
  expect(await blocks()).toHaveLength(1);
});

// Audit 2026-11/01 : plafonds de taille (2 Mo) et d'événements (5 000), blocs existants conservés.
test.describe("iCal : flux démesurés refusés sans rien effacer", () => {
  test.describe.configure({ mode: "serial" });
  const blocks = () => db.select().from(icalBlocks).where(eq(icalBlocks.sourceId, sourceId));
  const vevent = (i: number) =>
    `BEGIN:VEVENT\r\nUID:big-${i}\r\nDTSTART;VALUE=DATE:20320101\r\nDTEND;VALUE=DATE:20320102\r\nEND:VEVENT\r\n`;

  test.beforeEach(async ({ page }) => {
    custom = null;
    body = ICS;
    const r = await page.request.post("/api/admin/ical-sync");
    expect(r.ok()).toBeTruthy();
    expect((await blocks()).map((b) => b.uid)).toEqual(["html-guard-test"]);
  });
  test.afterEach(() => {
    custom = null;
    body = ICS;
  });

  async function expectRefused(page: import("@playwright/test").Page) {
    const res = await page.request.post("/api/admin/ical-sync");
    expect(res.ok()).toBeTruthy();
    expect((await res.json()).errors).toBeGreaterThanOrEqual(1);
    expect((await blocks()).map((b) => b.uid)).toEqual(["html-guard-test"]);
  }

  test("flux de 3 Mo : refusé, bloc existant conservé", async ({ page }) => {
    body = "BEGIN:VCALENDAR\r\n" + "X-PAD:" + "a".repeat(70) + "\r\n".repeat(1) +
      ("X-PAD:" + "a".repeat(70) + "\r\n").repeat(45_000) + vevent(1) + "END:VCALENDAR\r\n";
    expect(body.length).toBeGreaterThan(3 * 1024 * 1024);
    await expectRefused(page);
  });

  test("5 001 événements : refusé, aucun nouveau bloc", async ({ page }) => {
    body = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" +
      Array.from({ length: 5001 }, (_, i) => vevent(i)).join("") + "END:VCALENDAR\r\n";
    expect(body.length).toBeLessThan(2 * 1024 * 1024);
    await expectRefused(page);
  });

  test("flux chunked sans content-length, sans fin : coupé en moins de 10 s", async ({ page }) => {
    custom = (res) => {
      res.writeHead(200, { "Content-Type": "text/calendar" });
      res.write("BEGIN:VCALENDAR\r\n");
      const chunk = "X-PAD:" + "a".repeat(1000) + "\r\n";
      const timer = setInterval(() => {
        if (res.destroyed) return clearInterval(timer);
        res.write(chunk.repeat(100));
      }, 5);
      res.on("close", () => clearInterval(timer));
    };
    const t0 = Date.now();
    await expectRefused(page);
    expect(Date.now() - t0).toBeLessThan(10_000);
  });
});

// Audit 2026-11/05 : un sourceId malformé ou inconnu ne produit pas de 500 et ne change rien.
test("iCal : sourceId malformé ou inconnu → ni erreur, ni suppression, ni modification", async ({ page }) => {
  await page.goto("/admin/parametres?tab=calendriers");
  await page.waitForLoadState("networkidle"); // hydratation terminée avant de bricoler le champ
  const card = page.getByTestId(`ical-source-${sourceId}`);
  await expect(card).toBeVisible();
  const toggle = card.locator("form", { has: page.locator('input[name="sourceId"]') });
  const before = (await db.select().from(icalSources).where(eq(icalSources.id, sourceId)))[0];

  for (const bad of ["pas-un-uuid", "00000000-0000-4000-8000-000000000000"]) {
    await toggle.locator('input[name="sourceId"]').evaluate((el, v) => ((el as HTMLInputElement).value = v), bad);
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/admin/parametres")),
      toggle.locator('button[type="submit"]').click(),
    ]);
    await expect(page.getByText(/Cette page n.a pas pu s.afficher/)).toHaveCount(0);
    await expect(page.getByTestId(`ical-source-${sourceId}`)).toBeVisible();
  }
  const after = (await db.select().from(icalSources).where(eq(icalSources.id, sourceId)))[0];
  expect(after.active).toBe(before.active);
});

// Audit 2026-11b/08 : upsert par lots de 500, dédoublonné par uid.
test.describe("iCal : upsert par lots", () => {
  test.describe.configure({ mode: "serial" });
  const blocks = () => db.select().from(icalBlocks).where(eq(icalBlocks.sourceId, sourceId));
  const ev = (uid: string, start: string, end: string, summary = "Résa") =>
    `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;VALUE=DATE:${start}\r\nDTEND;VALUE=DATE:${end}\r\nSUMMARY:${summary}\r\nEND:VEVENT\r\n`;
  const cal = (events: string[]) => "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + events.join("") + "END:VCALENDAR\r\n";
  const sync = async (page: import("@playwright/test").Page) => {
    const res = await page.request.post("/api/admin/ical-sync");
    expect(res.ok()).toBeTruthy();
    return res.json();
  };

  test.beforeEach(() => {
    custom = null;
  });
  test.afterEach(async ({ page }) => {
    custom = null;
    body = ICS;
    await sync(page); // remet la source dans son état d'origine (un seul bloc)
    await db.delete(icalBlocks).where(eq(icalBlocks.sourceId, sourceId));
  });

  test("même UID deux fois dans un flux : un seul bloc, la dernière occurrence gagne", async ({ page }) => {
    body = cal([ev("dup-1", "20330101", "20330103", "Premier"), ev("dup-1", "20330105", "20330108", "Dernier")]);
    const before = (await sync(page)).errors;
    const rows = await blocks();
    expect(rows).toHaveLength(1);
    expect(rows[0].uid).toBe("dup-1");
    expect(rows[0].summary).toBe("Dernier");
    // Dates sans heure lues en heure locale du serveur : tolérance d'un jour, loin du « Premier » (1er janvier).
    expect(rows[0].start.getTime()).toBeGreaterThan(Date.UTC(2033, 0, 4));
    expect(rows[0].start.getTime()).toBeLessThan(Date.UTC(2033, 0, 6));
    expect((await sync(page)).errors).toBe(before);
  });

  test("événement modifié puis resynchronisé : mis à jour, pas dupliqué", async ({ page }) => {
    body = cal([ev("mod-1", "20330201", "20330203", "Avant")]);
    await sync(page);
    const first = await blocks();
    expect(first).toHaveLength(1);

    body = cal([ev("mod-1", "20330210", "20330214", "Après")]);
    await sync(page);
    const rows = await blocks();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(first[0].id);
    expect(rows[0].summary).toBe("Après");
    expect(rows[0].start.getTime()).toBeGreaterThan(Date.UTC(2033, 1, 9));
    expect(rows[0].start.getTime()).toBeLessThan(Date.UTC(2033, 1, 11));
    expect(rows[0].end.getTime()).toBeGreaterThan(Date.UTC(2033, 1, 13));
    expect(rows[0].end.getTime()).toBeLessThan(Date.UTC(2033, 1, 15));
  });

  test("événement retiré du flux : son bloc est supprimé, les autres restent", async ({ page }) => {
    body = cal([ev("keep-1", "20330301", "20330302"), ev("gone-1", "20330305", "20330307")]);
    await sync(page);
    expect((await blocks()).map((b) => b.uid).sort()).toEqual(["gone-1", "keep-1"]);

    body = cal([ev("keep-1", "20330301", "20330302")]);
    await sync(page);
    expect((await blocks()).map((b) => b.uid)).toEqual(["keep-1"]);
  });

  test("650 événements (> 500 par lot) : exactement 650 blocs, resynchro sans doublon", async ({ page }) => {
    body = cal(Array.from({ length: 650 }, (_, i) => ev(`bulk-${i}`, "20340101", "20340102")));
    expect(body.length).toBeLessThan(2 * 1024 * 1024);
    await sync(page);
    expect(await blocks()).toHaveLength(650);
    await sync(page);
    expect(await blocks()).toHaveLength(650);
  });
});
