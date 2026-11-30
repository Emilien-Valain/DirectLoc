import { test, expect, type Page } from "@playwright/test";

/**
 * Spécification : Tests de non-régression > Admin > Galerie d'illustration
 *
 * Source de vérité : `Tests de non-régression.md` — section Admin / Galerie
 *
 * Couvre :
 *   - upload + suppression de photos (0 à 6, la page d'accueil s'adapte)
 *   - persistance des légendes
 *   - rendu adaptatif sur la homepage (0, 1, 2, 6 photos)
 *   - rejet d'un mime non supporté
 *   - sans session : POST et DELETE → 401/302
 */

const RUN_ID = `R${Date.now().toString(36).slice(-6)}`;

// Petite image PNG valide (1×1 px transparent) — utilisée pour tous les uploads.
// Suffisant pour franchir la validation sharp/mime sans alourdir le repo.
const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const tinyPng = () => Buffer.from(TINY_PNG_B64, "base64");

async function clearAllPhotos(page: Page) {
  await page.goto("/admin/parametres?tab=content");
  await page.waitForLoadState("networkidle");
  // Supprime toutes les vignettes en cliquant sur la croix de chacune
  while (true) {
    const items = page.getByTestId("gallery-photo-item");
    const before = await items.count();
    if (before === 0) break;
    const btn = items.first().getByRole("button", { name: /Supprimer la photo/i });
    await btn.click({ force: true });
    await expect(items).toHaveCount(before - 1);
  }
}

async function uploadPhotos(page: Page, n: number) {
  const input = page.getByTestId("gallery-photo-input");
  const files = Array.from({ length: n }).map((_, i) => ({
    name: `gallery-${RUN_ID}-${i}.png`,
    mimeType: "image/png",
    buffer: tinyPng(),
  }));
  // Le POST passe par sharp + revalidatePath — sur dev server à froid ça peut
  // dépasser largement les 15s. On attend la réponse explicitement avant de
  // poller le DOM, plutôt que de courir contre un timeout fixe.
  const responsePromise = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/admin/gallery-photos") &&
      r.request().method() === "POST",
    { timeout: 30_000 },
  );
  await input.setInputFiles(files);
  const res = await responsePromise;
  if (!res.ok()) {
    throw new Error(
      `Upload galerie a échoué : ${res.status()} ${await res.text()}`,
    );
  }
  await expect
    .poll(async () => page.getByTestId("gallery-photo-item").count(), {
      timeout: 5_000,
    })
    .toBe(n);
}

test.describe("Admin — Galerie d'illustration", () => {
  test.beforeEach(async ({ page }) => {
    await clearAllPhotos(page);
  });

  test.afterEach(async ({ page }) => {
    await clearAllPhotos(page);
  });

  // ─── Happy path ─────────────────────────────────────────────────────────────

  test("upload puis suppression : la homepage suit (2 → 1 → 0 photo, section absente à 0)", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Galerie d'illustration", level: 2 }),
    ).toBeVisible();
    await uploadPhotos(page, 2);

    const gallery = page.getByTestId("home-gallery");
    for (const remaining of [2, 1, 0]) {
      if (remaining < 2) {
        await page.goto("/admin/parametres?tab=content");
        await page.waitForLoadState("networkidle");
        await page
          .getByTestId("gallery-photo-item")
          .first()
          .getByRole("button", { name: /Supprimer la photo/i })
          .click({ force: true });
        await expect.poll(async () => page.getByTestId("gallery-photo-item").count()).toBe(remaining);
      }
      await page.goto("/");
      if (remaining === 0) {
        await expect(gallery).toHaveCount(0);
      } else {
        await expect(gallery).toBeVisible();
        await expect(gallery).toHaveAttribute("data-count", String(remaining));
        await expect(gallery.locator("img")).toHaveCount(remaining);
      }
    }
  });

  test("légende : persistée et affichée sur la homepage ; au-delà de 80 caractères, tronquée côté serveur", async ({ page }) => {
    const caption = `Façade ${RUN_ID}`;
    await uploadPhotos(page, 1);

    // La sauvegarde est débouncée — on attend que le PUT parte.
    await page.getByLabel("Description de la photo 1").fill(caption);
    await page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/admin/gallery-photos") &&
        r.request().method() === "PUT" &&
        r.ok(),
      { timeout: 5000 },
    );

    // Persistance après reload
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.getByLabel("Description de la photo 1")).toHaveValue(caption);

    // Visible sur la homepage
    await page.goto("/");
    await expect(page.getByText(caption)).toBeVisible();

    // Limite : 120 caractères saisis, 80 au plus gardés.
    await page.goto("/admin/parametres?tab=content");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Description de la photo 1").fill("A".repeat(120));
    await page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/admin/gallery-photos") &&
        r.request().method() === "PUT" &&
        r.ok(),
      { timeout: 5000 },
    );
    await page.reload();
    await page.waitForLoadState("networkidle");
    const persisted = await page.getByLabel("Description de la photo 1").inputValue();
    expect(persisted.length).toBeLessThanOrEqual(80);
  });

  // ─── Cas limites ────────────────────────────────────────────────────────────

  test("6 photos (max) : grille 3×2 sur la homepage, l'upload disparaît, l'API refuse la 7e", async ({ page }) => {
    await uploadPhotos(page, 6);
    // Le dropzone d'upload n'est plus rendu quand on est au max
    await expect(page.getByTestId("gallery-photo-input")).toHaveCount(0);

    // Tentative directe via l'API (mime ok mais quota dépassé)
    const res = await page.request.post("/api/admin/gallery-photos", {
      multipart: {
        photos: { name: "extra.png", mimeType: "image/png", buffer: tinyPng() },
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/Maximum 6/i);

    await page.goto("/");
    const gallery = page.getByTestId("home-gallery");
    await expect(gallery).toBeVisible();
    await expect(gallery).toHaveAttribute("data-count", "6");
    await expect(gallery.locator("img")).toHaveCount(6);
  });

  // ─── Sécurité ───────────────────────────────────────────────────────────────

  test("XSS dans une légende → texte affiché échappé, pas de dialog", async ({ page }) => {
    const xss = `<script>alert("g-${RUN_ID}")</script>`;
    let fired = false;
    page.on("dialog", async (dialog) => {
      fired = true;
      await dialog.dismiss();
    });

    await uploadPhotos(page, 1);
    await page.getByLabel("Description de la photo 1").fill(xss);
    await page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/admin/gallery-photos") &&
        r.request().method() === "PUT" &&
        r.ok(),
      { timeout: 5000 },
    );

    await page.goto("/");
    // Le texte doit être affiché tel quel (échappé) sur la homepage
    await expect(page.getByText(xss)).toBeVisible();
    await expect(page.locator("script", { hasText: `g-${RUN_ID}` })).toHaveCount(0);
    expect(fired).toBe(false);
  });

  test("mime non supporté est rejeté", async ({ page }) => {
    await page.goto("/admin/parametres?tab=content");
    await page.waitForLoadState("networkidle");

    const res = await page.request.post("/api/admin/gallery-photos", {
      multipart: {
        photos: {
          name: "fake.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("not an image"),
        },
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/Type non supporté/i);
  });
});

// ─── Tests sans authentification (contexte isolé) ───────────────────────────

test.describe("Admin — Galerie (sans session)", () => {
  test("POST et DELETE /api/admin/gallery-photos sans session → 401/302", async ({ browser }) => {
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    try {
      for (const res of [
        await context.request.post("/api/admin/gallery-photos", {
          multipart: {
            photos: { name: "x.png", mimeType: "image/png", buffer: tinyPng() },
          },
        }),
        await context.request.delete("/api/admin/gallery-photos", {
          data: { photoId: "00000000-0000-0000-0000-000000000000" },
        }),
      ]) {
        expect([401, 302, 307]).toContain(res.status());
      }
    } finally {
      await context.close();
    }
  });
});
