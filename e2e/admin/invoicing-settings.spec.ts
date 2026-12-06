import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { test, expect, type Page } from "@playwright/test";
import { fillAdminGuestName } from "../helpers/guest";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { SAVED_BOOKING_URL } from "../helpers/confirm";

/**
 * Spécification : Tests de non-régression > Admin > Facturation : infos vendeur et TVA
 * Référence : .scratch/facturation/issues/01-infos-vendeur-tva.md
 *
 * Paramètres → Documents légaux → Facturation sur `test-tenant`, taux de TVA des Options et
 * des Frais, copie du taux sur les lignes de réservation, carte du tableau de bord.
 * Les colonnes du tenant sont sauvegardées avant et restaurées après.
 */

const ctx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8")) as {
  tenantId: string;
  apiRoomId: string;
  rivalTenantId: string;
};

const COLUMNS = [
  "legal_name",
  "siret",
  "legal_address",
  "vat_regime",
  "vat_number",
  "invoicing_enabled",
  "accommodation_vat_rate",
] as const;
const RUN_ID = Date.now().toString(36).slice(-6);
const TAG = `inv${RUN_ID}`;
const DOMAIN = "invoicing.example";
const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
let saved: Record<string, unknown>;

async function row(tenantId = ctx.tenantId) {
  const { rows } = await pool.query(`SELECT ${COLUMNS.join(", ")} FROM tenants WHERE id = $1`, [tenantId]);
  return rows[0] as Record<(typeof COLUMNS)[number], string | boolean | null>;
}

async function setSeller(o: Partial<Record<(typeof COLUMNS)[number], unknown>> = {}) {
  const v = {
    legal_name: "Mas Test SARL",
    siret: "12345678900012",
    legal_address: "1 rue des Oliviers\n84220 Gordes",
    vat_regime: "franchise",
    vat_number: null,
    invoicing_enabled: true,
    accommodation_vat_rate: "10",
    ...o,
  };
  await pool.query(
    `UPDATE tenants SET ${COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`,
    [ctx.tenantId, ...COLUMNS.map((c) => v[c])],
  );
}

async function cleanup() {
  await pool.query("DELETE FROM bookings WHERE guest_email LIKE $1", [`%@${DOMAIN}`]);
  await pool.query("DELETE FROM fees WHERE label LIKE $1", [`%${TAG}%`]);
  await pool.query("DELETE FROM extras WHERE label LIKE $1", [`%${TAG}%`]);
  await pool.query("UPDATE tenants SET config = config - 'touristTax' WHERE id = $1", [ctx.tenantId]);
  await deleteOrphanDossiers(pool);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  saved = await row();
  await cleanup();
});
test.afterAll(async () => {
  await cleanup();
  await pool.query(
    `UPDATE tenants SET ${COLUMNS.map((c, i) => `${c} = $${i + 2}`).join(", ")} WHERE id = $1`,
    [ctx.tenantId, ...COLUMNS.map((c) => saved[c])],
  );
  await pool.end();
});
test.afterEach(async () => {
  // Les Frais du catalogue s'appliquent à toute réservation : aucun ne doit survivre à son test.
  await pool.query("DELETE FROM fees WHERE label LIKE $1", [`%${TAG}%`]);
  await pool.query("DELETE FROM extras WHERE label LIKE $1", [`%${TAG}%`]);
});
test.beforeEach(async () => {
  await setSeller({ legal_name: null, siret: null, legal_address: null, vat_regime: null });
});

async function openTab(page: Page) {
  await page.goto("/admin/parametres?tab=documents");
  await expect(page.getByTestId("invoicing-form")).toBeVisible();
  await page.waitForLoadState("networkidle");
}

const submit = (page: Page) => page.getByRole("button", { name: "Valider la facturation" });
const settingsSection = (page: Page, title: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

test.describe("Admin — Facturation : infos vendeur", () => {
  test("franchise : adresse + régime enregistrés, mention 293 B, ni n° de TVA ni taux", async ({ page }) => {
    await openTab(page);
    await expect(page.getByTestId("invoicing-missing")).toContainText("raison sociale, SIRET, adresse du siège, régime de TVA");
    await page.getByLabel("Adresse du siège").fill("12 rue des Lilas\n13100 Aix-en-Provence");
    await page.getByLabel("Régime de TVA").selectOption("franchise");
    await expect(page.getByTestId("invoicing-franchise-note")).toContainText("TVA non applicable, art. 293 B du CGI");
    await expect(page.getByLabel("N° de TVA intracommunautaire")).toHaveCount(0);
    await expect(page.getByLabel("TVA de l'hébergement (%)")).toHaveCount(0);
    await submit(page).click();
    await expect(page.getByText("Facturation enregistrée.")).toBeVisible();
    const r = await row();
    expect(r.legal_address).toBe("12 rue des Lilas\n13100 Aix-en-Provence");
    expect(r.vat_regime).toBe("franchise");
    expect(r.vat_number).toBeNull();
    expect(r.invoicing_enabled).toBe(true);
    // Raison sociale et SIRET se saisissent plus bas : ils restent réclamés.
    await expect(page.getByTestId("invoicing-missing")).toContainText("raison sociale, SIRET");
  });

  test("assujetti : n° de TVA normalisé, taux d'hébergement, puis retour en franchise efface le n°", async ({ page }) => {
    await openTab(page);
    await page.getByLabel("Régime de TVA").selectOption("assujetti");
    await expect(page.getByTestId("invoicing-missing")).toContainText("n° de TVA intracommunautaire");
    await page.getByLabel("N° de TVA intracommunautaire").fill("fr 12 345 678 901");
    await page.getByLabel("TVA de l'hébergement (%)").fill("5,5");
    await submit(page).click();
    await expect(page.getByText("Facturation enregistrée.")).toBeVisible();
    let r = await row();
    expect(r.vat_regime).toBe("assujetti");
    expect(r.vat_number).toBe("FR12345678901");
    expect(Number(r.accommodation_vat_rate)).toBe(5.5);

    await page.getByLabel("Régime de TVA").selectOption("franchise");
    await submit(page).click();
    await expect(page.getByText("Facturation enregistrée.")).toBeVisible();
    r = await row();
    expect(r.vat_regime).toBe("franchise");
    expect(r.vat_number).toBeNull();
    expect(Number(r.accommodation_vat_rate)).toBe(5.5);
  });

  for (const rate of ["0", "5,5", "20", "100"]) {
    test(`taux d'hébergement ${rate} % accepté`, async ({ page }) => {
      await openTab(page);
      await page.getByLabel("Régime de TVA").selectOption("assujetti");
      await page.getByLabel("N° de TVA intracommunautaire").fill("FR12345678901");
      await page.getByLabel("TVA de l'hébergement (%)").fill(rate);
      await submit(page).click();
      await expect(page.getByText("Facturation enregistrée.")).toBeVisible();
      expect(Number((await row()).accommodation_vat_rate)).toBe(parseFloat(rate.replace(",", ".")));
    });
  }

  for (const bad of ["-1", "101", "abc", "5,555"]) {
    test(`taux d'hébergement « ${bad} » refusé, rien enregistré`, async ({ page }) => {
      await openTab(page);
      await page.getByLabel("Régime de TVA").selectOption("assujetti");
      await page.getByLabel("TVA de l'hébergement (%)").fill(bad);
      await submit(page).click();
      await expect(page.getByLabel("TVA de l'hébergement (%)")).toHaveAttribute("aria-invalid", "true");
      const r = await row();
      expect(r.vat_regime).toBeNull();
      expect(Number(r.accommodation_vat_rate)).toBe(10);
    });
  }

  test("n° de TVA invalide refusé ; adresse de 501 caractères refusée", async ({ page }) => {
    await openTab(page);
    await page.getByLabel("Régime de TVA").selectOption("assujetti");
    await page.getByLabel("N° de TVA intracommunautaire").fill("<script>");
    await submit(page).click();
    await expect(page.getByLabel("N° de TVA intracommunautaire")).toHaveAttribute("aria-invalid", "true");
    expect((await row()).vat_regime).toBeNull();

    await page.getByLabel("N° de TVA intracommunautaire").fill("FR12345678901");
    const address = page.getByLabel("Adresse du siège");
    await address.evaluate((el: HTMLTextAreaElement) => el.removeAttribute("maxlength"));
    await address.fill("x".repeat(501));
    await submit(page).click();
    await expect(address).toHaveAttribute("aria-invalid", "true");
    expect((await row()).legal_address).toBeNull();
  });

  test("assujetti sans n° de TVA : enregistré (brouillon), mais toujours réclamé", async ({ page }) => {
    await openTab(page);
    await page.getByLabel("Régime de TVA").selectOption("assujetti");
    await submit(page).click();
    await expect(page.getByText("Facturation enregistrée.")).toBeVisible();
    expect((await row()).vat_regime).toBe("assujetti");
    await expect(page.getByTestId("invoicing-missing")).toContainText("n° de TVA intracommunautaire");
  });

  test("XSS dans l'adresse : stockée telle quelle, rendue échappée, aucun dialog", async ({ page }) => {
    let dialog = false;
    page.on("dialog", (d) => {
      dialog = true;
      void d.dismiss();
    });
    const xss = "<script>alert(1)</script><img src=x onerror=alert(2)>";
    await openTab(page);
    await page.getByLabel("Adresse du siège").fill(xss);
    await page.getByLabel("Régime de TVA").selectOption("franchise");
    await submit(page).click();
    await expect(page.getByText("Facturation enregistrée.")).toBeVisible();
    expect((await row()).legal_address).toBe(xss);
    await openTab(page);
    await expect(page.getByLabel("Adresse du siège")).toHaveValue(xss);
    await expect(page.locator("img[src='x']")).toHaveCount(0);
    expect(dialog).toBe(false);
  });

  test("isolation : l'enregistrement ne touche que le tenant connecté", async ({ page }) => {
    const before = await row(ctx.rivalTenantId);
    await openTab(page);
    await page.getByLabel("Adresse du siège").fill("Adresse isolation");
    await page.getByLabel("Régime de TVA").selectOption("franchise");
    await submit(page).click();
    await expect(page.getByText("Facturation enregistrée.")).toBeVisible();
    expect(await row(ctx.rivalTenantId)).toEqual(before);
  });

  test("sans session : /admin/parametres redirige vers /login", async ({ browser }) => {
    const anon = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await anon.newPage();
    await page.goto("/admin/parametres?tab=documents");
    await expect(page).toHaveURL(/\/login/);
    await anon.close();
  });
});

test.describe("Admin — Facturation : carte du tableau de bord", () => {
  const nudge = (page: Page) => page.locator("[data-invoicing-nudge]");

  test("affichée quand des infos manquent, avec le détail et le lien", async ({ page }) => {
    await page.goto("/admin");
    await expect(nudge(page)).toBeVisible();
    await expect(nudge(page)).toContainText("Complétez vos infos de facturation");
    await expect(nudge(page)).toContainText("raison sociale, SIRET, adresse du siège, régime de TVA");
    await nudge(page).getByRole("link", { name: /Compléter/ }).click();
    await expect(page).toHaveURL(/tab=documents/);
  });

  test("cachée quand tout est complet (franchise sans n° de TVA)", async ({ page }) => {
    await setSeller();
    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(nudge(page)).toHaveCount(0);
  });

  test("assujetti sans n° : affichée ; avec n° : cachée", async ({ page }) => {
    await setSeller({ vat_regime: "assujetti" });
    await page.goto("/admin");
    await expect(nudge(page)).toContainText("n° de TVA intracommunautaire");
    await setSeller({ vat_regime: "assujetti", vat_number: "FR12345678901" });
    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(nudge(page)).toHaveCount(0);
  });

  test("cachée quand la facturation DirectLoc est désactivée, même incomplet", async ({ page }) => {
    await setSeller({ legal_name: null, invoicing_enabled: false });
    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(nudge(page)).toHaveCount(0);
  });

  test("l'interrupteur désactive puis réactive, et la carte suit", async ({ page }) => {
    await openTab(page);
    const toggle = page.getByLabel("Facturer avec DirectLoc");
    await expect(toggle).toBeChecked();
    await expect(page.getByTestId("invoicing-missing")).toBeVisible();
    await toggle.uncheck();
    await expect(page.getByTestId("invoicing-missing")).toHaveCount(0);
    await submit(page).click();
    await expect(page.getByText("Facturation enregistrée.")).toBeVisible();
    expect((await row()).invoicing_enabled).toBe(false);
    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(nudge(page)).toHaveCount(0);

    await openTab(page);
    await page.getByLabel("Facturer avec DirectLoc").check();
    await submit(page).click();
    await expect(page.getByText("Facturation enregistrée.")).toBeVisible();
    expect((await row()).invoicing_enabled).toBe(true);
    await page.goto("/admin");
    await expect(nudge(page)).toBeVisible();
  });
});

test.describe("Admin — Facturation : taux de TVA des Options et des Frais", () => {
  const feeRow = (page: Page, label: string) => page.locator(`[data-testid="fee-row"][data-fee-label="${label}"]`);
  const extraRow = (page: Page, label: string) => page.locator(`[data-testid="extra-row"][data-extra-label="${label}"]`);
  const openCatalog = async (page: Page) => {
    await page.goto("/admin/parametres?tab=etablissement");
    await expect(page.getByRole("heading", { name: "Frais", exact: true })).toBeVisible();
  };
  const vatOf = async (table: "fees" | "extras", label: string) =>
    Number((await pool.query(`SELECT vat_rate FROM ${table} WHERE label = $1`, [label])).rows[0].vat_rate);

  test("franchise : champ TVA absent des formulaires ; un Frais créé reçoit 10 % par défaut", async ({ page }) => {
    await setSeller();
    await openCatalog(page);
    const label = `Ménage ${TAG}`;
    await settingsSection(page, "Frais").getByRole("button", { name: "Ajouter", exact: true }).click();
    const form = page.getByTestId("fee-form");
    await expect(form.locator('[name="vatRate"]')).toHaveCount(0);
    await form.locator('[name="label"]').fill(label);
    await form.locator('[name="price"]').fill("40");
    await form.getByRole("button", { name: "Ajouter le frais" }).click();
    await expect(feeRow(page, label)).toContainText("40 € par séjour");
    await expect(feeRow(page, label)).not.toContainText("TVA");
    expect(await vatOf("fees", label)).toBe(10);
  });

  test("assujetti : taux par Frais et par Option (0 / 5,5 / 20), affichés ; invalides refusés", async ({ page }) => {
    await setSeller({ vat_regime: "assujetti", vat_number: "FR12345678901" });
    await openCatalog(page);

    const fee = `Parking ${TAG}`;
    await settingsSection(page, "Frais").getByRole("button", { name: "Ajouter", exact: true }).click();
    let form = page.getByTestId("fee-form");
    await expect(form.locator('[name="vatRate"]')).toHaveValue("10");
    await form.locator('[name="label"]').fill(fee);
    await form.locator('[name="price"]').fill("8");
    await form.locator('[name="vatRate"]').fill("20");
    await form.getByRole("button", { name: "Ajouter le frais" }).click();
    await expect(feeRow(page, fee)).toContainText("TVA 20 %");
    expect(await vatOf("fees", fee)).toBe(20);

    // Valeurs invalides : refusées, le taux en base ne bouge pas.
    for (const bad of ["-1", "101", "abc"]) {
      await feeRow(page, fee).getByRole("button", { name: "Modifier" }).click();
      form = page.getByTestId("fee-form");
      await form.evaluate((f: HTMLFormElement) => (f.noValidate = true));
      await form.locator('[name="vatRate"]').fill(bad);
      await form.getByRole("button", { name: "Enregistrer le frais" }).click();
      await expect(form.locator('[name="vatRate"]')).toHaveAttribute("aria-invalid", "true");
      expect(await vatOf("fees", fee)).toBe(20);
      await form.getByRole("button", { name: "Annuler" }).click();
    }

    const extra = `Petit-déj ${TAG}`;
    await settingsSection(page, "Options").getByRole("button", { name: "Ajouter", exact: true }).click();
    form = page.getByTestId("extra-form");
    await form.locator('[name="label"]').fill(extra);
    await form.locator('[name="price"]').fill("12");
    await form.locator('[name="vatRate"]').fill("5,5");
    await form.getByRole("button", { name: "Ajouter l'option" }).click();
    await expect(extraRow(page, extra)).toContainText("TVA 5,5 %");
    expect(await vatOf("extras", extra)).toBe(5.5);

    // Limite : 0 % accepté.
    await extraRow(page, extra).getByRole("button", { name: "Modifier" }).click();
    await page.getByTestId("extra-form").locator('[name="vatRate"]').fill("0");
    await page.getByRole("button", { name: "Enregistrer l'option" }).click();
    await expect(extraRow(page, extra)).toContainText("TVA 0 %");
    expect(await vatOf("extras", extra)).toBe(0);
  });

  test("modifier un Frais en franchise garde son taux (champ non envoyé)", async ({ page }) => {
    const label = `Gardé ${TAG}`;
    await pool.query(`INSERT INTO fees (tenant_id, label, price, unit, vat_rate) VALUES ($1, $2, '10', 'per_stay', '20')`, [ctx.tenantId, label]);
    await setSeller();
    await openCatalog(page);
    await feeRow(page, label).getByRole("button", { name: "Modifier" }).click();
    await page.getByTestId("fee-form").locator('[name="price"]').fill("12");
    await page.getByRole("button", { name: "Enregistrer le frais" }).click();
    await expect(feeRow(page, label)).toContainText("12 € par séjour");
    expect(await vatOf("fees", label)).toBe(20);
  });

  test("XSS dans le taux : refusé, rien d'exécuté", async ({ page }) => {
    let dialog = false;
    page.on("dialog", (d) => {
      dialog = true;
      void d.dismiss();
    });
    await setSeller({ vat_regime: "assujetti", vat_number: "FR12345678901" });
    await openCatalog(page);
    await settingsSection(page, "Frais").getByRole("button", { name: "Ajouter", exact: true }).click();
    const form = page.getByTestId("fee-form");
    await form.locator('[name="label"]').fill(`XSS ${TAG}`);
    await form.locator('[name="price"]').fill("1");
    await form.locator('[name="vatRate"]').fill("<script>alert(1)</script>");
    await form.getByRole("button", { name: "Ajouter le frais" }).click();
    await expect(form.locator('[name="vatRate"]')).toHaveAttribute("aria-invalid", "true");
    expect((await pool.query("SELECT 1 FROM fees WHERE label = $1", [`XSS ${TAG}`])).rowCount).toBe(0);
    expect(dialog).toBe(false);
  });

  test("réservation : le taux du Frais est copié sur la ligne (instantané) ; la taxe de séjour n'en a pas", async ({ page }) => {
    const fee = `Ménage ${TAG}`;
    const extra = `Linge ${TAG}`;
    await pool.query(`INSERT INTO fees (tenant_id, label, price, unit, vat_rate) VALUES ($1, $2, '40', 'per_stay', '20')`, [ctx.tenantId, fee]);
    await pool.query(`INSERT INTO extras (tenant_id, label, price, unit, vat_rate) VALUES ($1, $2, '5', 'per_stay', '5.5')`, [ctx.tenantId, extra]);
    await pool.query(
      `UPDATE tenants SET config = config || jsonb_build_object('touristTax', $2::jsonb) WHERE id = $1`,
      [ctx.tenantId, JSON.stringify({ mode: "fixed", amount: 1 })],
    );
    const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().split("T")[0];

    await page.goto("/admin/reservations/new");
    await page.locator('select[name="roomId"]').selectOption(ctx.apiRoomId);
    await fillAdminGuestName(page, `Facture ${RUN_ID}`);
    await page.fill('[name="guestEmail"]', `${RUN_ID}@${DOMAIN}`);
    await page.fill('[name="guestCount"]', "1");
    await page.locator('[name="checkIn"]').fill(day(1300));
    await page.locator('[name="checkOut"]').fill(day(1302));
    await page.getByLabel(new RegExp(`Linge ${TAG}`)).check();
    await page.click('[type="submit"]');
    await expect(page).toHaveURL(SAVED_BOOKING_URL);
    const id = page.url().match(/reservations\/([0-9a-f-]{36})/)![1];

    const read = async () =>
      (await pool.query("SELECT kind, label, vat_rate FROM booking_lines WHERE booking_id = $1 ORDER BY kind", [id])).rows as {
        kind: string;
        label: string;
        vat_rate: string | null;
      }[];
    const lines = await read();
    expect(lines.map((l) => [l.kind, l.vat_rate === null ? null : Number(l.vat_rate)])).toEqual([
      ["extra", 5.5],
      ["fee", 20],
      ["tax", null],
    ]);

    // Le catalogue change ensuite : la réservation garde le taux de son jour.
    await pool.query("UPDATE fees SET vat_rate = '0' WHERE label = $1", [fee]);
    await pool.query("UPDATE extras SET vat_rate = '0' WHERE label = $1", [extra]);
    expect((await read()).map((l) => (l.vat_rate === null ? null : Number(l.vat_rate)))).toEqual([5.5, 20, null]);
  });
});
