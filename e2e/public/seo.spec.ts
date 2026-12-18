import { test, expect } from "@playwright/test";
import { fd } from "../helpers/dates";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { tenants, properties, rooms } from "../../db/schema";

/**
 * SEO des sites clients : titre, description, canonical, Open Graph, noindex du tunnel.
 * Spécification : Tests de non-régression > SEO
 */

const XSS = `<script>alert(1)</script>`;
const LONG_DESC = `${XSS} ${"Belle chambre lumineuse avec vue sur le bocage. ".repeat(10)}`;

test.describe("SEO — métadonnées des pages publiques", () => {
  test("accueil : titre au nom de l'hôte, canonical et og:url", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("Hôtel Test – Chambres à Bonnieux");
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(canonical).toMatch(/^https?:\/\/[^/]+\/?$/);
    expect(await page.locator('meta[name="description"]').getAttribute("content")).toBeTruthy();
    expect(await page.locator('meta[property="og:site_name"]').getAttribute("content")).toBe("Hôtel Test");
    expect(await page.locator('meta[name="robots"]').count()).toBe(0);
  });

  test("liste des chambres : titre et canonical /chambres", async ({ page }) => {
    await page.goto("/chambres");
    await expect(page).toHaveTitle("Nos chambres à Bonnieux — Hôtel Test");
    expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toMatch(/\/chambres$/);
  });

  test("chambre sans description : titre et description de repli", async ({ page }) => {
    await page.goto("/chambres/chambre-api-test");
    await expect(page).toHaveTitle("Chambre API Test · 2 personnes à Bonnieux — Hôtel Test");
    expect(await page.locator('meta[name="description"]').getAttribute("content")).toContain("jusqu'à 2 personnes");
    expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toMatch(/\/chambres\/chambre-api-test$/);
  });

  test("chambre inexistante ou d'un autre tenant → 404, pas 500", async ({ request }) => {
    expect((await request.get("/chambres/nexiste-pas")).status()).toBe(404);
    expect((await request.get("/chambres/chambre-rival-test")).status()).toBe(404);
  });

  test("page Puy du Fou réservée à Appart Alma → 404 sur les autres sites", async ({ request }) => {
    expect((await request.get("/puy-du-fou")).status()).toBe(404);
    expect(await (await request.get("/sitemap.xml")).text()).not.toContain("/puy-du-fou");
    expect(await (await request.get("/")).text()).not.toContain('href="/puy-du-fou"');
  });

  test("robots.txt laisse les photos lisibles malgré Disallow: /api/", async ({ request }) => {
    const body = await (await request.get("/robots.txt")).text();
    expect(body).toContain("Allow: /api/uploads/");
    expect(body).toContain("Disallow: /api/");
  });

  test("robots.txt interdit /essayer (chaque passage ouvre une session démo), vitrine comprise", async ({ request }) => {
    for (const url of ["/robots.txt", "http://directloc.localhost:3001/robots.txt"]) {
      const res = await request.get(url);
      expect(res.status()).toBe(200);
      expect(await res.text()).toContain("Disallow: /essayer");
    }
  });

  test("JSON-LD : LodgingBusiness sur l'accueil, HotelRoom rattachée sur la chambre", async ({ page }) => {
    await page.goto("/");
    const lodging = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
    expect(lodging["@type"]).toBe("LodgingBusiness");
    expect(lodging.name).toBe("Hôtel Test");

    await page.goto("/chambres/chambre-api-test");
    const room = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
    expect(room["@type"]).toBe("HotelRoom");
    expect(room.occupancy.maxValue).toBe(2);
    expect(room.containedInPlace["@id"]).toBe(lodging["@id"]);
  });

  test("site démo en noindex", async ({ page }) => {
    await page.goto("http://demo-tenant.localhost:3001/");
    expect(await page.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
  });

  test("tunnel de réservation en noindex", async ({ page }) => {
    await page.goto("/chambres");
    const href = await page.locator('a[href^="/reserver/"]').first().getAttribute("href");
    await page.goto(href!);
    expect(await page.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
  });
});

test.describe("SEO — description longue et injection", () => {
  let roomId: string;
  let pool: Pool;

  test.beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL! });
    const db = drizzle(pool);
    const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, "test-tenant"));
    const [property] = await db.select().from(properties).where(eq(properties.tenantId, tenant.id));
    [{ id: roomId }] = await db
      .insert(rooms)
      .values({
        tenantId: tenant.id,
        propertyId: property.id,
        name: `Seo ${XSS}`,
        slug: "chambre-seo-test",
        pricePerNight: "80.00",
        capacity: 1,
        description: LONG_DESC,
      })
      .returning({ id: rooms.id });
  });

  test.afterAll(async () => {
    await drizzle(pool).delete(rooms).where(eq(rooms.id, roomId));
    await pool.end();
  });

  test("description tronquée à 160 caractères, balises échappées, aucun dialog", async ({ page }) => {
    let dialog = false;
    page.on("dialog", () => { dialog = true; });
    await page.goto("/chambres/chambre-seo-test");
    await expect(page).toHaveTitle(`Seo ${XSS} · 1 personne à Bonnieux — Hôtel Test`);
    const desc = (await page.locator('meta[name="description"]').getAttribute("content"))!;
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(desc.endsWith("…")).toBe(true);
    expect(desc).toContain(XSS); // texte brut dans l'attribut, pas une balise
    expect(await page.locator("head script", { hasText: "alert(1)" }).count()).toBe(0);
    expect(dialog).toBe(false);
    // JSON-LD : le nom reste du JSON valide, sans balise </script> brute.
    const raw = (await page.locator('script[type="application/ld+json"]').textContent())!;
    expect(raw).not.toContain("</script>");
    expect(JSON.parse(raw).name).toBe(`Seo ${XSS}`);
  });
});

test("Appart Alma sur mobile — comparer, vérifier le prix et retrouver la fiche", async ({ page }) => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL! });
  const db = drizzle(pool);
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, "test-tenant"));
  const [property] = await db.select().from(properties).where(eq(properties.tenantId, tenant.id));
  const [unit] = await db.insert(rooms).values({
    tenantId: tenant.id, propertyId: property.id, name: "APPT N°42 - 1er étage",
    slug: "appt-famille-test", pricePerNight: "105.00", capacity: 4,
    description: "Un canapé/lit BZ (140x190). Une chambre fermée avec un lit double.",
  }).returning();
  try {
    await db.update(tenants).set({ domain: "appart-alma.fr", config: { template: "carnet" } }).where(eq(tenants.id, tenant.id));
    await page.setViewportSize({ width: 375, height: 812 });
    const checkWidth = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.goto("/");
    await page.locator('[data-cta="compare_beds"]').click();
    await expect(page).toHaveTitle(/en famille près du Puy du Fou/);
    const link = page.locator('.alma-guide a[href="/chambres/appt-famille-test"]');
    await expect(link).toHaveText("Appartement N°42 - 1er étage");
    await checkWidth();
    const from = fd("2026-10-12");
    const to = fd("2026-10-13");
    await page.fill("#search-checkin", from);
    await page.selectOption("#search-adults", "4");
    await page.getByRole("button", { name: "Voir les tarifs pour mes dates" }).click();
    const result = page.locator(".s-search-room").filter({ hasText: "N°42" });
    await expect(result).toContainText("chambre fermée");
    await expect(result).toHaveAttribute("href", new RegExp(`checkIn=${from}&checkOut=${to}&guests=4`));
    await checkWidth();
    await page.getByTestId("search-several-rooms").click();
    await expect(page.getByTestId("dossier-placed")).toContainText("sur 4");
    await page.getByTestId("dossier-add").getByRole("button").first().click();
    await expect(page.getByTestId("dossier-room")).toHaveCount(2);
    await page.goBack();
    await link.click();
    await expect(page).toHaveTitle(/Appartement N°42 · 4 personnes près du Puy du Fou/);
    await expect(page.locator('meta[name="description"]')).toHaveCount(1);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /chambre fermée/);
    await expect(page.locator(".alma-summary")).toContainText("15 min en voiture");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://appart-alma.fr/chambres/appt-famille-test");
    await checkWidth();

    // Accueil : la requête visée est dans le h1, pas seulement le nom.
    await page.goto("/");
    await expect(page.locator("h1")).toContainText("Studios et appartements à 15 min du Puy du Fou");
    // Page « Dormir près du Puy du Fou » : liée depuis l'accueil, dans le sitemap, logements à jour.
    await page.locator('[data-cta="puy_du_fou_guide"]').click();
    await expect(page).toHaveURL(/\/puy-du-fou$/);
    await expect(page).toHaveTitle(/Dormir près du Puy du Fou/);
    await expect(page.locator("h1")).toHaveText("Dormir près du Puy du Fou, à 15 minutes du parc");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://appart-alma.fr/puy-du-fou");
    const row = page.locator(".alma-table tr").filter({ hasText: "N°42" });
    await expect(row).toContainText("chambre fermée");
    await expect(row.getByRole("link")).toHaveAttribute("href", "/chambres/appt-famille-test");
    await expect(page.locator(".alma-pdf-list")).toContainText("ne sont pas acceptés");
    await checkWidth();
    // Lien permanent : pied de page (et menu mobile), pas seulement sous la recherche.
    await expect(page.getByTestId("footer-legal").getByRole("link", { name: "Dormir près du Puy du Fou" })).toHaveAttribute("href", "/puy-du-fou");
    await page.getByRole("button", { name: "Ouvrir le menu" }).click();
    await expect(page.locator("#s-menu-panel").getByRole("link", { name: "Puy du Fou" })).toHaveAttribute("href", "/puy-du-fou");
    const sitemap = await page.request.get("/sitemap.xml");
    expect(await sitemap.text()).toContain("https://appart-alma.fr/puy-du-fou");
  } finally {
    await db.update(tenants).set({ domain: tenant.domain, config: tenant.config }).where(eq(tenants.id, tenant.id));
    await db.delete(rooms).where(eq(rooms.id, unit.id));
    await pool.end();
  }
});
