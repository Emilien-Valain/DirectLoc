import { test, expect } from "@playwright/test";
import {
  DEFAULT_VAT_RATE,
  formatStripeAddress,
  formatVatRate,
  readStripeIdentity,
  isVatNumber,
  missingInvoicingFields,
  normalizeVatNumber,
  parseVatRate,
  type InvoicingSeller,
} from "../../lib/invoicing";

/**
 * Spécification : Tests de non-régression > Facturation > Infos vendeur et TVA (unitaires)
 * Référence : .scratch/facturation/issues/01-infos-vendeur-tva.md
 */

const FRANCHISE: InvoicingSeller = {
  legalName: "Mas Test",
  siret: "12345678900012",
  legalAddress: "1 rue des Oliviers, 84220 Gordes",
  vatRegime: "franchise",
  vatNumber: null,
};
const ASSUJETTI: InvoicingSeller = { ...FRANCHISE, vatRegime: "assujetti", vatNumber: "FR12345678901" };

test.describe("missingInvoicingFields", () => {
  test("franchise sans n° de TVA : complet", () => {
    expect(missingInvoicingFields(FRANCHISE)).toEqual([]);
  });

  test("assujetti avec n° de TVA : complet", () => {
    expect(missingInvoicingFields(ASSUJETTI)).toEqual([]);
  });

  test("assujetti sans n° de TVA (null, vide, espaces) : incomplet", () => {
    for (const vatNumber of [null, undefined, "", "   "]) {
      expect(missingInvoicingFields({ ...ASSUJETTI, vatNumber })).toEqual(["n° de TVA intracommunautaire"]);
    }
  });

  test("régime non renseigné : le régime est réclamé, pas le n° de TVA", () => {
    expect(missingInvoicingFields({ ...FRANCHISE, vatRegime: null })).toEqual(["régime de TVA"]);
    expect(missingInvoicingFields({ ...FRANCHISE, vatRegime: undefined, vatNumber: "FR1" })).toEqual(["régime de TVA"]);
  });

  test("tenant vide : tout est réclamé, dans l'ordre du formulaire", () => {
    expect(missingInvoicingFields({})).toEqual(["raison sociale", "SIRET", "adresse du siège", "régime de TVA"]);
  });

  test("chaque champ de base manquant est signalé seul ; les espaces seuls comptent pour vides", () => {
    expect(missingInvoicingFields({ ...FRANCHISE, legalName: " " })).toEqual(["raison sociale"]);
    expect(missingInvoicingFields({ ...FRANCHISE, siret: "" })).toEqual(["SIRET"]);
    expect(missingInvoicingFields({ ...FRANCHISE, legalAddress: "\n  " })).toEqual(["adresse du siège"]);
  });

  test("franchise avec un n° de TVA résiduel : toujours complet", () => {
    expect(missingInvoicingFields({ ...FRANCHISE, vatNumber: "FR12345678901" })).toEqual([]);
  });
});

test.describe("taux de TVA", () => {
  test("taux valides, virgule ou point, bornes 0 et 100 incluses", () => {
    expect(parseVatRate("10")).toBe(10);
    expect(parseVatRate("5,5")).toBe(5.5);
    expect(parseVatRate("5.5")).toBe(5.5);
    expect(parseVatRate("20")).toBe(20);
    expect(parseVatRate("0")).toBe(0);
    expect(parseVatRate("100")).toBe(100);
    expect(parseVatRate(" 2,10 ")).toBe(2.1);
  });

  test("taux invalides : négatif, > 100, texte, vide, trop de décimales", () => {
    for (const bad of ["-1", "101", "100,01", "abc", "", " ", "5,555", "1e2", "10 %", "NaN", "Infinity"]) {
      expect(parseVatRate(bad), bad).toBeNull();
    }
  });

  test("affichage français", () => {
    expect(formatVatRate("10.00")).toBe("10");
    expect(formatVatRate("5.50")).toBe("5,5");
    expect(formatVatRate(20)).toBe("20");
    expect(formatVatRate(DEFAULT_VAT_RATE)).toBe("10");
  });
});

test.describe("n° de TVA intracommunautaire", () => {
  test("normalisation : espaces, points, tirets retirés, majuscules", () => {
    expect(normalizeVatNumber(" fr 12 345 678 901 ")).toBe("FR12345678901");
    expect(normalizeVatNumber("fr-12.345.678.901")).toBe("FR12345678901");
  });

  test("forme : pays + 2 à 12 caractères", () => {
    expect(isVatNumber("FR12345678901")).toBe(true);
    expect(isVatNumber("DE123456789")).toBe(true);
    expect(isVatNumber("FR1")).toBe(false);
    expect(isVatNumber("12345678901")).toBe(false);
    expect(isVatNumber("FR12345678901234")).toBe(false);
    expect(isVatNumber("")).toBe(false);
    expect(isVatNumber("FR<script>")).toBe(false);
  });
});

test("formatStripeAddress : rue, complément, code postal et ville sur des lignes séparées", () => {
  expect(formatStripeAddress({ line1: "12 rue des Oliviers", line2: "Bât. B", postal_code: "13100", city: "Aix-en-Provence" })).toBe(
    "12 rue des Oliviers\nBât. B\n13100 Aix-en-Provence",
  );
  expect(formatStripeAddress({ line1: "1 rue X", postal_code: "84220", city: "Gordes" })).toBe("1 rue X\n84220 Gordes");
  expect(formatStripeAddress({ line1: "1 rue X", town: "Lieu-dit" })).toBe("1 rue X\nLieu-dit");
  expect(formatStripeAddress({ postal_code: "84220" })).toBe("84220");
});

test("formatStripeAddress : vide, espaces et valeurs non textuelles", () => {
  expect(formatStripeAddress(null)).toBe("");
  expect(formatStripeAddress(undefined)).toBe("");
  expect(formatStripeAddress({})).toBe("");
  expect(formatStripeAddress({ line1: "  ", line2: "", city: "\n" })).toBe("");
  expect(formatStripeAddress({ line1: "  1   rue\nX  ", city: "Gordes" })).toBe("1 rue X\nGordes");
  expect(formatStripeAddress({ line1: 42 as unknown as string })).toBe("");
  expect(formatStripeAddress({ line1: "x".repeat(500) }).length).toBe(200);
});

test("readStripeIdentity : nom seul, adresse seule, rien", () => {
  expect(readStripeIdentity({ registered_name: "Mas SARL" })).toEqual({ legalName: "Mas SARL", address: null });
  expect(readStripeIdentity({ address: { line1: "1 rue X", city: "Gordes" } })).toEqual({ legalName: null, address: "1 rue X\nGordes" });
  expect(readStripeIdentity({ registered_name: " ", address: {} })).toBeNull();
  expect(readStripeIdentity(null)).toBeNull();
  expect(readStripeIdentity(undefined)).toBeNull();
});
