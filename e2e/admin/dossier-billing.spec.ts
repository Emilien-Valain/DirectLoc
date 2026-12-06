import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { deleteOrphanDossiers } from "../helpers/dossier";
import { sampleSnapshot } from "../helpers/invoice";

/**
 * Spécification : Tests de non-régression > Admin > Fiche Dossier : destinataire de la facture
 * Issue `.scratch/facturation/issues/02-acheteur-societe.md`.
 *
 * Données : Dossiers insérés en SQL (chambre de test, dates 2037 : l'admission n'est pas en jeu),
 * tous supprimés en afterEach.
 */

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; apiRoomId: string; rivalTenantId: string; rivalRoomId: string };

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const STAMP = Date.now().toString(36);
const EMAIL = `dossier-billing-${STAMP}@example.com`;

async function insertDossier(opts: { tenantId?: string; roomId?: string; status?: string; company?: string } = {}) {
  const tenantId = opts.tenantId ?? ctx.tenantId;
  const name = `Voyageur Facture ${STAMP}`;
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email, billing_company, billing_address)
     VALUES ($1, '2037-03-10', '2037-03-12', $2, $3, $4, $5) RETURNING id`,
    [tenantId, name, EMAIL, opts.company ?? null, opts.company ? "5 rue Pro, 69002 Lyon" : null],
  );
  const dossierId = rows[0].id as string;
  await pool.query(
    `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
     VALUES ($1, $2, $3, '2037-03-10', '2037-03-12', '200.00', $4, $5, $6, 2, 'manual')`,
    [tenantId, dossierId, opts.roomId ?? ctx.apiRoomId, opts.status ?? "confirmed", name, EMAIL],
  );
  return { dossierId, name };
}

const billingOf = async (dossierId: string) =>
  (await pool.query("SELECT billing_company, billing_address, billing_vat_number FROM dossiers WHERE id = $1", [dossierId])).rows[0];

async function cleanup() {
  await pool.query("DELETE FROM invoices WHERE dossier_id IN (SELECT id FROM dossiers WHERE guest_email = $1)", [EMAIL]);
  await pool.query("DELETE FROM bookings WHERE guest_email = $1", [EMAIL]);
  await pool.query("DELETE FROM dossiers WHERE guest_email = $1", [EMAIL]);
  await deleteOrphanDossiers(pool);
}

test.afterEach(cleanup);
test.afterAll(async () => {
  await cleanup();
  await pool.end();
});

/** Ouvre la fiche, attend l'hydratation puis déplie le panneau « destinataire de la facture ». */
async function openPanel(page: Page, dossierId: string) {
  await page.goto(`/admin/dossiers/${dossierId}`);
  await page.waitForLoadState("networkidle");
  const panel = page.getByTestId("dossier-billing");
  await panel.locator("summary").click();
  return panel;
}

test.describe("Admin — fiche Dossier : destinataire de la facture", () => {
  test("par défaut : facturé au nom du voyageur, panneau fermé", async ({ page }) => {
    const { dossierId, name } = await insertDossier();
    await page.goto(`/admin/dossiers/${dossierId}`);
    await expect(page.locator("[data-billing-to]")).toHaveText(name);
    await expect(page.locator("[data-billing-address]")).toHaveCount(0);
    await expect(page.getByTestId("dossier-billing")).not.toHaveAttribute("open", "");
  });

  test("cycle : passer en société, modifier, repasser en particulier", async ({ page }) => {
    const { dossierId, name } = await insertDossier();
    const panel = await openPanel(page, dossierId);
    await expect(panel.locator("[data-company-billing]")).toHaveCount(0);
    await panel.getByLabel("Facture au nom d'une société").check();
    await panel.getByLabel(/Raison sociale/).fill("Société Test SAS");
    await panel.getByLabel(/Adresse de la société/).fill("12 rue de la Paix\n75002 Paris");
    await panel.getByLabel(/N° de TVA/).fill("fr 12 345 678 901");
    await panel.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page).toHaveURL(/facturation=1/);
    await expect(page.locator("[data-billing-flash]")).toBeVisible();
    await expect(page.locator("[data-billing-to]")).toHaveText("Société Test SAS");
    await expect(page.locator("[data-billing-address]")).toContainText("75002 Paris");
    await expect(page.locator("[data-billing-vat]")).toHaveText("FR12345678901");
    expect(await billingOf(dossierId)).toEqual({
      billing_company: "Société Test SAS",
      billing_address: "12 rue de la Paix\n75002 Paris",
      billing_vat_number: "FR12345678901",
    });

    // Modification : le formulaire est prérempli, la TVA peut être vidée.
    const again = await openPanel(page, dossierId);
    await expect(again.getByLabel(/Raison sociale/)).toHaveValue("Société Test SAS");
    await again.getByLabel(/Raison sociale/).fill("Nouvelle Raison SARL");
    await again.getByLabel(/N° de TVA/).fill("");
    await again.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator("[data-billing-to]")).toHaveText("Nouvelle Raison SARL");
    await expect(page.locator("[data-billing-vat]")).toHaveCount(0);
    expect((await billingOf(dossierId)).billing_vat_number).toBeNull();

    // Case décochée : retour au nom du voyageur, colonnes remises à NULL.
    const last = await openPanel(page, dossierId);
    await last.getByLabel("Facture au nom d'une société").uncheck();
    await last.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator("[data-billing-to]")).toHaveText(name);
    expect(await billingOf(dossierId)).toEqual({ billing_company: null, billing_address: null, billing_vat_number: null });
  });

  test("société sans raison sociale ni adresse, TVA invalide, textes trop longs : refus lisibles, rien n'est écrit", async ({ page }) => {
    const { dossierId } = await insertDossier({ company: "Ancienne SA" });
    const panel = await openPanel(page, dossierId);
    await panel.locator("form").evaluate((f: HTMLFormElement) => (f.noValidate = true));
    await panel.getByLabel(/Raison sociale/).fill("   ");
    await panel.getByLabel(/Adresse de la société/).fill("");
    await panel.getByRole("button", { name: "Enregistrer" }).click();
    await expect(panel.getByRole("alert")).toContainText("Raison sociale obligatoire");
    await expect(panel.getByRole("alert")).toContainText("Adresse de facturation obligatoire");

    await panel.getByLabel(/Raison sociale/).fill("A");
    await panel.getByLabel(/Adresse de la société/).fill("B");
    await panel.getByLabel(/N° de TVA/).fill("n'importe quoi");
    await panel.getByRole("button", { name: "Enregistrer" }).click();
    await expect(panel.getByRole("alert")).toContainText("N° de TVA invalide");

    // Limites : 200 / 500 caractères acceptés, 201 / 501 refusés (maxlength du navigateur contourné).
    const setRaw = (label: RegExp, value: string) =>
      panel.getByLabel(label).evaluate((el: HTMLInputElement, v) => {
        el.removeAttribute("maxlength");
        el.value = v;
      }, value);
    await panel.getByLabel(/N° de TVA/).fill("");
    await setRaw(/Raison sociale/, "S".repeat(201));
    await setRaw(/Adresse de la société/, "A".repeat(501));
    await panel.getByRole("button", { name: "Enregistrer" }).click();
    await expect(panel.getByRole("alert")).toContainText("Raison sociale trop longue");
    await expect(panel.getByRole("alert")).toContainText("Adresse de facturation trop longue");

    expect(await billingOf(dossierId)).toEqual({
      billing_company: "Ancienne SA",
      billing_address: "5 rue Pro, 69002 Lyon",
      billing_vat_number: null,
    });

    await setRaw(/Raison sociale/, "S".repeat(200));
    await setRaw(/Adresse de la société/, "A".repeat(500));
    await panel.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page).toHaveURL(/facturation=1/);
    const row = await billingOf(dossierId);
    expect([row.billing_company.length, row.billing_address.length]).toEqual([200, 500]);
  });

  test("XSS : raison sociale et adresse affichées échappées, aucun dialog", async ({ page }) => {
    const dialogs: string[] = [];
    page.on("dialog", (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    const { dossierId } = await insertDossier();
    const panel = await openPanel(page, dossierId);
    await panel.getByLabel("Facture au nom d'une société").check();
    await panel.getByLabel(/Raison sociale/).fill("<script>alert(1)</script>");
    await panel.getByLabel(/Adresse de la société/).fill("<img src=x onerror=alert(2)>");
    await panel.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator("[data-billing-to]")).toHaveText("<script>alert(1)</script>");
    await expect(page.locator("[data-billing-address]")).toHaveText("<img src=x onerror=alert(2)>");
    await expect(page.locator("[data-billing-address] img")).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });

  test("Dossier annulé : le destinataire reste modifiable (la facture peut encore être émise)", async ({ page }) => {
    const { dossierId } = await insertDossier({ status: "cancelled" });
    const panel = await openPanel(page, dossierId);
    await panel.getByLabel("Facture au nom d'une société").check();
    await panel.getByLabel(/Raison sociale/).fill("Après Annulation SA");
    await panel.getByLabel(/Adresse de la société/).fill("1 rue X");
    await panel.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator("[data-billing-to]")).toHaveText("Après Annulation SA");
  });

  test("Dossier inexistant, id invalide ou d'un autre tenant : 404, jamais 500, rien ne fuit", async ({ page }) => {
    const rival = await insertDossier({ tenantId: ctx.rivalTenantId, roomId: ctx.rivalRoomId, company: "Secret Rival SA" });
    for (const id of ["00000000-0000-4000-8000-000000000000", "pas-un-uuid", rival.dossierId]) {
      const res = await page.goto(`/admin/dossiers/${id}`);
      expect(res?.status(), id).toBe(404);
      await expect(page.locator("body")).not.toContainText("Secret Rival SA");
    }
    expect((await billingOf(rival.dossierId)).billing_company).toBe("Secret Rival SA");
  });

  // Issue 03 : une fois la facture émise, le destinataire est verrouillé (lecture seule ; l'action
  // elle-même refuse, cf. `e2e/unit/invoice-issue.spec.ts` → « destinataire verrouillé »).
  test("après émission de la facture : formulaire remplacé par « Facture émise », destinataire affiché tel quel", async ({ page }) => {
    const { dossierId } = await insertDossier({ company: "Figée SA" });
    await pool.query(
      `INSERT INTO invoices (tenant_id, dossier_id, kind, number, seq, snapshot)
       VALUES ($1, $2, 'invoice', $3, 1, $4)`,
      [ctx.tenantId, dossierId, `F-2099-B${STAMP}`, JSON.stringify(sampleSnapshot())],
    );
    await page.goto(`/admin/dossiers/${dossierId}`);
    await expect(page.locator("[data-billing-locked]")).toContainText("Facture émise");
    await expect(page.getByTestId("dossier-billing")).toHaveCount(0);
    await expect(page.getByLabel("Facture au nom d'une société")).toHaveCount(0);
    await expect(page.locator("[data-billing-to]")).toHaveText("Figée SA");
  });
});
