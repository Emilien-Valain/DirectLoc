import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";

test("Audit privé, publication contrôlée et révocation", async ({ request }) => {
  const path = "/audit/" + randomBytes(24).toString("hex");
  const url = "http://directloc.localhost:3001" + path;
  const headers = { Authorization: "Bearer " + process.env.AUDIT_PUBLISH_KEY };
  const data = { name: "Les Gîtes <script>", town: "Les Epesses", source: "https://example.org/",
    date: "2026-12-17", observation: "Un calendrier public.", actions: ["Afficher les dates."], example: "Voir les dates" };
  expect((await request.put(url, { data })).status()).toBe(404);
  expect((await request.put(url, { data: { ...data, notes: "privé" }, headers })).status()).toBe(400);
  expect((await request.put(url, { data, headers })).status()).toBe(201);
  try {
    expect((await request.get(path)).status()).toBe(404);
    const res = await request.get(url);
    expect(res.status()).toBe(200);
    expect(res.headers()["x-robots-tag"]).toContain("noindex");
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(await res.text()).toContain("Les Gîtes &lt;script&gt;");
    expect((await request.delete(url)).status()).toBe(404);
  } finally {
    expect((await request.delete(url, { headers })).status()).toBe(204);
  }
  expect((await request.get(url)).status()).toBe(404);
});

test("Diagnostic enrichi, données publiques strictes, maquette et seuil net", async ({ request, page }) => {
  const url = "http://directloc.localhost:3001/audit/" + randomBytes(24).toString("hex");
  const headers = { Authorization: "Bearer " + process.env.AUDIT_PUBLISH_KEY };
  const report = { shots: [], choices: ["Gîte A", "Gîte B"], seo: ["<script>intrus</script>"],
    scenario: "Parcours test", caseText: "Un exemple", assumption: "Valeurs fictives", price: 300, units: 2 };
  const data = { name: "Les Gîtes", town: "Test", source: "https://example.org/", date: "2026-12-17",
    observation: "Des dates à consulter.", actions: ["Choisir les dates."], example: "Exemple", report };
  for (const invalid of [{ notes: "privé" }, { shots: [{ jpeg: "not-an-image", caption: "Test" }] }]) {
    expect((await request.put(url, { headers, data: { ...data, report: { ...report, ...invalid } } })).status()).toBe(400);
  }
  expect((await request.put(url, { data, headers })).status()).toBe(201);
  try {
    const res = await page.goto(url);
    expect(res?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute("content", /script-src 'nonce-/);
    await expect(page.locator("script")).toHaveCount(1);
    await expect(page.locator("#result")).toContainText("22 séjour");
    await page.locator("#fee").fill("0");
    await expect(page.locator("#result")).toContainText("Aucun seuil");
    await page.locator("#fee").fill("20");
    await page.locator("#discount").fill("4");
    await expect(page.locator("#result")).toContainText("17 séjour");
    await page.locator("#stay").selectOption("Gîte B");
    await page.locator("#ask").click();
    await expect(page.locator("#trial")).toContainText("Gîte B");
    await page.locator("#show").click();
    await expect(page.locator("#trial")).toContainText("300 €");
    await expect(page.locator("a.cta")).toHaveText("En discuter avec Émilien");
    await page.setViewportSize({ width: 360, height: 780 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  } finally {
    expect((await request.delete(url, { headers })).status()).toBe(204);
  }
});

test("Diagnostic signé par son auteur", async ({ request, page }) => {
  const url = "http://directloc.localhost:3001/audit/" + randomBytes(24).toString("hex");
  const headers = { Authorization: "Bearer " + process.env.AUDIT_PUBLISH_KEY };
  const report = { shots: [], choices: ["Gîte"], seo: ["Titre"], scenario: "S", caseText: "C", assumption: "A", price: 300, units: 1 };
  const data = { name: "Les Gîtes", town: "Test", source: "https://example.org/", date: "2026-12-21",
    observation: "Des dates à consulter.", actions: ["Choisir les dates."], example: "", report,
    author: { name: "Léonie Valain", email: "leonie@example.org", phone: "06 00 00 00 00" } };
  expect((await request.put(url, { headers, data: { ...data, author: { ...data.author, email: "pas-un-email" } } })).status()).toBe(400);
  expect((await request.put(url, { headers, data: { ...data, author: { ...data.author, role: "x" } } })).status()).toBe(400);
  expect((await request.put(url, { data, headers })).status()).toBe(201);
  try {
    await page.goto(url);
    await expect(page.locator("a.cta")).toHaveText("En discuter avec Léonie");
    await expect(page.locator("a.cta")).toHaveAttribute("href", "mailto:leonie@example.org");
    await expect(page.locator("footer")).toContainText("Léonie Valain · DirectLoc · 06 00 00 00 00");
  } finally {
    expect((await request.delete(url, { headers })).status()).toBe(204);
  }
});
