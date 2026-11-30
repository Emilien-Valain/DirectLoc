import { test, expect, type Page } from "@playwright/test";
import { resetTenantContentSeed } from "../helpers/seed-tenant-config";

/**
 * Spécification : Tests de non-régression > Admin > Paramètres contenu
 *
 * Source de vérité : `Tests de non-régression.md` — section Admin / Paramètres
 * Couvre : édition des textes hero/story/footer et persistance vers les pages
 * publiques (homepage). Inclut happy path, cas limites, sécurité.
 */

// Marqueur unique pour éviter les collisions entre runs successifs
const RUN_ID = `R${Date.now().toString(36).slice(-6)}`;

/**
 * Vide la section « Chiffres clés ». Le global setup en seed 4 (= MAX_STATS),
 * ce qui masque le bouton « + Ajouter un chiffre » nécessaire à ces tests.
 * On supprime toujours le chiffre 1 : après chaque clic, l'index 1 désigne
 * le suivant — la boucle s'arrête quand plus aucun bouton n'existe.
 */
async function clearAllStats(page: Page) {
  // Limite défensive (MAX_STATS = 4 côté UI) pour éviter une boucle infinie.
  for (let i = 0; i < 10; i++) {
    const btn = page.getByLabel("Supprimer le chiffre 1");
    if (!(await btn.isVisible().catch(() => false))) break;
    await btn.click();
  }
}

test.describe("Admin — Paramètres contenu", () => {
  // Session : storageState du projet admin (pas de reconnexion avant chaque test).

  // Cette suite modifie textes + storyStats. On restaure l'état seedé pour ne
  // pas casser les tests publics qui dépendent des valeurs canoniques
  // (ex. classic-sections : #chiffres-cles attend 4 stats spécifiques).
  test.afterAll(async () => {
    await resetTenantContentSeed();
  });

  // ─── Happy path ─────────────────────────────────────────────────────────────

  test("hero (titre de 200 caractères), « Notre histoire » et footer : enregistrés, gardés au rechargement, affichés sur l'accueil", async ({ page }) => {
    const heroTitle = `Titre Hero ${RUN_ID} ` + "x".repeat(180);
    const storyEyebrow = `Eyebrow ${RUN_ID}`;
    const storyTitle = `Notre Histoire ${RUN_ID}`;
    const storyText = `Une histoire unique racontée pour le run ${RUN_ID}.`;
    const tagline = `L'art de recevoir ${RUN_ID}.`;

    await page.goto("/admin/parametres?tab=content");
    await expect(
      page.getByRole("heading", { name: "Textes de la page d'accueil", level: 2 }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");

    await page.locator('[name="heroTitle"]').fill(heroTitle);
    await page.locator('[name="storyEyebrow"]').fill(storyEyebrow);
    await page.locator('[name="storyTitle"]').fill(storyTitle);
    await page.locator('[name="storyText"]').fill(storyText);
    await page.locator('[name="footerTagline"]').fill(tagline);
    await page.getByRole("button", { name: "Enregistrer les textes" }).click();
    await expect(page.getByText("Contenu mis à jour")).toBeVisible({ timeout: 10000 });

    // Persistance après reload
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.locator('[name="heroTitle"]')).toHaveValue(heroTitle);
    await expect(page.locator('[name="storyTitle"]')).toHaveValue(storyTitle);
    await expect(page.locator('[name="footerTagline"]')).toHaveValue(tagline);

    // Visible sur la homepage
    await page.goto("/");
    await expect(page.getByRole("heading", { name: heroTitle, level: 1 })).toBeVisible();
    await expect(page.getByText(storyEyebrow)).toBeVisible();
    await expect(page.getByRole("heading", { name: storyTitle, level: 2 })).toBeVisible();
    await expect(page.getByText(storyText)).toBeVisible();
    await expect(page.locator("footer").getByText(tagline)).toBeVisible();
  });

  // ─── Cas limites ────────────────────────────────────────────────────────────

  test("sauvegarder tous les champs vides ne casse pas la homepage", async ({ page }) => {
    await page.goto("/admin/parametres?tab=content");
    await page.waitForLoadState("networkidle");

    for (const name of [
      "heroEyebrow",
      "heroTitle",
      "heroSubtitle",
      "storyEyebrow",
      "storyTitle",
      "storyText",
      "footerTagline",
    ]) {
      await page.locator(`[name="${name}"]`).fill("");
    }

    await page.getByRole("button", { name: "Enregistrer les textes" }).click();
    await expect(page.getByText("Contenu mis à jour")).toBeVisible({ timeout: 10000 });

    // La homepage doit toujours répondre 200
    const res = await page.goto("/");
    expect(res?.status()).toBeLessThan(400);
    // Le titre fallback = nom du tenant doit apparaître
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("ajouter un chiffre clé l'affiche sur la homepage, le supprimer l'en retire", async ({ page }) => {
    const statLabel = `Temp ${RUN_ID}`;

    await page.goto("/admin/parametres?tab=content");
    await page.waitForLoadState("networkidle");

    // Garantir un texte d'histoire pour que la section soit rendue
    await page.locator('[name="storyTitle"]').fill(`Story ${RUN_ID}`);

    // Le global setup seed déjà 4 stats (= max) — il faut libérer un slot
    await clearAllStats(page);

    await page.getByRole("button", { name: "+ Ajouter un chiffre" }).click();
    await page.getByLabel("Valeur du chiffre 1").fill("42");
    await page.getByLabel("Libellé du chiffre 1").fill(statLabel);

    await page.getByRole("button", { name: "Enregistrer les textes" }).click();
    await expect(page.getByText("Contenu mis à jour")).toBeVisible({ timeout: 10000 });

    await page.goto("/");
    await expect(page.getByText("42", { exact: true })).toBeVisible();
    await expect(page.getByText(statLabel)).toBeVisible();

    // Suppression
    await page.goto("/admin/parametres?tab=content");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Supprimer le chiffre 1").click();
    await page.getByRole("button", { name: "Enregistrer les textes" }).click();
    await expect(page.getByText("Contenu mis à jour")).toBeVisible({ timeout: 10000 });

    await page.goto("/");
    await expect(page.getByText(statLabel)).not.toBeVisible();
  });

  // ─── Sécurité ───────────────────────────────────────────────────────────────

  test("XSS dans le titre du hero → script échappé, pas de dialog", async ({ page }) => {
    const xss = `<script>alert("xss-${RUN_ID}")</script>`;

    let fired = false;
    page.on("dialog", async (dialog) => {
      fired = true;
      await dialog.dismiss();
    });

    try {
      await page.goto("/admin/parametres?tab=content");
      await page.waitForLoadState("networkidle");

      await page.locator('[name="heroTitle"]').fill(xss);
      await page.getByRole("button", { name: "Enregistrer les textes" }).click();
      await expect(page.getByText("Contenu mis à jour")).toBeVisible({ timeout: 10000 });

      await page.goto("/");
      // Le texte doit apparaître échappé (nœud texte, pas une balise exécutée)
      await expect(page.getByRole("heading", { level: 1, name: xss })).toBeVisible();
      await expect(page.locator("script", { hasText: `xss-${RUN_ID}` })).toHaveCount(0);
      expect(fired).toBe(false);
    } finally {
      // Restaurer un titre neutre pour ne pas polluer les autres tests, même en cas d'échec
      await page.goto("/admin/parametres?tab=content");
      await page.waitForLoadState("networkidle");
      await page.locator('[name="heroTitle"]').fill("");
      await page.getByRole("button", { name: "Enregistrer les textes" }).click();
      await expect(page.getByText("Contenu mis à jour")).toBeVisible({ timeout: 10000 });
    }
  });

  // Cleanup volontairement omis : chaque test utilise RUN_ID unique, et le
  // dernier test ("sauvegarder tous les champs vides…") remet déjà tous les
  // textes à zéro. Les stats résiduelles sont nettoyées par le test
  // "supprimer une stat existante…" qui supprime ce qu'il a créé.
});

// ─── Sans session (page /admin/parametres : public/security « Routes admin protégées ») ──

test.describe("Admin — Paramètres contenu (sans session)", () => {
  test("DELETE /api/admin/hero-photo sans session → 401/redir login", async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    try {
      const res = await context.request.delete("/api/admin/hero-photo");
      expect([401, 302, 307]).toContain(res.status());
    } finally {
      await context.close();
    }
  });
});
