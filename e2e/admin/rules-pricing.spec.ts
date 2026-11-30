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
test.use({ extraHTTPHeaders: { "x-forwarded-for": "10.10.0.5" } });

test.describe("Admin — Tarification dynamique", () => {
  // Table de règles vide avant/après chaque test : pas de dépendance d'ordre, pas de résidu
  // même si un test échoue en cours de route.
  test.beforeEach(() => cleanRules(ctx.tenantId));
  test.afterEach(() => cleanRules(ctx.tenantId));

  // ─── Happy path ────────────────────────────────────────────────────────────

  test("onglet dans l'URL : /admin/regles?tab=pricing ouvre Tarification", async ({ page }) => {
    await page.goto("/admin/regles?tab=pricing");
    await expect(page.getByRole("tab", { name: "Tarification" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "Blocages manuels" }).click();
    await expect(page).toHaveURL(/tab=blocks/);
    await page.goto("/admin/regles?tab=nimporte");
    await expect(page.getByRole("tab", { name: "Règles de réservation" })).toHaveAttribute("aria-selected", "true");
  });

  test("règle de prix fixe (saison, samedi) : créer, confirmer, désactiver, réactiver, supprimer", async ({ page }) => {
    await page.goto("/admin/regles");
    await page.getByRole("tab", { name: "Tarification" }).click();
    await expect(page.getByRole("heading", { name: "Tarification dynamique" })).toBeVisible();
    await expect(page.getByText("Prix saisonniers")).toBeVisible();

    await page.getByRole("button", { name: "Ajouter" }).click();

    await page.locator("input[name='name']").fill("Haute saison test");
    await page.locator("input[name='validFrom']").fill(fd("2026-06-01"));
    await page.locator("input[name='validTo']").fill(fd("2026-08-31"));
    await page.getByRole("button", { name: "Sam" }).first().click();
    await page.locator("input[name='fixedPrice']").fill("150");

    await page.getByRole("button", { name: "Créer la règle" }).click();

    await expect(page.getByText("Règle tarifaire ajoutée.")).toBeVisible();
    await expect(page.getByText("Haute saison test")).toBeVisible();
    await expect(page.getByText("150 €/nuit")).toBeVisible();
    await expect(page.getByText(/samedi/)).toBeVisible();

    // Désactiver puis réactiver
    await page.getByRole("button", { name: "Désactiver" }).first().click();
    await expect(page.getByText("Désactivée")).toBeVisible();
    await page.getByRole("button", { name: "Activer" }).first().click();
    await expect(page.getByText("Désactivée")).not.toBeVisible();

    await page.getByRole("button", { name: "Supprimer" }).click();
    await confirmDialog(page);
    await expect(page.getByText("Aucune règle tarifaire configurée")).toBeVisible();
  });

  test("règle sans prix refusée par le serveur : message sur le champ, saisie conservée, pas de page d'erreur", async ({ page }) => {
    await page.goto("/admin/regles");
    await page.getByRole("tab", { name: "Tarification" }).click();
    await page.getByRole("button", { name: "Ajouter" }).click();
    await page.locator("input[name='name']").fill("Sans prix test");
    // Contourne la validation du navigateur pour exercer celle du serveur.
    await page.locator("input[name='name']").evaluate((el) => ((el as HTMLInputElement).form!.noValidate = true));
    await page.getByRole("button", { name: "Créer la règle" }).click();

    await expect(page.getByText("Indiquez un prix fixe ou un modificateur en pourcentage").first()).toBeVisible();
    await expect(page.locator("input[name='fixedPrice']")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("input[name='name']")).toHaveValue("Sans prix test");
    await expect(page.getByText("Cette page n'a pas pu s'afficher")).toHaveCount(0);
  });

  test("modificateur -100 % (nuit à 0 €) refusé, -99 % accepté (audit 2026-10c/5)", async ({ page }) => {
    await page.goto("/admin/regles");
    await page.getByRole("tab", { name: "Tarification" }).click();
    await page.getByRole("button", { name: "Ajouter" }).click();
    await page.locator("input[name='name']").fill("Nuit offerte");
    await page.getByLabel("Hausse ou baisse en %").check();

    for (const v of ["-100", "-150"]) {
      await page.locator("input[name='percentageModifier']").fill(v);
      await page.getByRole("button", { name: "Créer la règle" }).click();
      await expect(page.getByText("La réduction doit rester inférieure à 100 %").first()).toBeVisible();
    }
    await expect(page.getByText("-100%")).toHaveCount(0);

    // Limite : -99 % reste une promo valide.
    await page.locator("input[name='percentageModifier']").fill("-99");
    await page.getByRole("button", { name: "Créer la règle" }).click();
    await expect(page.getByText("-99%")).toBeVisible();
  });

  // ─── API Pricing ───────────────────────────────────────────────────────────

  test("l'API /api/pricing : prix de base sans règle (2 × 100 €), puis la règle fixe (2 × 150 €)", async ({ page }) => {
    const params = { roomId: ctx.apiRoomId, from: fd("2026-07-01"), to: fd("2026-07-03") };
    const base = await page.request.get("/api/pricing", { params });
    expect(base.status()).toBe(200);
    const baseData = await base.json();
    expect(baseData.nights).toHaveLength(2);
    expect(baseData.totalPrice).toBe(200);
    expect(baseData.minPricePerNight).toBe(100);
    expect(baseData.maxPricePerNight).toBe(100);

    await page.goto("/admin/regles");
    await page.getByRole("tab", { name: "Tarification" }).click();
    await page.getByRole("button", { name: "Ajouter" }).click();
    await page.locator("input[name='name']").fill("Prix API test");
    await page.locator("input[name='validFrom']").fill(fd("2026-06-01"));
    await page.locator("input[name='validTo']").fill(fd("2026-08-31"));
    await page.locator("input[name='fixedPrice']").fill("150");
    await page.getByRole("button", { name: "Créer la règle" }).click();
    await expect(page.getByText("Règle tarifaire ajoutée.")).toBeVisible();

    const response = await page.request.get("/api/pricing", { params });
    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(data.totalPrice).toBe(300);
    expect(data.minPricePerNight).toBe(150);
    expect(data.maxPricePerNight).toBe(150);
    expect(data.nights.map((n: { price: number; appliedRule: string }) => [n.price, n.appliedRule])).toEqual([
      [150, "Prix API test"],
      [150, "Prix API test"],
    ]);
  });

  // ─── Boundary ──────────────────────────────────────────────────────────────

  test("/api/pricing : paramètres manquants, dates invalides, départ ≤ arrivée → 400", async ({ page }) => {
    for (const params of [
      undefined,
      { roomId: ctx.apiRoomId, from: "invalid", to: "invalid" },
      { roomId: ctx.apiRoomId, from: fd("2026-07-05"), to: fd("2026-07-01") },
    ]) {
      const response = await page.request.get("/api/pricing", params ? { params } : undefined);
      expect(response.status()).toBe(400);
    }
  });
});
