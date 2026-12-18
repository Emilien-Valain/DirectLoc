import { test, expect } from "@playwright/test";
import { startSmtpSink } from "../helpers/smtp-sink";
import { mailBody } from "../helpers/mail-body";

/**
 * Site vitrine directloc.app (monde « Almanach »).
 * Servi sur MARKETING_HOST (tests : directloc.localhost:3001) par réécriture vers app/vitrine.
 * Spécification : Tests de non-régression > Site vitrine
 */

const VITRINE = "http://directloc.localhost:3001";

// IP dédiée : le formulaire de rappel est limité à 5 envois / heure / IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "10.10.0.42" } });

test.describe("Site vitrine — routage", () => {
  test("la page d'accueil répond sur le domaine vitrine", async ({ page }) => {
    const res = await page.goto(`${VITRINE}/`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("réservable en direct");
    await expect(page.getByRole("button", { name: "Être rappelé" }).first()).toBeVisible();
    await expect(page.getByText("calendrier de démonstration")).toBeVisible();
  });

  test("/vitrine n'est jamais accessible depuis un domaine client", async ({ request }) => {
    expect((await request.get("/vitrine")).status()).toBe(404);
    expect((await request.get("/vitrine/x")).status()).toBe(404);
  });

  test("le domaine client sert toujours le site de l'hôte, pas la vitrine", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("calendrier de démonstration")).toHaveCount(0);
  });

  test("robots.txt et sitemap.xml répondent sur le domaine vitrine", async ({ request }) => {
    const robots = await request.get(`${VITRINE}/robots.txt`);
    expect(robots.status()).toBe(200);
    const robotsBody = await robots.text();
    expect(robotsBody).toContain("Disallow: /admin/");
    expect(robotsBody).toContain(`Sitemap: ${VITRINE}/sitemap.xml`);

    const sitemap = await request.get(`${VITRINE}/sitemap.xml`);
    expect(sitemap.status()).toBe(200);
    const sitemapBody = await sitemap.text();
    expect(sitemapBody).toContain(`<loc>${VITRINE}</loc>`);
    // Aucune chambre d'un tenant ne fuit dans le sitemap vitrine.
    expect(sitemapBody).not.toContain("/chambres/");
  });

  test("/admin et /api sur le domaine vitrine → 404, jamais 500", async ({ request }) => {
    expect((await request.get(`${VITRINE}/admin`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get(`${VITRINE}/api/rooms/available`)).status()).toBe(404);
  });

  test("le webhook Stripe et /api/health restent joignables sur le domaine vitrine", async ({ request }) => {
    // Sans signature : 400 de la route webhook, pas le 404 de la vitrine.
    expect((await request.post(`${VITRINE}/api/webhooks/stripe`, { data: "{}" })).status()).toBe(400);
    expect((await request.get(`${VITRINE}/api/health`)).status()).toBe(200);
  });

  test("une page inexistante du domaine vitrine → 404", async ({ request }) => {
    expect((await request.get(`${VITRINE}/page-qui-nexiste-pas`)).status()).toBe(404);
  });
});

test("le calendrier anime les séjours une seule fois à son entrée dans l’écran", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(VITRINE);
  const calendar = page.locator(".alm-leaf");
  const stay = calendar.locator(".alm-direct").first();
  await expect(stay).toHaveCSS("opacity", "0");
  await calendar.scrollIntoViewIfNeeded();
  await expect(calendar).toHaveAttribute("data-reveal", "revealed");
  await expect(stay).toHaveCSS("animation-name", "alm-ink");
  await page.locator("h1").scrollIntoViewIfNeeded();
  await expect(calendar).toHaveAttribute("data-reveal", "revealed");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await calendar.scrollIntoViewIfNeeded();
  await expect(stay).toHaveCSS("animation-name", "none");
  await expect(stay).toHaveCSS("opacity", "1");
});

test.describe("Site vitrine — barème", () => {
  test("le seuil annuel suit le panier, la commission et le nombre de logements", async ({ page }) => {
    await page.goto(VITRINE);
    const estimate = page.locator(".alm-bareme");
    await expect(estimate.locator(".alm-verdict-head")).toHaveText("5 séjours en direct par an pour couvrir votre abonnement.");
    await expect(estimate.getByRole("row", { name: /Commission évitée par séjour/ })).toContainText("113,22 €");
    await expect(estimate.getByRole("row", { name: /Votre abonnement Solo/ })).toContainText("468 € / an");
    await expect(estimate.locator(".alm-verdict-after")).toHaveText("Pour 10 séjours, le solde annuel après abonnement est de 531 €.");
    await estimate.getByLabel("Nombre de logements").fill("7");
    await expect(estimate).toContainText("16 séjours");
    await expect(estimate.getByRole("row", { name: /Votre abonnement Grand/ })).toContainText("1 524 € / an");
    await estimate.getByLabel(/Prix moyen/).fill("100");
    await estimate.getByLabel(/Commission de/).fill("10");
    await expect(estimate).toContainText("191 séjours");
    await estimate.getByLabel(/Commission de/).fill("0");
    await expect(estimate).toContainText("ne se rembourse pas");
    await expect(estimate.locator(".alm-verdict-after")).toContainText("-1 544 €");
    await estimate.getByLabel(/Prix moyen/).fill("");
    await expect(estimate).toContainText("entre 0,01 et 100 000");
  });

  test("sur téléphone, les deux démos et le rappel sont accessibles dès la couverture", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(VITRINE);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const hero = page.locator(".alm-cover-actions");
    await expect(hero.getByRole("link", { name: "Voir le site démo côté voyageur" })).toBeInViewport();
    await expect(hero.getByRole("link", { name: "Tester le tableau de bord démo" })).toBeInViewport();
    const callback = page.locator(".alm-nav").getByRole("link", { name: "Être rappelé" });
    await expect(callback).toBeInViewport();
    await expect(page.getByRole("link", { name: "Calculer mes économies" })).toBeInViewport();
    await expect(page.locator("#travaux").getByRole("link", { name: /Appart Alma/ })).toHaveAttribute("href", "https://appart-alma.fr/");
    await callback.click();
    await expect(page.locator("#cb-top-phone")).toBeInViewport();
    await page.getByRole("link", { name: "Calculer mes économies" }).click();
    await expect(page.getByLabel("Nombre de logements")).toBeInViewport();
    await page.locator("#sejour").getByRole("link", { name: /Être rappelé/ }).click();
    await expect(page.locator("#cb-top-phone")).toBeInViewport();
    await page.locator("#tarifs").getByRole("link", { name: /Être rappelé/ }).click();
    await expect(page.locator("#cb-end-phone")).toBeInViewport();
  });
});

test.describe("Site vitrine — couvertures et tarifs", () => {
  test("cinquième couverture « sur mesure » qui mène aux tarifs des décors", async ({ page }) => {
    await page.goto(`${VITRINE}/`);
    await expect(page.getByRole("heading", { name: "Quatre couvertures, ou la vôtre" })).toBeVisible();
    await expect(page.locator(".alm-covers > li")).toHaveCount(5);
    await page.getByRole("link", { name: /Votre propre décor/ }).click();
    await expect(page).toHaveURL(/#tarifs-decor$/);
    const decor = page.getByRole("table", { name: /Décor sur mesure/ });
    await expect(decor).toBeInViewport();
    await expect(decor.getByRole("row", { name: /Partagé/ })).toContainText("100 €");
    await expect(decor.getByRole("row", { name: /Exclusif 3 ans/ })).toContainText("350 €");
    await expect(decor.getByRole("row", { name: /Exclusif à vie/ })).toContainText("500 €");
  });

  test("abonnement par logement, licence unique à 5 000 €, plus d'offre ni de maintenance obligatoire", async ({ page }) => {
    await page.goto(`${VITRINE}/`);
    const sub = page.getByRole("table", { name: "Abonnement mensuel" });
    await expect(sub.getByRole("columnheader")).toHaveText(["Formule", "Logements", "Prix"]);
    await expect(sub.getByRole("row", { name: /Solo/ })).toContainText("39 € / mois");
    await expect(sub.getByRole("row", { name: /Grand/ })).toContainText("8 € par logement au-delà de 6");
    const licence = page.locator(".alm-licence");
    await expect(licence).toBeVisible();
    await expect(page.locator("#tarifs")).toContainText("Aucune commission sur les réservations, quelle que soit la formule");
    await expect(licence).toContainText("5 000 €");
    await expect(licence).toContainText("Licence commerciale");
    await expect(licence).toContainText("Maintenance optionnelle, sur devis");
    await expect(page.getByText(/2 mois offerts/)).toHaveCount(0);
    await expect(page.getByText(/maintenance.*obligatoire/i)).toHaveCount(0);
    await expect(page.getByText(/1 250 €/)).toHaveCount(0);
  });
});

test.describe("Site vitrine — formulaire de rappel", () => {
  const form = (page: import("@playwright/test").Page) => page.locator("form.alm-coupon").first();

  test("champs vides → erreurs par champ, aucun e-mail", async ({ page }) => {
    await page.goto(`${VITRINE}/`);
    await expect(page.getByText(/Un conseiller du bocage vous montre/)).toHaveCount(0);
    await form(page).getByRole("button", { name: "Être rappelé" }).click();
    await expect(form(page).getByText("Indiquez votre nom")).toBeVisible();
    await expect(form(page).getByText(/Numéro de téléphone invalide/)).toBeVisible();
  });

  test("téléphone invalide et nom trop long sont refusés", async ({ page }) => {
    await page.goto(`${VITRINE}/`);
    await form(page).getByLabel("Nom").fill("x".repeat(100) + "y"); // maxLength coupe à 100 côté navigateur
    await expect(form(page).getByLabel("Nom")).toHaveValue("x".repeat(100));
    await form(page).getByLabel("Téléphone").fill("12ab");
    await form(page).getByRole("button", { name: "Être rappelé" }).click();
    await expect(form(page).getByText(/Numéro de téléphone invalide/)).toBeVisible();
  });

  test("demande valide → confirmation et e-mail à l'opérateur, contenu échappé", async ({ page }) => {
    const sink = await startSmtpSink();
    let dialog = false;
    page.on("dialog", (d) => { dialog = true; void d.dismiss(); });
    try {
      await page.goto(`${VITRINE}/`);
      await form(page).getByLabel("Nom").fill("<script>alert(1)</script>Martine");
      await form(page).getByLabel("Téléphone").fill("06 12 34 56 78");
      await form(page).getByLabel(/Votre hébergement/).fill("Gîte, Les Epesses");
      await form(page).getByRole("button", { name: "Être rappelé" }).click();
      await expect(form(page).getByRole("status")).toContainText("C'est noté");
      await expect.poll(() => sink.mails.length).toBe(1);
      const mail = sink.mails[0];
      expect(mail.to.join()).toContain("operateur@directloc.test");
      expect(mailBody(mail)).not.toContain("<script>");
      expect(dialog).toBe(false);
    } finally {
      await sink.stop();
    }
  });

  test("champ piège rempli (robot) → pas d'e-mail, pas d'erreur visible", async ({ page }) => {
    const sink = await startSmtpSink();
    try {
      await page.goto(`${VITRINE}/`);
      await form(page).getByLabel("Nom").fill("Spambot");
      await form(page).getByLabel("Téléphone").fill("06 12 34 56 78");
      await form(page).locator('input[name="website"]').fill("http://spam.example", { force: true });
      await form(page).getByRole("button", { name: "Être rappelé" }).click();
      await expect(form(page).getByRole("status")).toBeVisible();

      // Signal positif plutôt qu'un sleep : une demande légitime juste après DOIT arriver ;
      // quand elle est là, le mail du robot (parti avant) aurait dû l'être aussi.
      await page.goto(`${VITRINE}/`);
      await form(page).getByLabel("Nom").fill("Temoin");
      await form(page).getByLabel("Téléphone").fill("06 12 34 56 78");
      await form(page).getByRole("button", { name: "Être rappelé" }).click();
      await expect(form(page).getByRole("status")).toContainText("C'est noté");
      await expect.poll(() => sink.mails.some((m) => m.raw.includes("Temoin"))).toBe(true);
      expect(sink.mails).toHaveLength(1);
      expect(sink.mails[0].raw).not.toContain("Spambot"); // pas « Robot » : la pile de polices cite Roboto
    } finally {
      await sink.stop();
    }
  });
});
