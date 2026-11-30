import { test, expect, type Page } from "@playwright/test";
import { fd, fdCalendarQuery, fdFr } from "../helpers/dates";
import fs from "fs";
import path from "path";
import { confirmDialog } from "../helpers/confirm";
import { cleanRules } from "../helpers/clean-rules";

const { tenantId } = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string };

/**
 * Supprime le premier blocage de la liste et ATTEND que la suppression soit faite : sans
 * cette attente le test se termine, la page se ferme et la server action n'aboutit pas —
 * un blocage « toutes les chambres » (dont « chaque lundi », ouvert) restait en base et
 * bloquait les chambres des specs suivantes (ex. stripe-webhook, Dossier sur un lundi).
 */
async function deleteFirstBlock(page: Page) {
  const rows = page.getByTestId("manual-block-row");
  const before = await rows.count();
  await page.getByRole("button", { name: "Supprimer" }).first().click();
  await confirmDialog(page);
  await expect(rows).toHaveCount(before - 1);
}

test.describe("Admin — Blocages manuels", () => {
  // Filet : même un test qui échoue avant son nettoyage ne laisse aucun blocage.
  test.afterAll(async () => {
    await cleanRules(tenantId);
  });

  // ─── Happy path ────────────────────────────────────────────────────────────

  test("blocage ponctuel (toutes les chambres par défaut) : créé, listé, marqué ✕ au calendrier, supprimé", async ({ page }) => {
    await page.goto("/admin/regles");
    await expect(page.getByRole("heading", { level: 1, name: "Règles" })).toBeVisible();
    await page.getByRole("tab", { name: "Blocages manuels" }).click();

    await page.getByRole("button", { name: "Ajouter" }).first().click();
    // Laisser la pastille « Toutes les chambres » (choix par défaut)
    await page.locator("input[name='startDate']").fill(fd("2026-07-01"));
    await page.locator("input[name='endDate']").fill(fd("2026-07-03"));
    await page.getByRole("button", { name: "Créer le blocage" }).click();

    await expect(page.getByText(fdFr("2026-07-01"))).toBeVisible();
    await expect(page.getByText(fdFr("2026-07-03"))).toBeVisible();
    await expect(page.getByTestId("manual-block-row")).toContainText("Toutes les chambres");

    // Calendrier du mois du blocage : légende « Bloqué » et au moins un ✕
    await page.goto(`/admin/calendrier?${fdCalendarQuery("2026-07-01")}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Bloqué")).toBeVisible();
    await expect(page.locator("[title='Bloqué']").first()).toBeVisible();

    // Suppression : la liste est vide
    await page.goto("/admin/regles");
    await page.getByRole("tab", { name: "Blocages manuels" }).click();
    await deleteFirstBlock(page);
    await expect(page.getByText("Aucun blocage configuré")).toBeVisible();
  });

  test("créer un blocage récurrent (tous les lundis)", async ({ page }) => {
    await page.goto("/admin/regles");
    await page.getByRole("tab", { name: "Blocages manuels" }).click();

    await page.getByRole("button", { name: "Ajouter" }).first().click();

    await page.locator("input[name='startDate']").fill(fd("2026-06-01"));
    await page.locator("input[name='endDate']").fill(fd("2026-06-01"));

    // Activer la récurrence
    await page.getByLabel("Récurrent (chaque semaine)").check();
    await expect(page.getByText("Jours bloqués")).toBeVisible();

    // Sélectionner lundi (index 1)
    await page.getByRole("button", { name: "Lun" }).click();

    await page.getByRole("button", { name: "Créer le blocage" }).click();

    await expect(page.getByText("Récurrent")).toBeVisible();
    await expect(page.getByText(/Chaque.*Lun/)).toBeVisible();

    // Cleanup
    await deleteFirstBlock(page);
  });

  test("blocage ponctuel fin = début ou fin < début : refusé, rien n'est créé (audit 2026-10c/4)", async ({ page }) => {
    await page.goto("/admin/regles");
    await page.getByRole("tab", { name: "Blocages manuels" }).click();
    await page.getByRole("button", { name: "Ajouter" }).first().click();

    // Fin exclusive : 10 → 10 bloquerait zéro nuit, la chambre resterait réservable.
    for (const end of ["2026-09-10", "2026-09-09"]) {
      await page.locator("input[name='startDate']").fill(fd("2026-09-10"));
      await page.locator("input[name='endDate']").fill(fd(end));
      await page.getByRole("button", { name: "Créer le blocage" }).click();
      await expect(page.getByText("La date de fin doit être après la date de début").first()).toBeVisible();
    }
    await expect(page.getByText(fdFr("2026-09-10"))).toHaveCount(0);
  });

});
