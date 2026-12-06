import { test, expect } from "@playwright/test";
import { formatCents, formatInvoiceNumber, invoiceTotals, invoiceYear, type SnapshotLine } from "../../lib/invoice-snapshot";
import { renderInvoicePdf } from "../../lib/invoice-pdf";
import { pdfText, sampleSnapshot } from "../helpers/invoice";

/**
 * Spécification : Tests de non-régression > Facturation > Facture : totaux, numéro, PDF (unitaires)
 * Référence : .scratch/facturation/issues/03-facture-coeur.md, ADR-0014
 */

const line = (totalCents: number, vatRate: number | null, kind: SnapshotLine["kind"] = "extra"): SnapshotLine => ({
  kind,
  label: "x",
  quantity: 1,
  unitPriceCents: totalCents,
  totalCents,
  vatRate,
});

test.describe("Facture — totaux par taux", () => {
  test("un taux : HT = TTC / 1,1 arrondi au centime, TVA = TTC − HT", () => {
    const t = invoiceTotals([line(10000, 10, "accommodation")], "assujetti");
    expect(t.byRate).toEqual([{ rate: 10, htCents: 9091, vatCents: 909, ttcCents: 10000 }]);
    expect([t.htCents, t.vatCents, t.ttcCents, t.touristTaxCents, t.totalCents]).toEqual([9091, 909, 10000, 0, 10000]);
  });

  test("arrondi sur le total du taux, pas ligne à ligne ; HT + TVA = TTC au centime près", () => {
    // 3 × 0,01 € à 20 % : ligne à ligne, chaque HT arrondirait à 0,01 (TVA nulle) ; sur le total : 0,03 → HT 0,03, TVA 0.
    const tiny = invoiceTotals([line(1, 20), line(1, 20), line(1, 20)], "assujetti");
    expect(tiny.byRate).toEqual([{ rate: 20, htCents: 3, vatCents: 0, ttcCents: 3 }]);
    for (const ttc of [1, 7, 99, 333, 12345, 99999, 1234567]) {
      for (const rate of [0, 2.1, 5.5, 10, 20]) {
        const t = invoiceTotals([line(ttc, rate)], "assujetti");
        expect(t.htCents + t.vatCents).toBe(ttc);
        expect(t.htCents).toBe(Math.round(ttc / (1 + rate / 100)));
      }
    }
  });

  test("mix 10 % / 20 % / 5,5 % : un total par taux, triés, puis taxe de séjour hors TVA", () => {
    const t = invoiceTotals(
      [line(20000, 10, "accommodation"), line(3000, 10), line(2000, 20, "fee"), line(1100, 5.5), line(400, null, "tax")],
      "assujetti",
    );
    expect(t.byRate).toEqual([
      { rate: 5.5, htCents: 1043, vatCents: 57, ttcCents: 1100 },
      { rate: 10, htCents: 20909, vatCents: 2091, ttcCents: 23000 },
      { rate: 20, htCents: 1667, vatCents: 333, ttcCents: 2000 },
    ]);
    expect(t.ttcCents).toBe(26100);
    expect(t.vatCents).toBe(57 + 2091 + 333);
    expect(t.htCents).toBe(26100 - t.vatCents);
    expect(t.touristTaxCents).toBe(400);
    expect(t.totalCents).toBe(26500);
  });

  test("franchise : aucune TVA, aucun total par taux, quel que soit le taux des lignes", () => {
    const t = invoiceTotals([line(20000, 10, "accommodation"), line(2000, 20, "fee"), line(400, null, "tax")], "franchise");
    expect(t).toEqual({ byRate: [], htCents: 22000, vatCents: 0, ttcCents: 22000, touristTaxCents: 400, totalCents: 22400 });
  });

  test("0 € : séjour offert, lignes offertes, aucune ligne", () => {
    expect(invoiceTotals([line(0, 10, "accommodation"), line(0, 20, "fee")], "assujetti")).toEqual({
      byRate: [
        { rate: 10, htCents: 0, vatCents: 0, ttcCents: 0 },
        { rate: 20, htCents: 0, vatCents: 0, ttcCents: 0 },
      ],
      htCents: 0,
      vatCents: 0,
      ttcCents: 0,
      touristTaxCents: 0,
      totalCents: 0,
    });
    expect(invoiceTotals([], "assujetti").totalCents).toBe(0);
  });

  test("taux 0 % : HT = TTC ; montants négatifs (avoir) arrondis symétriquement", () => {
    expect(invoiceTotals([line(1234, 0)], "assujetti").byRate).toEqual([{ rate: 0, htCents: 1234, vatCents: 0, ttcCents: 1234 }]);
    const neg = invoiceTotals([line(-10000, 10)], "assujetti").byRate[0];
    expect(neg).toEqual({ rate: 10, htCents: -9091, vatCents: -909, ttcCents: -10000 });
  });
});

test.describe("Facture — numéro", () => {
  test("format F-AAAA-NNNN / A-AAAA-NNNN, rang complété à 4 chiffres puis allongé", () => {
    const d = new Date("2026-06-15T10:00:00Z");
    expect(formatInvoiceNumber("invoice", d, 1)).toBe("F-2026-0001");
    expect(formatInvoiceNumber("credit_note", d, 42)).toBe("A-2026-0042");
    expect(formatInvoiceNumber("invoice", d, 9999)).toBe("F-2026-9999");
    expect(formatInvoiceNumber("invoice", d, 12345)).toBe("F-2026-12345");
  });

  test("1er janvier, 31 décembre, passage d'année : l'année est celle de Paris", () => {
    expect(formatInvoiceNumber("invoice", new Date("2027-01-01T00:00:00+01:00"), 7)).toBe("F-2027-0007");
    expect(formatInvoiceNumber("invoice", new Date("2026-12-31T23:59:59+01:00"), 6)).toBe("F-2026-0006");
    // 31 décembre 23 h 30 UTC = 1er janvier 0 h 30 à Paris.
    expect(invoiceYear(new Date("2026-12-31T23:30:00Z"))).toBe(2027);
    expect(invoiceYear(new Date("2026-12-31T22:59:59Z"))).toBe(2026);
    // Été (UTC+2) : 31 juillet 22 h 30 UTC reste en 2026.
    expect(invoiceYear(new Date("2026-07-31T22:30:00Z"))).toBe(2026);
  });

  test("rang invalide (0, négatif, décimal) : refusé", () => {
    for (const seq of [0, -1, 1.5, NaN]) expect(() => formatInvoiceNumber("invoice", new Date(), seq)).toThrow();
  });

  test("montants affichés à la française", () => {
    expect(formatCents(123456)).toBe("1 234,56 €");
    expect(formatCents(0)).toBe("0,00 €");
    expect(formatCents(-909)).toBe("-9,09 €");
  });
});

test.describe("Facture — PDF depuis l'instantané", () => {
  const base = { kind: "invoice" as const, number: "F-2026-0001", issuedAt: new Date("2026-12-06T09:00:00Z"), demo: false };

  test("assujetti : numéro, vendeur, TVA par taux, taxe de séjour hors TVA ; pas acquittée sans paiement", async () => {
    const { bytes, filename } = await renderInvoicePdf({ ...base, snapshot: sampleSnapshot() });
    expect(filename).toBe("facture-F-2026-0001.pdf");
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
    const text = pdfText(bytes);
    for (const s of ["FACTURE", "N° F-2026-0001", "SIRET : 12345678900011", "N° TVA : FR12345678901", "Jeanne Voyageuse", "TVA 10 %", "TVA 20 %", "18,18 €", "3,33 €", "Taxe de séjour (hors TVA)", "224,00 €"]) {
      expect(text, s).toContain(s);
    }
    expect(text).not.toContain("art. 293 B");
    expect(text).not.toContain("Acquittée");
    expect(text).not.toContain("SPÉCIMEN");
  });

  test("franchise : mention art. 293 B, aucune colonne ni total de TVA ; acquittée si payée", async () => {
    const snap = sampleSnapshot({ paidAt: "2026-12-01T10:00:00.000Z" });
    snap.seller = { ...snap.seller, vatRegime: "franchise", vatNumber: null };
    snap.totals = invoiceTotals(snap.rooms.flatMap((r) => r.lines), "franchise");
    const text = pdfText((await renderInvoicePdf({ ...base, snapshot: snap })).bytes);
    expect(text).toContain("TVA non applicable, art. 293 B du CGI");
    expect(text).toContain("Acquittée le 1 décembre 2026");
    expect(text).not.toContain("Total TVA");
    expect(text).not.toContain("N° TVA");
  });

  test("démo : filigrane SPÉCIMEN ; société : raison sociale + « À l'attention de »", async () => {
    const snap = sampleSnapshot();
    snap.buyer = { ...snap.buyer, name: "Acme SAS", company: true, vatNumber: "FR99999999999", address: "5 rue Pro\n69002 Lyon" };
    const text = pdfText((await renderInvoicePdf({ ...base, demo: true, snapshot: snap })).bytes);
    expect(text).toContain("SPÉCIMEN");
    expect(text).toContain("Acme SAS");
    expect(text).toContain("À l'attention de Jeanne Voyageuse");
    expect(text).toContain("N° TVA : FR99999999999");
  });

  test("même instantané → mêmes octets (rendu déterministe)", async () => {
    const a = await renderInvoicePdf({ ...base, snapshot: sampleSnapshot() });
    const b = await renderInvoicePdf({ ...base, snapshot: sampleSnapshot() });
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
  });

  test("textes extrêmes : 500 caractères, emoji, XSS, 30 chambres → PDF valide sur plusieurs pages", async () => {
    const snap = sampleSnapshot();
    const long = "A".repeat(500);
    snap.seller = { ...snap.seller, address: `${long}\n${"mot ".repeat(120)}` };
    snap.buyer = { ...snap.buyer, name: "<script>alert(1)</script> 🎉 王", address: long };
    snap.rooms = Array.from({ length: 30 }, (_, i) => ({
      name: `Chambre ${i} ${"x".repeat(200)}`,
      guestCount: 1,
      lines: [{ kind: "extra" as const, label: `🍳 ${"Petit-déjeuner ".repeat(40)}`, quantity: 1, unitPriceCents: 1500, totalCents: 1500, vatRate: 10 }],
    }));
    const { bytes } = await renderInvoicePdf({ ...base, snapshot: snap });
    const text = pdfText(bytes);
    expect(text).toContain("<script>alert(1)</script>");
    expect(text).toContain("page 2/");
  });

  test("facture au nom d'une société : pénalités de retard, indemnité de 40 € et échéance si non acquittée", async () => {
    const snap = sampleSnapshot();
    snap.buyer = { ...snap.buyer, name: "Société Test SAS", company: true, vatNumber: "FR99999999999" };
    const text = pdfText((await renderInvoicePdf({ ...base, snapshot: snap })).bytes);
    expect(text).toContain("Pénalités de retard : trois fois le taux d'intérêt légal");
    expect(text).toContain("Indemnité forfaitaire pour frais de recouvrement");
    expect(text).toContain("40 euros");
    expect(text).toContain("Échéance : 6 décembre 2026");
  });

  test("société déjà acquittée : plus d'échéance ; particulier ou avoir : aucune de ces mentions", async () => {
    const paid = sampleSnapshot({ paidAt: "2026-12-01T10:00:00.000Z" });
    paid.buyer = { ...paid.buyer, company: true };
    const t = pdfText((await renderInvoicePdf({ ...base, snapshot: paid })).bytes);
    expect(t).toContain("40 euros");
    expect(t).not.toContain("Échéance");
    expect(t).toContain("Acquittée le");

    const particulier = pdfText((await renderInvoicePdf({ ...base, snapshot: sampleSnapshot() })).bytes);
    expect(particulier).not.toContain("40 euros");
    expect(particulier).not.toContain("Pénalités");

    const avoir = pdfText((await renderInvoicePdf({ ...base, kind: "credit_note", number: "A-2026-0001", snapshot: paid })).bytes);
    expect(avoir).not.toContain("40 euros");
  });
});
