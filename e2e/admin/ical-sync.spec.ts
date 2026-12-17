import { test, expect } from "@playwright/test";
import fs from "fs";
import http from "http";
import type { AddressInfo } from "net";
import path from "path";
import { and, eq } from "drizzle-orm";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { icalBlocks, icalSources } from "../../db/schema";
import { startSmtpSink } from "../helpers/smtp-sink";
import { mailBody, mailSubject } from "../helpers/mail-body";
import { insertDossier, deleteOrphanDossiers } from "../helpers/dossier";
import { insertManualBlock, deleteManualBlock } from "../helpers/manual-blocks";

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
// Flux supplémentaires servis par chemin (source de conflit, etc.).
const feeds = new Map<string, string>();
const server = http.createServer((req, res) => {
  const feed = feeds.get(req.url ?? "");
  if (feed !== undefined) return res.writeHead(200, { "Content-Type": "text/calendar" }).end(feed);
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

// ─── Anti double réservation (santé des sources, flux vide, conflits) ───────

const cal = (events: string[]) => "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + events.join("") + "END:VCALENDAR\r\n";
const vev = (uid: string, start: string, end: string, summary = "Résa") =>
  `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;VALUE=DATE:${start}\r\nDTEND;VALUE=DATE:${end}\r\nSUMMARY:${summary}\r\nEND:VEVENT\r\n`;
const syncNow = async (page: import("@playwright/test").Page) => {
  const res = await page.request.post("/api/admin/ical-sync");
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as { synced: number; errors: number };
};
const sourceRow = async () => (await db.select().from(icalSources).where(eq(icalSources.id, sourceId)))[0];
const resetSource = async () => {
  custom = null;
  body = ICS;
  await db.update(icalSources).set({ failureCount: 0, lastError: null, alertedAt: null }).where(eq(icalSources.id, sourceId));
};

test.describe("iCal : flux soudain vide", () => {
  test.describe.configure({ mode: "serial" });
  const blocks = () => db.select().from(icalBlocks).where(eq(icalBlocks.sourceId, sourceId));
  test.beforeEach(async ({ page }) => {
    await resetSource();
    await syncNow(page);
    expect((await blocks()).map((b) => b.uid)).toEqual(["html-guard-test"]);
  });
  test.afterEach(resetSource);

  test("un flux vide garde les blocs à venir ; un deuxième flux vide d'affilée les efface", async ({ page }) => {
    body = cal([]);
    const first = await syncNow(page);
    expect(first.errors).toBeGreaterThanOrEqual(1);
    expect(await blocks()).toHaveLength(1);
    expect((await sourceRow()).lastError).toBe("empty_suspect");

    await syncNow(page);
    expect(await blocks()).toHaveLength(0);
    const after = await sourceRow();
    expect(after.lastError).toBeNull();
    expect(after.failureCount).toBe(0);
  });

  test("flux vide puis flux normal : le soupçon est levé, rien n'est effacé", async ({ page }) => {
    body = cal([]);
    await syncNow(page);
    body = ICS;
    await syncNow(page);
    expect(await blocks()).toHaveLength(1);
    expect((await sourceRow()).lastError).toBeNull();
    // Nouveau flux vide : de nouveau suspect (le compteur ne garde pas l'ancien soupçon).
    body = cal([]);
    await syncNow(page);
    expect(await blocks()).toHaveLength(1);
  });

  test("flux vide alors que les seuls blocs sont passés : effacés tout de suite, sans erreur", async ({ page }) => {
    await db.update(icalBlocks).set({ start: new Date("2020-01-01"), end: new Date("2020-01-03") }).where(eq(icalBlocks.sourceId, sourceId));
    body = cal([]);
    await syncNow(page);
    expect(await blocks()).toHaveLength(0);
    expect((await sourceRow()).lastError).toBeNull();
  });
});

test.describe("iCal : source en panne", () => {
  test.describe.configure({ mode: "serial" });
  let sink: Awaited<ReturnType<typeof startSmtpSink>>;
  test.beforeAll(async () => {
    sink = await startSmtpSink();
  });
  test.afterAll(async () => {
    await resetSource();
    await sink.stop();
  });

  test("échecs courts : aucun email ; en panne depuis plus de 2 h : un seul email groupé ; un succès remet tout à zéro", async ({ page }) => {
    await resetSource();
    await syncNow(page); // succès : last_sync_at = maintenant
    body = HTML;
    const broken = () => sink.mails.filter((m) => /Synchro iCal en panne/.test(mailSubject(m)) && /Source HTML \(test\)/.test(mailBody(m)));
    // Autres sources du tenant de test qui auraient gardé une alerte : elles ne doivent pas retarder celle-ci (délai d'1 h).
    await db.update(icalSources).set({ alertedAt: null }).where(eq(icalSources.tenantId, ctx.tenantId));

    // Coupure courte (ex. Airbnb 503 pendant 17 min) : 3 échecs et plus, pas d'email.
    await syncNow(page);
    await syncNow(page);
    await syncNow(page);
    expect(await sourceRow()).toMatchObject({ failureCount: 3, lastError: "not_ical", alertedAt: null });

    // Dernier succès il y a 2h01 : le passage suivant envoie l'email.
    await db.update(icalSources).set({ lastSyncAt: new Date(Date.now() - 121 * 60_000) }).where(eq(icalSources.id, sourceId));
    await syncNow(page);
    await expect.poll(() => broken().length).toBe(1);
    expect((await sourceRow()).alertedAt).not.toBeNull();
    const mail = mailBody(broken()[0]);
    expect(mail).toContain("Chambre API Test");
    expect(mail).toContain("en panne depuis le");
    expect(mail).toContain("ne renvoie pas un calendrier");
    expect(mail).not.toContain("/feed.ics"); // jamais l'URL du flux

    await syncNow(page); // panne qui continue : pas de nouvel email
    expect((await sourceRow()).failureCount).toBe(5);

    await page.goto("/admin/parametres?tab=calendriers");
    const card = page.getByTestId(`ical-source-${sourceId}`);
    await expect(card.locator("[data-ical-error]")).toContainText("5 fois de suite");
    await expect(card.locator("[data-ical-error]")).toContainText("ne renvoie pas un calendrier");
    expect(broken()).toHaveLength(1);

    body = ICS;
    await syncNow(page);
    expect(await sourceRow()).toMatchObject({ failureCount: 0, lastError: null, alertedAt: null });
    await page.reload();
    await expect(page.getByTestId(`ical-source-${sourceId}`)).toBeVisible();
    await expect(page.getByTestId(`ical-source-${sourceId}`).locator("[data-ical-error]")).toHaveCount(0);
  });

  test("réactiver une source alertée remet l'alerte à zéro", async ({ page }) => {
    await resetSource();
    await db
      .update(icalSources)
      .set({ active: false, failureCount: 7, lastError: "http_error", alertedAt: new Date() })
      .where(eq(icalSources.id, sourceId));
    await page.goto("/admin/parametres?tab=calendriers");
    await page.getByTestId(`ical-source-${sourceId}`).getByRole("button", { name: "Activer" }).click();
    await expect.poll(async () => (await sourceRow()).active).toBe(true);
    expect(await sourceRow()).toMatchObject({ failureCount: 0, lastError: null, alertedAt: null });
  });

  test("un flux qui ne répond pas est classé « délai dépassé »", async ({ page }) => {
    test.setTimeout(60_000);
    await resetSource();
    custom = () => {}; // ne répond jamais : coupé par le délai de 15 s
    await syncNow(page);
    expect(await sourceRow()).toMatchObject({ failureCount: 1, lastError: "timeout" });
  });
});

test.describe("iCal : double réservation détectée", () => {
  test.describe.configure({ mode: "serial" });
  const XSS_NAME = `<script>alert(1)</script>Airbnb conflit`;
  const XSS_SUMMARY = `<img src=x onerror=alert(2)>Résa OTA`;
  let sink: Awaited<ReturnType<typeof startSmtpSink>>;
  let conflictSourceId: string;
  let pool2: Pool;
  const bookingIds: string[] = [];

  async function insertBooking(checkIn: string, checkOut: string, guest: string) {
    const dossierId = await insertDossier(pool2, ctx.tenantId);
    const { rows } = await pool2.query(
      `INSERT INTO bookings (tenant_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source, dossier_id)
       VALUES ($1, $2, $3, $4, '300.00', 'confirmed', $5, 'conflit@example.com', 1, 'direct', $6) RETURNING id`,
      [ctx.tenantId, ctx.apiRoomId, checkIn, checkOut, guest, dossierId],
    );
    bookingIds.push(rows[0].id);
    return rows[0].id as string;
  }

  test.beforeAll(async () => {
    sink = await startSmtpSink();
    pool2 = new Pool({ connectionString: process.env.TEST_DATABASE_URL! });
    const { port } = server.address() as AddressInfo;
    feeds.set("/conflict.ics", cal([vev("conflict-1", "20350310", "20350314", XSS_SUMMARY)]));
    const [s] = await db
      .insert(icalSources)
      .values({ tenantId: ctx.tenantId, roomId: ctx.apiRoomId, name: XSS_NAME, url: `http://localhost:${port}/conflict.ics` })
      .returning({ id: icalSources.id });
    conflictSourceId = s.id;
  });
  test.afterAll(async () => {
    await db.delete(icalBlocks).where(eq(icalBlocks.sourceId, conflictSourceId));
    await db.delete(icalSources).where(eq(icalSources.id, conflictSourceId));
    if (bookingIds.length) await pool2.query("DELETE FROM bookings WHERE id = ANY($1)", [bookingIds]);
    await deleteOrphanDossiers(pool2);
    await pool2.end();
    feeds.clear();
    await sink.stop();
  });

  test("bloc OTA sur une réservation directe : un email, bandeau échappé, disparaît à l'annulation", async ({ page }) => {
    const dialogs: string[] = [];
    page.on("dialog", (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    const bookingId = await insertBooking("2035-03-12", "2035-03-16", "Client Conflit");

    await syncNow(page);
    const conflictMails = () => sink.mails.filter((m) => /Double réservation/.test(mailSubject(m)));
    await expect.poll(() => conflictMails().length).toBeGreaterThanOrEqual(1);
    const sent = conflictMails().length;
    const raw = mailBody(conflictMails()[0]);
    const html = raw.slice(raw.indexOf("<!DOCTYPE")); // le sujet (texte brut) cite le nom tel quel
    expect(html).toContain("Client Conflit");
    expect(html).toContain(`/admin/reservations/${bookingId}`);
    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<img src=x");
    const [block] = await db.select().from(icalBlocks).where(and(eq(icalBlocks.sourceId, conflictSourceId), eq(icalBlocks.uid, "conflict-1")));
    expect(block.alertedBookingId).toBe(bookingId);

    // Séjour adjacent (départ à l'instant exact du début du bloc, quel que soit le fuseau du serveur) :
    // pas un conflit (intervalle semi-ouvert). Resynchro : pas de nouvel email pour le même couple.
    await insertBooking(new Date(block.start.getTime() - 5 * 86_400_000).toISOString(), block.start.toISOString(), "Voisin Adjacent");
    await syncNow(page);
    await page.waitForTimeout(500);
    expect(conflictMails()).toHaveLength(sent);

    await page.goto("/admin");
    const banner = page.locator("[data-ical-conflicts]");
    await expect(banner).toBeVisible();
    await expect(banner.locator(`[data-ical-conflict="${bookingId}"]`)).toContainText("Client Conflit");
    await expect(banner).toContainText(XSS_NAME);
    await expect(banner).toContainText(XSS_SUMMARY);
    await expect(banner).not.toContainText("Voisin Adjacent");
    await expect(banner.getByRole("link", { name: "Voir la réservation" }).first()).toHaveAttribute(
      "href",
      `/admin/reservations/${bookingId}`,
    );
    expect(dialogs).toEqual([]);

    // Réservation annulée : plus de conflit.
    await pool2.query("UPDATE bookings SET status = 'cancelled' WHERE id = $1", [bookingId]);
    await page.reload();
    await expect(page.locator("[data-ical-conflicts]")).toHaveCount(0);
  });

  // Écho 2026-12-13 (Appart Alma) : Airbnb importe notre export et renvoie la réservation directe
  // en « Airbnb (Not available) ». Ignoré seulement si nos propres fermetures couvrent tout le bloc :
  // l'hôtelier bloque aussi des dates sur Airbnb pour de vrais voyageurs (même libellé).
  test("écho Airbnb couvert par nos fermetures : ni email ni bandeau ; blocage Airbnb qui déborde et « Reserved » alertent", async ({ page }) => {
    const { port } = server.address() as AddressInfo;
    const NA = "Airbnb (Not available)";
    feeds.set(
      "/airbnb-echo.ics",
      cal([
        vev("echo-booking", "20360710", "20360712", NA), // = réservation directe
        vev("echo-merged", "20360719", "20360723", NA), // = réservation + blocage manuel autour
        vev("overflow", "20360909", "20360913", NA), // déborde : blocage de l'hôtelier sur Airbnb
        vev("reserved", "20360810", "20360812", "Reserved"), // vraie résa Airbnb
      ]),
    );
    const [s] = await db
      .insert(icalSources)
      .values({ tenantId: ctx.tenantId, roomId: ctx.apiRoomId, name: "Airbnb écho (test)", url: `http://localhost:${port}/airbnb-echo.ics` })
      .returning({ id: icalSources.id });
    const manualId = await insertManualBlock({
      tenantId: ctx.tenantId,
      roomId: ctx.apiRoomId,
      startDate: new Date("2036-07-19T00:00:00Z"),
      endDate: new Date("2036-07-23T00:00:00Z"),
    });
    try {
      const echo = await insertBooking("2036-07-10", "2036-07-12", "Client Echo");
      const merged = await insertBooking("2036-07-20", "2036-07-22", "Client Fusion");
      const overflow = await insertBooking("2036-09-10", "2036-09-12", "Client Deborde");
      const reserved = await insertBooking("2036-08-10", "2036-08-12", "Client Reserved");
      await syncNow(page);

      const blocks = await db.select().from(icalBlocks).where(eq(icalBlocks.sourceId, s.id));
      const alerted = (uid: string) => blocks.find((b) => b.uid === uid)!.alertedBookingId;
      expect(blocks).toHaveLength(4); // l'écho ferme toujours les dates
      expect(alerted("echo-booking")).toBeNull();
      expect(alerted("echo-merged")).toBeNull();
      expect(alerted("overflow")).toBe(overflow);
      expect(alerted("reserved")).toBe(reserved);
      const mails = () => sink.mails.filter((m) => /Double réservation/.test(mailSubject(m))).map(mailBody);
      await expect.poll(() => ["Client Deborde", "Client Reserved"].every((g) => mails().some((b) => b.includes(g)))).toBe(true);
      expect(mails().some((b) => b.includes("Client Echo") || b.includes("Client Fusion"))).toBe(false);

      await page.goto("/admin");
      const banner = page.locator("[data-ical-conflicts]");
      await expect(banner.locator(`[data-ical-conflict="${overflow}"]`)).toBeVisible();
      await expect(banner.locator(`[data-ical-conflict="${reserved}"]`)).toBeVisible();
      await expect(banner.locator(`[data-ical-conflict="${echo}"]`)).toHaveCount(0);
      await expect(banner.locator(`[data-ical-conflict="${merged}"]`)).toHaveCount(0);

      // Le blocage manuel retiré, l'écho fusionné n'est plus couvert : il redevient un conflit.
      await deleteManualBlock(manualId);
      await page.reload();
      await expect(banner.locator(`[data-ical-conflict="${merged}"]`)).toBeVisible();
    } finally {
      await deleteManualBlock(manualId);
      await db.delete(icalBlocks).where(eq(icalBlocks.sourceId, s.id));
      await db.delete(icalSources).where(eq(icalSources.id, s.id));
    }
  });
});

// Boucle d'écho 2026-12-13 : renvoyer à Airbnb ses propres blocs les ferait se tenir l'un l'autre
// pour toujours (Airbnb republie ce qu'il importe). L'export lu par Airbnb les omet.
test.describe("iCal : export sans les blocs Airbnb quand Airbnb le lit", () => {
  test.describe.configure({ mode: "serial" });
  const sourceIds: string[] = [];

  test.beforeAll(async () => {
    // Sources inactives : jamais synchronisées, leurs blocs sont posés à la main.
    // Dates dans l'horizon exporté (24 mois).
    const add = async (name: string, url: string, start: string, end: string) => {
      const [src] = await db
        .insert(icalSources)
        .values({ tenantId: ctx.tenantId, roomId: ctx.apiRoomId, name, url, active: false })
        .returning({ id: icalSources.id });
      sourceIds.push(src.id);
      await db.insert(icalBlocks).values({
        tenantId: ctx.tenantId, roomId: ctx.apiRoomId, sourceId: src.id, uid: `${name}-1`, summary: "Airbnb (Not available)",
        start: new Date(start + "T00:00:00Z"), end: new Date(end + "T00:00:00Z"),
      });
    };
    await add("airbnb-export-test", "https://www.airbnb.fr/calendar/ical/123.ics?s=test", "2028-03-10", "2028-03-12");
    await add("booking-export-test", "https://ical.booking.com/v1/export?t=test", "2028-04-10", "2028-04-12");
  });
  test.afterAll(async () => {
    for (const id of sourceIds) {
      await db.delete(icalBlocks).where(eq(icalBlocks.sourceId, id));
      await db.delete(icalSources).where(eq(icalSources.id, id));
    }
  });

  const exportAs = async (page: import("@playwright/test").Page, ua?: string) => {
    const res = await page.request.get(`/api/ical/${ctx.apiRoomId}.ics`, { headers: ua ? { "user-agent": ua } : {} });
    expect(res.status()).toBe(200);
    return res.text();
  };

  test("lu par Airbnb : sans ses propres blocs ; lu par Booking ou un autre : tout", async ({ page }) => {
    const airbnb = await exportAs(page, "Airbnb calendar importer v1.0");
    expect(airbnb).not.toContain("DTSTART;VALUE=DATE:20280310");
    expect(airbnb).toContain("DTSTART;VALUE=DATE:20280410");

    for (const ua of ["Booking.com (icalendar, Bookings::HTTP, +https://www.booking.com)", "Mozilla/5.0"]) {
      const ics = await exportAs(page, ua);
      expect(ics).toContain("DTSTART;VALUE=DATE:20280310");
      expect(ics).toContain("DTSTART;VALUE=DATE:20280410");
    }
  });
});

// Bug 2026-12-03 : les séjours importés (Booking…) bloquaient le site mais restaient invisibles dans l'admin.
test.describe("iCal : séjours importés visibles dans le calendrier admin", () => {
  test.describe.configure({ mode: "serial" });
  const NAME = `<script>alert(1)</script>Booking.com calendrier`;
  let calSourceId: string;

  test.beforeAll(async () => {
    const { port } = server.address() as AddressInfo;
    // Séjour à cheval sur deux mois (28 avr. → 3 mai 2036) + résumé hostile.
    feeds.set(
      "/calendar-view.ics",
      cal([
        vev("cal-view-1", "20360428", "20360503", "<img src=x onerror=alert(2)>CLOSED - Not available"),
        vev("cal-view-2", "20360515", "20360516"),
      ]),
    );
    const [s] = await db
      .insert(icalSources)
      .values({ tenantId: ctx.tenantId, roomId: ctx.apiRoomId, name: NAME, url: `http://localhost:${port}/calendar-view.ics` })
      .returning({ id: icalSources.id });
    calSourceId = s.id;
  });
  test.afterAll(async () => {
    await db.delete(icalBlocks).where(eq(icalBlocks.sourceId, calSourceId));
    await db.delete(icalSources).where(eq(icalSources.id, calSourceId));
    feeds.delete("/calendar-view.ics");
  });

  test("un séjour à cheval sur deux mois apparaît dans chacun, nommé par sa source, échappé", async ({ page }) => {
    const dialogs: string[] = [];
    page.on("dialog", (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    await syncNow(page);
    const stays = page.locator("[data-testid=ical-stay]:visible").filter({ hasText: "Booking.com calendrier" });

    await page.goto("/admin/calendrier?year=2036&month=3"); // avril
    await expect(stays).toHaveCount(1);
    await expect(stays.first()).toContainText("<script>alert(1)</script>");
    await expect(stays.first()).toHaveAttribute("title", /CLOSED - Not available/);

    await page.goto("/admin/calendrier?year=2036&month=4"); // mai : suite du séjour + séjour d'une nuit
    await expect(stays).toHaveCount(2);

    await page.goto("/admin/calendrier?year=2036&month=5"); // juin : rien
    await expect(stays).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });

  test("événement retiré du flux : il disparaît du calendrier", async ({ page }) => {
    feeds.set("/calendar-view.ics", cal([vev("cal-view-2", "20360515", "20360516")]));
    await syncNow(page);
    await page.goto("/admin/calendrier?year=2036&month=3");
    await expect(page.locator("[data-testid=ical-stay]:visible").filter({ hasText: "Booking.com calendrier" })).toHaveCount(0);
  });
});
