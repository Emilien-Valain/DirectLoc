import { test, expect } from "@playwright/test";
import fs from "fs";
import http from "http";
import type { AddressInfo } from "net";
import path from "path";
import { Pool } from "pg";
import { fillGuestContact } from "../helpers/guest";
import { cleanRules } from "../helpers/clean-rules";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { fd } from "../helpers/dates";

/**
 * Spécification : Tests de non-régression > Public > Synchro iCal juste avant le paiement
 *
 * Airbnb vient de vendre des nuits, la synchro planifiée n'est pas encore passée : la
 * réservation directe relit le calendrier (5 s max, au plus une fois par minute et par
 * source) et refuse les dates. Une plateforme lente ou en panne ne bloque jamais la vente.
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string };

const IN = fd("2026-11-16");
const OUT = fd("2026-11-19");
const ymd = (iso: string) => iso.replace(/-/g, "");
const ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:jit-sync-test",
  `DTSTART;VALUE=DATE:${ymd(IN)}`,
  `DTEND;VALUE=DATE:${ymd(OUT)}`,
  "SUMMARY:Réservé Airbnb",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL! });
let mode: "ics" | "hang" = "ics";
const server = http.createServer((_req, res) => {
  if (mode === "hang") return; // ne répond jamais
  res.writeHead(200, { "Content-Type": "text/calendar" }).end(ICS);
});
let sourceId: string;
const emails: string[] = [];

test.beforeAll(async () => {
  await cleanRules(ctx.tenantId);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const { rows } = await pool.query(
    `INSERT INTO ical_sources (tenant_id, room_id, name, url) VALUES ($1, $2, 'Airbnb JIT (test)', $3) RETURNING id`,
    [ctx.tenantId, ctx.apiRoomId, `http://localhost:${port}/feed.ics`],
  );
  sourceId = rows[0].id;
});

test.afterAll(async () => {
  await pool.query("DELETE FROM ical_blocks WHERE source_id = $1", [sourceId]);
  await pool.query("DELETE FROM ical_sources WHERE id = $1", [sourceId]);
  if (emails.length) await pool.query("DELETE FROM bookings WHERE guest_email = ANY($1)", [emails]);
  await deleteOrphanDossiers(pool);
  await pool.end();
  server.closeAllConnections();
  server.close();
});

test.beforeEach(async ({ page }) => {
  mode = "ics";
  await pool.query("DELETE FROM ical_blocks WHERE source_id = $1", [sourceId]);
  await pool.query("UPDATE ical_sources SET last_sync_at = NULL, failure_count = 0, last_error = NULL WHERE id = $1", [sourceId]);
  // Le formulaire est limité à 5 envois / 10 min par IP.
  await page.setExtraHTTPHeaders({
    "x-forwarded-for": `10.12.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}`,
  });
});

const blockCount = async () =>
  (await pool.query("SELECT 1 FROM ical_blocks WHERE source_id = $1", [sourceId])).rowCount;
const bookingCount = async (email: string) =>
  (await pool.query("SELECT 1 FROM bookings WHERE guest_email = $1 AND status <> 'cancelled'", [email])).rowCount;

async function submit(page: import("@playwright/test").Page, email: string) {
  emails.push(email);
  await page.goto(`/reserver/${ctx.apiRoomId}`);
  await expect(async () => {
    await page.fill("#checkIn", IN);
    await page.fill("#checkOut", OUT);
    await expect(page.locator('[name="checkIn"]')).toHaveValue(IN, { timeout: 500 });
    await expect(page.locator('[name="checkOut"]')).toHaveValue(OUT, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  // Aucune synchro n'est encore passée : la page affiche la chambre libre.
  await expect(page.getByText("Disponible", { exact: true })).toBeVisible({ timeout: 8000 });
  await fillGuestContact(page, { lastName: "Jit", email, country: "FR" });
  await page.getByTestId("booking-submit").click();
}

test("dates vendues sur Airbnb, pas encore synchronisées : refusées au paiement", async ({ page }) => {
  const email = `jit-${Date.now()}@example.com`;
  await submit(page, email);
  await expect(page.getByTestId("booking-error")).toContainText("viennent d'être réservées");
  expect(await blockCount()).toBe(1);
  expect(await bookingCount(email)).toBe(0);
});

test("source synchronisée il y a moins d'une minute : pas relue (Airbnb ménagé)", async ({ page }) => {
  await pool.query("UPDATE ical_sources SET last_sync_at = now() WHERE id = $1", [sourceId]);
  const email = `jit-fresh-${Date.now()}@example.com`;
  await submit(page, email);
  // Le refus éventuel vient de Stripe (indisponible en test), jamais des dates.
  await expect(page.getByTestId("booking-error")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("booking-error")).not.toContainText("viennent d'être réservées");
  expect(await blockCount()).toBe(0);
});

test("plateforme qui ne répond pas : la vente continue après 5 s au plus, l'échec est noté", async ({ page }) => {
  mode = "hang";
  const email = `jit-hang-${Date.now()}@example.com`;
  const t0 = Date.now();
  await submit(page, email);
  await expect(page.getByTestId("booking-error")).toBeVisible({ timeout: 20_000 });
  expect(Date.now() - t0).toBeLessThan(25_000);
  await expect(page.getByTestId("booking-error")).not.toContainText("viennent d'être réservées");
  const { rows } = await pool.query("SELECT failure_count, last_error FROM ical_sources WHERE id = $1", [sourceId]);
  expect(rows[0]).toEqual({ failure_count: 1, last_error: "timeout" });
});
