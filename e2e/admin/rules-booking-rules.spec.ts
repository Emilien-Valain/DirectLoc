import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";
import { fd } from "../helpers/dates";
import { confirmDialog } from "../helpers/confirm";
import { cleanRules } from "../helpers/clean-rules";

// Charger le contexte de test seedé par globalSetup
const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string };

// IP dédiée : budget de rate-limit propre à ce fichier (cf. holds.spec).
test.use({ extraHTTPHeaders: { "x-forwarded-for": "10.10.0.7" } });

test.describe("Admin — Règles de séjour", () => {
  // Table de règles vide avant/après chaque test : pas de dépendance d'ordre, pas de résidu
  // même si un test échoue en cours de route.
  test.beforeEach(() => cleanRules(ctx.tenantId));
  test.afterEach(() => cleanRules(ctx.tenantId));

  // ─── Happy path ────────────────────────────────────────────────────────────

  test("règle saisonnière (min 7, max 14, arrivée le samedi) : créer, tout afficher, supprimer", async ({ page }) => {
    await page.goto("/admin/regles");
    await page.getByRole("tab", { name: "Règles de réservation" }).click();
    await expect(page.getByRole("heading", { name: "Règles de séjour" })).toBeVisible();
    await expect(page.getByText("Durée min/max")).toBeVisible();

    await page.getByRole("button", { name: "Ajouter" }).click();

    await page.locator("input[name='validFrom']").fill(fd("2026-07-01"));
    await page.locator("input[name='validTo']").fill(fd("2026-08-31"));
    await page.locator("input[name='minStay']").fill("7");
    await page.locator("input[name='maxStay']").fill("14");
    // Samedi comme jour d'arrivée
    await page.getByRole("button", { name: "Sam" }).first().click();

    await page.getByRole("button", { name: "Créer la règle" }).click();

    const row = page.getByTestId("booking-rule-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Toutes les chambres");
    await expect(page.getByText("Saisonnier")).toBeVisible();
    await expect(page.getByText("Min 7 nuit(s)")).toBeVisible();
    await expect(page.getByText("Max 14 nuit(s)")).toBeVisible();
    await expect(page.getByText(/samedi/)).toBeVisible();

    await page.getByRole("button", { name: "Supprimer" }).click();
    await confirmDialog(page);
    await expect(page.getByText("Aucune règle configurée")).toBeVisible();
  });

  // ─── Validation API ────────────────────────────────────────────────────────

  test("l'API availability retourne les violations de règles", async ({ page }) => {
    // D'abord créer une règle min 3 nuits
    await page.goto("/admin/regles");
    await page.getByRole("tab", { name: "Règles de réservation" }).click();
    await page.getByRole("button", { name: "Ajouter" }).click();
    await page.locator("input[name='minStay']").fill("3");
    await page.getByRole("button", { name: "Créer la règle" }).click();
    await expect(page.getByText("Min 3 nuit(s)")).toBeVisible();

    // 1 nuit (< min 3) : violation précise, indisponible
    const short = await page.request.get("/api/availability", {
      params: { roomId: ctx.apiRoomId, from: fd("2026-09-01"), to: fd("2026-09-02") },
    });
    expect(short.status()).toBe(200);
    const shortData = await short.json();
    expect(shortData.available).toBe(false);
    expect(shortData.violations).toHaveLength(1);
    expect(shortData.violations[0].message).toBe("Séjour minimum de 3 nuits");

    // 3 nuits : la règle est respectée
    const ok = await page.request.get("/api/availability", {
      params: { roomId: ctx.apiRoomId, from: fd("2026-09-01"), to: fd("2026-09-04") },
    });
    expect((await ok.json()).violations).toEqual([]);
  });

  // ─── Fiche chambre ────────────────────────────────────────────────────────

  test("la fiche chambre affiche les règles spécifiques", async ({ page }) => {
    await page.goto("/admin/chambres");
    // Cliquer sur le premier lien "Modifier"
    await page.getByRole("link", { name: "Modifier" }).first().click();
    await expect(page.getByText("Règles spécifiques")).toBeVisible();
    await expect(page.getByRole("link", { name: /Gérer toutes les règles/ })).toBeVisible();
  });
});
