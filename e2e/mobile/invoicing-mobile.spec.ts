import { test, expect, type Page } from "@playwright/test";

/**
 * Paramètres → Documents légaux → Facturation dans l'admin installé sur téléphone : 360 px de
 * large, sans rechargement (jamais page.reload()). Lecture seule : rien n'est enregistré.
 * Référence : .scratch/facturation/issues/01-infos-vendeur-tva.md
 */

const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL ?? "admin@test.directloc";
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD ?? "password";

test.use({ viewport: { width: 360, height: 760 } });

async function login(page: Page) {
  await page.goto("/login");
  await page.fill('[name="email"]', ADMIN_EMAIL);
  await page.fill('[name="password"]', ADMIN_PASSWORD);
  await page.click('[type="submit"]');
  await expect(page).toHaveURL(/\/admin$/);
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("facturation sur téléphone (360 px) : champs atteignables, TVA conditionnelle, rien ne déborde", async ({ page }) => {
  test.setTimeout(60000);
  await login(page);
  await page.goto("/admin/parametres");
  await page.getByRole("tab", { name: "Documents légaux" }).click();
  await expect(page.getByTestId("invoicing-form")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // L'interrupteur se touche (zone ≥ 44 px) ; le régime s'ouvre et révèle les champs d'assujetti.
  const toggleBox = (await page.getByLabel("Facturer avec DirectLoc").locator("xpath=ancestor::label").boundingBox())!;
  expect(toggleBox.height).toBeGreaterThanOrEqual(44);
  await page.getByLabel("Régime de TVA").selectOption("assujetti");
  for (const label of ["N° de TVA intracommunautaire", "TVA de l'hébergement (%)", "Adresse du siège"]) {
    const field = page.getByLabel(label);
    await field.scrollIntoViewIfNeeded();
    const box = (await field.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
  await page.getByLabel("Régime de TVA").selectOption("franchise");
  await expect(page.getByTestId("invoicing-franchise-note")).toBeVisible();

  const submit = page.getByRole("button", { name: "Valider la facturation" });
  await submit.scrollIntoViewIfNeeded();
  const box = (await submit.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
