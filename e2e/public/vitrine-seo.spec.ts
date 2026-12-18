import { test, expect, type Page } from "@playwright/test";
import { startSmtpSink } from "../helpers/smtp-sink";
import { mailBody } from "../helpers/mail-body";

/**
 * Référencement de la vitrine directloc.app : canonical, Open Graph, JSON-LD, pages éditoriales.
 * Spécification : Tests de non-régression > Site vitrine > Référencement
 */

const VITRINE = "http://directloc.localhost:3001";
const PAGES = ["/", "/reservation-directe-gite", "/synchroniser-calendriers-airbnb-booking", "/commission-airbnb", "/commission-booking", "/a-propos", "/mentions-legales"] as const;

test.use({ extraHTTPHeaders: { "x-forwarded-for": "10.10.0.44" } });

type Node = { "@type": string; [k: string]: unknown };
const graph = async (page: Page): Promise<Node[]> => {
  const raw = await page.locator('script[type="application/ld+json"]').first().textContent();
  return (JSON.parse(raw!) as { "@graph": Node[] })["@graph"];
};

test.describe("Vitrine — référencement", () => {
  for (const path of PAGES) {
    test(`${path} : 200, canonical absolue, Open Graph avec image, un seul h1`, async ({ page }) => {
      const res = await page.goto(`${VITRINE}${path}`);
      expect(res?.status()).toBe(200);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", path === "/" ? VITRINE : `${VITRINE}${path}`);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", `${VITRINE}/og`);
      await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute("content", "DirectLoc");
      await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "fr_FR");
      // Bing Webmaster : « meta description too short or too long » hors 25 à 160 caractères.
      const description = await page.locator('meta[name="description"]').getAttribute("content");
      expect(description?.length ?? 0).toBeGreaterThanOrEqual(25);
      expect(description?.length ?? 0).toBeLessThanOrEqual(160);
      await expect(page.locator("h1")).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
    });
  }

  test("/og : image PNG 1200 × 630", async ({ request }) => {
    const res = await request.get(`${VITRINE}/og`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/png");
    const png = await res.body();
    expect(png.readUInt32BE(16)).toBe(1200); // largeur, en-tête IHDR
    expect(png.readUInt32BE(20)).toBe(630);
  });

  test("JSON-LD de l'accueil : prix des offres = tableau des tarifs, fondateur relié", async ({ page }) => {
    await page.goto(VITRINE);
    const nodes = await graph(page);
    expect(nodes.map((n) => n["@type"])).toEqual(["Organization", "Person", "SoftwareApplication"]);
    const app = nodes.find((n) => n["@type"] === "SoftwareApplication")! as unknown as { offers: { name: string; price: number; priceCurrency: string }[] };
    const table = page.locator("#tarifs table").first();
    for (const offer of app.offers) {
      expect(offer.priceCurrency).toBe("EUR");
      await expect(table.locator("tr", { has: page.locator(`th:text-is("${offer.name}")`) })).toContainText(`${offer.price} €`);
    }
    const person = nodes.find((n) => n["@type"] === "Person")!;
    expect(person.sameAs).toContain("https://github.com/Emilien-Valain");
    expect(nodes.find((n) => n["@type"] === "Organization")!.founder).toEqual({ "@id": person["@id"] });
  });

  test("/commission-airbnb : réponse dès le premier paragraphe, sources officielles, Article signé", async ({ page }) => {
    await page.goto(`${VITRINE}/commission-airbnb`);
    await expect(page.locator(".alm-article-lede")).toContainText("15,5 %");
    await expect(page.locator('a[href="https://www.airbnb.fr/help/article/1857"]').first()).toBeVisible();
    await expect(page.getByText("Par Emilien Valain")).toBeVisible();
    const article = (await graph(page)).find((n) => n["@type"] === "Article")!;
    expect(article.author).toEqual({ "@id": `${VITRINE}/a-propos#emilien` });
    expect(article.url).toBe(`${VITRINE}/commission-airbnb`);
  });

  test("/commission-airbnb : le simulateur part de 15,5 % et réagit à la saisie", async ({ page }) => {
    await page.goto(`${VITRINE}/commission-airbnb`);
    const rate = page.getByLabel("Commission de votre plateforme (%)");
    await expect(rate).toHaveValue("15.5");
    await expect(page.locator(".alm-verdict")).toContainText("103,23");
    await rate.fill("0");
    await expect(page.locator(".alm-verdict")).toContainText("ne se rembourse pas");
    await rate.fill("150");
    await expect(page.locator(".alm-verdict")).toContainText("entre 0 et 100");
  });

  test("/commission-booking : réponse chiffrée d'entrée, sources Booking et Stripe, Article signé", async ({ page }) => {
    await page.goto(`${VITRINE}/commission-booking`);
    const lede = page.locator(".alm-article-lede");
    for (const s of ["15 à 18 %", "119,88 €", "546,12 €", "655,76 €"]) await expect(lede).toContainText(s);
    for (const url of [
      "https://partner.booking.com/fr/aide/commission-factures-et-taxes/factures/comprendre-votre-commission",
      "https://stripe.com/fr/pricing",
    ]) await expect(page.locator(`a[href="${url}"]`).first()).toBeVisible();
    // L'exemple : 666 € à 18 %, avec Genius (-10 % payé par l'hôte), en direct après 1,5 % + 0,25 € de carte.
    const example = page.locator("table", { has: page.locator("caption", { hasText: "séjour de 666 €" }) });
    for (const s of ["546,12 €", "599,40 €", "107,89 €", "491,51 €", "10,24 €", "655,76 €"]) await expect(example).toContainText(s);
    await expect(page.locator("main")).not.toContainText(/\[\?\]|NEED|TODO|lorem/i);
    const article = (await graph(page)).find((n) => n["@type"] === "Article")!;
    expect(article.author).toEqual({ "@id": `${VITRINE}/a-propos#emilien` });
    expect(article.url).toBe(`${VITRINE}/commission-booking`);
    expect(article.citation).toContain("https://stripe.com/fr/pricing");
  });

  test("/commission-booking : le simulateur part de 18 % et refuse un taux hors bornes", async ({ page }) => {
    await page.goto(`${VITRINE}/commission-booking`);
    const rate = page.getByLabel("Commission de votre plateforme (%)");
    await expect(rate).toHaveValue("18");
    await expect(page.locator(".alm-verdict")).toContainText("119,88");
    await expect(page.locator(".alm-verdict")).toContainText("106,56");
    await rate.fill("-1");
    await expect(page.locator(".alm-verdict")).toContainText("entre 0 et 100");
    await rate.fill("2");
    await expect(page.locator(".alm-verdict")).toContainText("ne se rembourse pas");
  });

  test("Airbnb ↔ Booking : chaque page de commission renvoie vers l'autre, l'accueil vers les deux", async ({ page }) => {
    await page.goto(VITRINE);
    await page.getByRole("link", { name: "Retrouver ma commission Booking" }).click();
    await expect(page).toHaveURL(`${VITRINE}/commission-booking`);
    await page.locator("main").getByRole("link", { name: "la commission Airbnb en 2026" }).click();
    await expect(page).toHaveURL(`${VITRINE}/commission-airbnb`);
    await page.locator("main").getByRole("link", { name: "la commission Booking en 2026" }).click();
    await expect(page).toHaveURL(`${VITRINE}/commission-booking`);
  });

  test("le simulateur reproduit le diagnostic de deux gîtes, y compris les remises", async ({ page }) => {
    await page.goto(`${VITRINE}/commission-airbnb`);
    await page.setViewportSize({ width: 360, height: 800 });
    const estimate = page.locator(".alm-bareme");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await estimate.getByLabel(/Prix moyen/).fill("250");
    await estimate.getByLabel(/Commission de/).fill("15");
    await estimate.getByLabel("Nombre de logements").fill("2");
    await estimate.getByLabel(/Séjours passant/).fill("26");
    await expect(estimate.locator(".alm-verdict-head")).toContainText("26 séjours");
    await expect(estimate.locator(".alm-verdict-after")).toContainText("17 €");
    await estimate.getByLabel(/Remise et/).fill("32.50");
    await expect(estimate).toContainText("ne se rembourse pas");
    await expect(estimate.locator(".alm-verdict-after")).toContainText("-828 €");
    await estimate.getByLabel(/Séjours passant/).fill("1.5");
    await expect(estimate).toContainText("un nombre entier");
  });

  test("le guide iCal est accessible depuis le calendrier et daté dans le sitemap", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(VITRINE);
    await page.locator("#calendriers").getByRole("link", { name: /synchronisation/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Airbnb et Booking");
    const article = (await graph(page)).find((n) => n["@type"] === "Article")!;
    expect(article.url).toEqual(page.url());
    const sitemap = await (await page.request.get(`${VITRINE}/sitemap.xml`)).text();
    expect(sitemap.replace(/\s/g, "")).toContain(`<loc>${article.url}</loc><lastmod>${article.dateModified}</lastmod>`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });

  test("/a-propos : liens d'identité, aucun texte provisoire", async ({ page }) => {
    await page.goto(`${VITRINE}/a-propos`);
    for (const url of ["https://github.com/Emilien-Valain", "https://www.linkedin.com/in/emilienvalain", "https://emilienvalain.fr"]) {
      await expect(page.locator(`a[href="${url}"][rel="me"]`)).toBeVisible();
    }
    await expect(page.locator("main")).not.toContainText(/\[\?\]|NEED|TODO|lorem/i);
  });

  test("liens croisés : l'accueil mène aux pages éditoriales, chacune mène à l'autre", async ({ page }) => {
    await page.goto(VITRINE);
    const guides = page.getByRole("navigation", { name: "À lire" });
    await guides.getByRole("link", { name: /Commission Airbnb/ }).click();
    await expect(page).toHaveURL(`${VITRINE}/commission-airbnb`);
    await page.getByRole("navigation", { name: "À lire aussi" }).getByRole("link", { name: /À propos/ }).click();
    await expect(page).toHaveURL(`${VITRINE}/a-propos`);
    await expect(page.getByRole("navigation", { name: "À lire aussi" }).getByRole("link", { name: /Commission Airbnb/ })).toBeVisible();
  });

  test("le formulaire de rappel fonctionne depuis une page éditoriale", async ({ page }) => {
    await page.goto(`${VITRINE}/commission-airbnb`);
    const form = page.locator("form.alm-coupon");
    await form.getByRole("button", { name: "Être rappelé" }).click();
    await expect(form.getByText("Indiquez votre nom")).toBeVisible();
    await form.getByLabel("Nom").fill("<script>alert(1)</script>");
    await form.getByLabel("Téléphone").fill("06 12 34 56 78");
    let dialog = false;
    page.on("dialog", (d) => { dialog = true; void d.dismiss(); });
    const mails = await startSmtpSink();
    try {
      await form.getByRole("button", { name: "Être rappelé" }).click();
      await expect(form.getByRole("status")).toContainText("C'est noté");
      await expect.poll(() => mails.mails.length).toBe(1);
      expect(mailBody(mails.mails[0])).not.toContain("<script>");
    } finally {
      await mails.stop();
    }
    expect(dialog).toBe(false);
  });

  test("sitemap : accueil et pages éditoriales, jamais de chambre d'hôtel", async ({ request }) => {
    const body = await (await request.get(`${VITRINE}/sitemap.xml`)).text();
    for (const path of ["/reservation-directe-gite", "/synchroniser-calendriers-airbnb-booking", "/commission-airbnb", "/commission-booking", "/a-propos"]) expect(body).toContain(`<loc>${VITRINE}${path}</loc>`);
    expect(body).not.toContain("/chambres/");
  });

  test("ces chemins sur un domaine d'hôtel ne servent pas la vitrine", async ({ request }) => {
    for (const path of ["/reservation-directe-gite", "/synchroniser-calendriers-airbnb-booking", "/commission-airbnb", "/commission-booking", "/a-propos", "/og"]) {
      expect((await request.get(path)).status()).toBe(404);
    }
  });
});
