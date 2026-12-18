import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { test, expect } from "@playwright/test";

/**
 * Spécification : Tests de non-régression > Admin > Vocabulaire de l'hébergement
 * (.scratch/vocabulaire-hebergement) : lieu + unité choisis dans Paramètres → site public et emails.
 * Chaque test restaure la config du tenant partagé.
 */

const { tenantId } = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string };

async function withConfig(run: (pool: Pool) => Promise<void>) {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const { rows } = await pool.query("SELECT config FROM tenants WHERE id = $1", [tenantId]);
  try {
    await run(pool);
  } finally {
    await pool.query("UPDATE tenants SET config = $1::jsonb WHERE id = $2", [JSON.stringify(rows[0].config), tenantId]);
    await pool.end();
  }
}

test.describe("Admin — Vocabulaire de l'hébergement", () => {
  test("choisir « La résidence » + « Studios et appartements » : aperçu, enregistrement, site public", async ({ page }) => {
    await withConfig(async (pool) => {
      await page.goto("/admin/parametres?tab=site");
      await page.waitForLoadState("networkidle");
      const place = page.getByLabel("Votre lieu");
      const unit = page.getByLabel("Ce que réservent vos voyageurs");
      // Rien de choisi : « La maison » par défaut.
      await expect(place).toHaveValue("maison");

      await place.selectOption("residence");
      await unit.selectOption("studios-appartements");
      const preview = page.getByTestId("vocabulary-preview");
      await expect(preview).toContainText("Nos studios et appartements");
      await expect(preview).toContainText("La résidence en images");
      await expect(preview).toContainText("Réserver ce logement");

      await page.getByRole("button", { name: "Enregistrer l'apparence" }).click();
      await expect(page.getByText("Apparence mise à jour.")).toBeVisible();
      const { rows } = await pool.query("SELECT config->>'placeWord' AS p, config->>'unitWord' AS u FROM tenants WHERE id = $1", [tenantId]);
      expect(rows[0]).toEqual({ p: "residence", u: "studios-appartements" });

      await page.reload();
      await expect(page.getByLabel("Votre lieu")).toHaveValue("residence");

      await page.goto("/chambres");
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Nos studios et appartements");
      await page.goto("/");
      // Lien « La résidence » du menu : seulement avec un texte de présentation (absent du tenant test).
      await expect(page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "Studios et appartements" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "La résidence en bref" })).toBeVisible();
      await expect(page.locator("body")).not.toContainText(/La maison\b/);
    });
  });

  test("« Cet appartement » : élision au masculin devant une voyelle", async ({ page }) => {
    await page.goto("/admin/parametres?tab=site");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Ce que réservent vos voyageurs").selectOption("appartements");
    await expect(page.getByTestId("vocabulary-preview")).toContainText("Réserver cet appartement");
  });

  test("valeur forgée dans le formulaire → refusée, la config ne change pas", async ({ page }) => {
    await withConfig(async (pool) => {
      await page.goto("/admin/parametres?tab=site");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Votre lieu").evaluate((el: HTMLSelectElement) => {
        el.add(new Option("pirate", "<script>alert(1)</script>"));
        el.value = "<script>alert(1)</script>";
      });
      let dialog = false;
      page.on("dialog", (d) => { dialog = true; void d.dismiss(); });
      await page.getByRole("button", { name: "Enregistrer l'apparence" }).click();
      await expect(page.getByText("Apparence mise à jour.")).not.toBeVisible();
      const { rows } = await pool.query("SELECT config->>'placeWord' AS p FROM tenants WHERE id = $1", [tenantId]);
      expect(rows[0].p).not.toBe("<script>alert(1)</script>");
      expect(dialog).toBe(false);
    });
  });
});

test.describe("Admin — Emails : aperçu et variables", () => {
  test("aperçu de la confirmation : texte en cours de saisie, variables remplies, vocabulaire de l'hôte", async ({ page }) => {
    await withConfig(async (pool) => {
      await pool.query(
        `UPDATE tenants SET config = config || '{"placeWord":"domaine","unitWord":"gites"}'::jsonb WHERE id = $1`,
        [tenantId],
      );
      await page.goto("/admin/parametres?tab=emails");
      await page.waitForLoadState("networkidle");
      // Exemples réels à côté des variables.
      await page.getByText("Variables : personnaliser selon le client et le logement").click();
      await expect(page.getByTestId("email-variable-example").first()).toBeVisible();

      await page.locator("#email-confirmation").fill("Bonjour {prenom}, votre gîte {logement} vous attend. <script>alert(1)</script>");
      let dialog = false;
      page.on("dialog", (d) => { dialog = true; void d.dismiss(); });
      await page.getByTestId("email-preview-confirmation").click();
      const frame = page.frameLocator('[data-testid="email-preview-frame"]');
      await expect(frame.locator("body")).toContainText("Un mot du domaine");
      await expect(frame.locator("body")).toContainText("Bonjour Camille, votre gîte");
      await expect(frame.locator("body")).not.toContainText("{logement}");
      // Le HTML saisi est affiché comme du texte, jamais exécuté.
      await expect(frame.locator("body")).toContainText("<script>alert(1)</script>");
      expect(dialog).toBe(false);

      await page.getByRole("button", { name: "Fermer" }).click();
      await expect(page.getByTestId("email-preview-frame")).toHaveCount(0);
      // Rien n'est enregistré par l'aperçu.
      const { rows } = await pool.query("SELECT config->>'confirmationMessage' AS m FROM tenants WHERE id = $1", [tenantId]);
      expect(rows[0].m ?? "").not.toContain("{logement}");
    });
  });

  test("aperçu du rappel et du message après séjour, message vide", async ({ page }) => {
    await page.goto("/admin/parametres?tab=emails");
    await page.waitForLoadState("networkidle");
    await page.locator("#email-reminder").fill("");
    await page.getByTestId("email-preview-reminder").click();
    await expect(page.getByTestId("email-preview-subject")).toBeVisible();
    await page.getByRole("button", { name: "Fermer" }).click();
    await page.getByTestId("email-preview-thank_you").click();
    await expect(page.getByTestId("email-preview-subject")).toBeVisible();
  });
});
