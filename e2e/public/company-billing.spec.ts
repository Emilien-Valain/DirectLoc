import { Pool } from "pg";
import { test, expect, type Page } from "@playwright/test";
import { fd } from "../helpers/dates";
import { fillGuestContact } from "../helpers/guest";
import { startFakeStripe, type FakeStripe } from "../helpers/fake-stripe";

/**
 * Spécification : Tests de non-régression > Public > Facture au nom d'une société
 * (PRD Facturation, issue 02). Case facultative du formulaire de réservation (une chambre
 * et plusieurs chambres) : raison sociale + adresse requises si cochée, n° de TVA facultatif.
 *
 * Tenant dédié (id fixe : le proxy garde le tenant 5 min en cache par host), supprimé à la fin.
 */

const TENANT_ID = "d0551e00-0000-4000-8000-0000000000e2";
const SLUG = "societe-tenant";
const SITE = `http://${SLUG}.localhost:3001`;
const ACCOUNT = "acct_test_e2e_societe";

const CHECK_IN = fd("2026-09-14");
const CHECK_OUT = fd("2026-09-16");

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
let stripe: FakeStripe;
let grange = "";
let fournil = "";

async function purgeData() {
  await pool.query("DELETE FROM payments WHERE tenant_id = $1", [TENANT_ID]);
  await pool.query("DELETE FROM bookings WHERE tenant_id = $1", [TENANT_ID]);
  await pool.query("DELETE FROM dossiers WHERE tenant_id = $1", [TENANT_ID]);
}

async function purgeAll() {
  await purgeData();
  await pool.query("DELETE FROM rooms WHERE tenant_id = $1", [TENANT_ID]);
  await pool.query("DELETE FROM properties WHERE tenant_id = $1", [TENANT_ID]);
  await pool.query("DELETE FROM tenants WHERE id = $1", [TENANT_ID]);
}

test.beforeAll(async () => {
  await purgeAll();
  await pool.query(`INSERT INTO tenants (id, name, slug, stripe_account_id) VALUES ($1, 'Gîtes de la Société', $2, $3)`, [
    TENANT_ID,
    SLUG,
    ACCOUNT,
  ]);
  const { rows: [prop] } = await pool.query("INSERT INTO properties (tenant_id, name) VALUES ($1, 'Gîtes') RETURNING id", [TENANT_ID]);
  const room = async (name: string, slug: string, capacity: number, price: string) =>
    (
      await pool.query(
        `INSERT INTO rooms (tenant_id, property_id, name, slug, price_per_night, capacity) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [TENANT_ID, prop.id, name, slug, price, capacity],
      )
    ).rows[0].id as string;
  grange = await room("La Grange", "societe-grange", 4, "100.00");
  fournil = await room("Le Fournil", "societe-fournil", 3, "80.00");
  stripe = await startFakeStripe();
});

test.afterAll(async () => {
  await stripe?.close();
  await purgeAll();
  await pool.end();
});

test.afterEach(async () => {
  await purgeData();
  stripe.sessions.length = 0;
});

// Le formulaire est limité à 5 envois / 10 min par IP : une IP par test.
test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({
    "x-forwarded-for": `10.15.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}`,
  });
});

const groupUrl = () =>
  `${SITE}/reserver/chambres?${new URLSearchParams({ checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: "5", minors: "0", rooms: `${grange},${fournil}` })}`;

async function openGroup(page: Page) {
  await page.goto(groupUrl());
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("dossier-room")).toHaveCount(2);
}

async function openSingle(page: Page) {
  await page.goto(`${SITE}/reserver/${grange}`);
  await page.waitForLoadState("networkidle");
  // Avant hydratation, React écrase la saisie par l'état initial : on réessaie jusqu'à ce qu'elle tienne.
  await expect(async () => {
    await page.fill("#checkIn", CHECK_IN);
    await page.fill("#checkOut", CHECK_OUT);
    await expect(page.locator('[name="checkIn"]')).toHaveValue(CHECK_IN, { timeout: 500 });
    await expect(page.locator('[name="checkOut"]')).toHaveValue(CHECK_OUT, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await expect(page.getByText("Disponible", { exact: true })).toBeVisible({ timeout: 8000 });
}

const companyCheckbox = (page: Page) => page.getByLabel("Facture au nom d'une société");

/** Contourne la validation HTML (required, minlength) pour atteindre les contrôles du serveur. */
const skipBrowserValidation = (page: Page) =>
  page.locator("form").first().evaluate((f: HTMLFormElement) => (f.noValidate = true));

async function dossiersOf(email: string) {
  const { rows } = await pool.query(
    "SELECT billing_company, billing_address, billing_vat_number FROM dossiers WHERE tenant_id = $1 AND guest_email = $2",
    [TENANT_ID, email],
  );
  return rows;
}

const flows = [
  { name: "plusieurs chambres", open: openGroup },
  { name: "une chambre", open: openSingle },
] as const;

for (const flow of flows) {
  test.describe(`Public — facture au nom d'une société (${flow.name})`, () => {
    test("case décochée par défaut : aucun champ société, le Dossier reste au nom du voyageur", async ({ page }) => {
      const email = `particulier-${flow.name.length}@example.com`;
      await flow.open(page);
      await expect(companyCheckbox(page)).not.toBeChecked();
      await expect(page.locator("[data-company-billing]")).toHaveCount(0);
      await fillGuestContact(page, { lastName: "Particulier", email });
      await page.getByTestId("booking-submit").click();
      await expect(page).toHaveURL(/\/reserver\/confirmation\?session_id=cs_test_fake_/, { timeout: 15_000 });
      expect(await dossiersOf(email)).toEqual([{ billing_company: null, billing_address: null, billing_vat_number: null }]);
    });

    test("case cochée : les 3 champs se déplient ; société complète enregistrée sur le Dossier (TVA normalisée, adresse 500 caractères)", async ({ page }) => {
      const email = `societe-${flow.name.length}@example.com`;
      const address = "8 avenue de la Gare, 75010 Paris ".padEnd(500, "x");
      expect(address).toHaveLength(500);
      await flow.open(page);
      await companyCheckbox(page).check();
      await expect(page.locator("[data-company-billing]")).toBeVisible();
      await expect(page.locator("#billingCompany")).toBeVisible();
      await fillGuestContact(page, { lastName: "Voyageur", email });
      await page.fill("#billingCompany", "Dupont & Fils SARL");
      await page.fill("#billingAddress", address);
      await page.fill("#billingVatNumber", "fr 12 345 678 901");
      await page.getByTestId("booking-submit").click();
      await expect(page).toHaveURL(/\/reserver\/confirmation\?session_id=cs_test_fake_/, { timeout: 15_000 });
      expect(await dossiersOf(email)).toEqual([
        { billing_company: "Dupont & Fils SARL", billing_address: address, billing_vat_number: "FR12345678901" },
      ]);
    });

    test("société sans n° de TVA : accepté (champ facultatif), stocké NULL", async ({ page }) => {
      const email = `sanstva-${flow.name.length}@example.com`;
      await flow.open(page);
      await companyCheckbox(page).check();
      await fillGuestContact(page, { lastName: "Voyageur", email });
      await page.fill("#billingCompany", "Association Les Lilas");
      await page.fill("#billingAddress", "3 rue Neuve, 69001 Lyon");
      await page.getByTestId("booking-submit").click();
      await expect(page).toHaveURL(/\/reserver\/confirmation\?session_id=cs_test_fake_/, { timeout: 15_000 });
      expect(await dossiersOf(email)).toEqual([
        { billing_company: "Association Les Lilas", billing_address: "3 rue Neuve, 69001 Lyon", billing_vat_number: null },
      ]);
    });

    test("case cochée sans raison sociale ni adresse : refus clair, saisie gardée, rien créé ni payé", async ({ page }) => {
      const email = `vide-${flow.name.length}@example.com`;
      await flow.open(page);
      await companyCheckbox(page).check();
      await fillGuestContact(page, { lastName: "Voyageur", email });
      // Le navigateur bloque d'abord (champs requis) : on atteint le serveur sans sa validation.
      await page.getByTestId("booking-submit").click();
      await expect(page).not.toHaveURL(/confirmation/);
      expect(stripe.sessions).toHaveLength(0);
      await skipBrowserValidation(page);
      await page.fill("#billingCompany", "   ");
      await page.getByTestId("booking-submit").click();
      await expect(page.getByTestId("booking-error")).toContainText("Raison sociale obligatoire");
      await expect(page.getByTestId("booking-error")).toContainText("Adresse de facturation obligatoire");
      await expect(companyCheckbox(page)).toBeChecked();
      await expect(page.locator("#guestEmail")).toHaveValue(email);
      expect(await dossiersOf(email)).toEqual([]);
      expect(stripe.sessions).toHaveLength(0);
    });

    test("limites : raison sociale 201 caractères, adresse 501 caractères, n° de TVA invalide → refusés", async ({ page }) => {
      const email = `limites-${flow.name.length}@example.com`;
      await flow.open(page);
      await companyCheckbox(page).check();
      await fillGuestContact(page, { lastName: "Voyageur", email });
      await skipBrowserValidation(page);
      // maxlength du navigateur contourné : on pose les valeurs sans ses garde-fous.
      await page.evaluate(
        ([c, a]) => {
          for (const [id, v] of [["billingCompany", c], ["billingAddress", a]]) {
            const i = document.getElementById(id) as HTMLInputElement;
            i.removeAttribute("maxlength");
            i.value = v;
          }
        },
        ["S".repeat(201), "A".repeat(501)],
      );
      await page.fill("#billingVatNumber", "pas une tva !");
      await page.getByTestId("booking-submit").click();
      const err = page.getByTestId("booking-error");
      await expect(err).toContainText("Raison sociale trop longue");
      await expect(err).toContainText("Adresse de facturation trop longue");
      await expect(err).toContainText("N° de TVA invalide");
      expect(await dossiersOf(email)).toEqual([]);
      expect(stripe.sessions).toHaveLength(0);
    });

    test("XSS dans la raison sociale et l'adresse : stocké tel quel, aucun dialog", async ({ page }) => {
      const dialogs: string[] = [];
      page.on("dialog", (d) => {
        dialogs.push(d.message());
        void d.dismiss();
      });
      const email = `xss-${flow.name.length}@example.com`;
      const xss = "<script>alert(1)</script>";
      await flow.open(page);
      await companyCheckbox(page).check();
      await fillGuestContact(page, { lastName: "Voyageur", email });
      await page.fill("#billingCompany", xss);
      await page.fill("#billingAddress", `<img src=x onerror=alert(2)> 75001 Paris`);
      await page.fill("#billingVatNumber", "FR12345678901");
      await page.getByTestId("booking-submit").click();
      await expect(page).toHaveURL(/\/reserver\/confirmation\?session_id=cs_test_fake_/, { timeout: 15_000 });
      const [row] = await dossiersOf(email);
      expect(row.billing_company).toBe(xss);
      expect(dialogs).toEqual([]);
    });

    test("case décochée mais champs société forgés dans la requête : ignorés, Dossier au nom du voyageur", async ({ page }) => {
      const email = `forge-${flow.name.length}@example.com`;
      await flow.open(page);
      await fillGuestContact(page, { lastName: "Voyageur", email });
      await page.locator("form").first().evaluate((f: HTMLFormElement) => {
        for (const [k, v] of [["billingCompany", "Pirate SA"], ["billingAddress", "1 rue du Vol"], ["billingVatNumber", "FR99999999999"]]) {
          const i = document.createElement("input");
          i.type = "hidden";
          i.name = k;
          i.value = v;
          f.appendChild(i);
        }
      });
      await page.getByTestId("booking-submit").click();
      await expect(page).toHaveURL(/\/reserver\/confirmation\?session_id=cs_test_fake_/, { timeout: 15_000 });
      expect(await dossiersOf(email)).toEqual([{ billing_company: null, billing_address: null, billing_vat_number: null }]);
    });
  });
}
