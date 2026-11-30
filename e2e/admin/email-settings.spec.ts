import { test, expect } from "@playwright/test";
import { resetTenantEmailSettings } from "../helpers/seed-tenant-config";

/**
 * Spécification : Tests de non-régression > Admin > Paramètres emails
 * Référence Obsidian : Phase 9.3 — Message personnalisé de confirmation
 *
 * Stratégie : happy path + cas limites + sécurité.
 * Prérequis : un admin connecté avec accès à /admin/parametres
 * (session chargée par le projet `admin` via storageState).
 */

// ─── Happy path ────────────────────────────────────────────────────────────────

test.describe("Admin — Paramètres emails", () => {
  // Ces tests écrivent la config email du tenant partagé : on la remet à l'état seedé (absente).
  test.afterAll(() => resetTenantEmailSettings());

  test("les 3 champs (dont un message de 500 caractères) sont enregistrés, gardés au rechargement, puis vidés", async ({ page }) => {
    await page.goto("/admin/parametres?tab=email");
    await expect(page.getByRole("heading", { name: "Emails", level: 2 })).toBeVisible();
    // Attendre la fin de l'hydratation React avant de remplir des champs déjà
    // remplis : sinon Playwright fill() rencontre une race avec le streaming
    // Suspense (un seul caractère est supprimé au lieu du contenu complet).
    await page.waitForLoadState("networkidle");

    const longText = "Bienvenue ! " + "A".repeat(488);
    await page.locator("#email-confirmation").fill(longText);
    await page.locator("#email-poststay").fill("Merci pour votre séjour !");
    await page.locator("#email-review-url").fill("https://g.page/r/mon-hotel/review");

    // Un seul formulaire : le bouton de la section enregistre les 3 champs.
    const section = page.locator("section", { has: page.locator("#email-confirmation") });
    await section.locator('button[type="submit"]').click();
    await expect(page.getByText("mis à jour avec succès")).toBeVisible({ timeout: 10000 });

    await page.reload();
    await expect(page.locator("#email-confirmation")).toHaveValue(longText);
    await expect(page.locator("#email-poststay")).toHaveValue("Merci pour votre séjour !");
    await expect(page.locator("#email-review-url")).toHaveValue("https://g.page/r/mon-hotel/review");

    // Champs vides : les valeurs sont réinitialisées.
    await page.waitForLoadState("networkidle");
    await page.locator("#email-confirmation").fill("");
    await page.locator("#email-poststay").fill("");
    await page.locator("#email-review-url").fill("");
    await section.locator('button[type="submit"]').click();
    await expect(page.getByText("mis à jour avec succès")).toBeVisible({ timeout: 10000 });

    await page.reload();
    await expect(page.locator("#email-confirmation")).toHaveValue("");
    await expect(page.locator("#email-poststay")).toHaveValue("");
    await expect(page.locator("#email-review-url")).toHaveValue("");
  });

  // ─── Sécurité ──────────────────────────────────────────────────────────────

  test("XSS dans le message de confirmation → le texte est affiché échappé", async ({ page }) => {
    // Handler AVANT toute action
    let fired = false;
    page.on("dialog", async (dialog) => {
      fired = true;
      await dialog.dismiss();
    });

    await page.goto("/admin/parametres?tab=email");
    await page.waitForLoadState("networkidle");

    const xss = '<script>alert("XSS")</script>';
    await page.locator("#email-confirmation").fill(xss);

    const section = page.locator("section", { has: page.locator("#email-confirmation") });
    await section.locator('button[type="submit"]').click();
    await expect(page.getByText("mis à jour avec succès")).toBeVisible({ timeout: 10000 });

    // Recharger : stocké tel quel, ré-affiché comme texte (valeur du textarea), jamais exécuté
    await page.reload();
    await expect(page.locator("#email-confirmation")).toHaveValue(xss);
    await expect(page.locator("script", { hasText: 'alert("XSS")' })).toHaveCount(0);
    expect(fired).toBe(false);
  });

  // Sans session : /admin/parametres est couvert par public/security « Routes admin protégées ».
});
