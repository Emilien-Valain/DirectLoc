import { test, expect } from "@playwright/test";
import { creditableCents, creditGroups, creditNoteSnapshot, discountLines, preIssueDiscountCents, splitCredit } from "../../lib/credit-note";
import { invoiceTotals } from "../../lib/invoice-snapshot";
import { renderInvoicePdf } from "../../lib/invoice-pdf";
import { pdfText, sampleSnapshot } from "../helpers/invoice";

/**
 * Spécification : Tests de non-régression > Facturation > Avoirs : ventilation et PDF (unitaires)
 * Référence : .scratch/facturation/issues/05-avoirs.md, ADR-0014
 *
 * Facture d'exemple (`sampleSnapshot`) : 200 € à 10 %, 20 € à 20 %, 4 € de taxe de séjour = 224 €.
 */

const invoice = { number: "F-2026-0007", snapshot: sampleSnapshot() };
const sum = (xs: number[]) => xs.reduce((n, x) => n + x, 0);

test.describe("Avoir — ventilation au prorata des taux", () => {
  test("groupes de la facture : un par taux, la taxe de séjour à part, en dernier", () => {
    const g = creditGroups(invoice.snapshot, []);
    expect(g.map((x) => [x.rate, x.billedCents, x.remainingCents])).toEqual([
      [10, 20000, 20000],
      [20, 2000, 2000],
      [null, 400, 400],
    ]);
    expect(g.map((x) => x.label)).toEqual(["Prestations à 10 % de TVA", "Prestations à 20 % de TVA", "Taxe de séjour"]);
    expect(creditableCents(g)).toBe(22400);
  });

  test("la somme des parts vaut exactement le montant, au centime, pour des montants qui ne tombent pas rond", () => {
    const g = creditGroups(invoice.snapshot, []);
    for (const amount of [1, 2, 3, 7, 99, 101, 333, 5000, 7777, 22399, 22400]) {
      const shares = splitCredit(amount, g);
      expect(sum(shares)).toBe(amount);
      shares.forEach((s, i) => {
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(g[i].remainingCents);
      });
    }
    // 112 € = moitié : moitié de chaque groupe, taxe de séjour comprise.
    expect(splitCredit(11200, g)).toEqual([10000, 1000, 200]);
  });

  test("montant ≤ 0, non entier ou au-delà du reste : refusé", () => {
    const g = creditGroups(invoice.snapshot, []);
    for (const bad of [0, -1, 1.5, 22401, Number.NaN]) expect(() => splitCredit(bad, g)).toThrow();
  });

  test("partiel puis tout le restant : chaque taux est crédité exactement de ce que la facture porte", () => {
    const first = creditNoteSnapshot(invoice, [], 3333, "Geste");
    const g = creditGroups(invoice.snapshot, [first]);
    expect(creditableCents(g)).toBe(22400 - 3333);
    const second = creditNoteSnapshot(invoice, [first], creditableCents(g), "Annulation");
    const after = creditGroups(invoice.snapshot, [first, second]);
    expect(after.map((x) => [x.creditedCents, x.remainingCents])).toEqual([
      [20000, 0],
      [2000, 0],
      [400, 0],
    ]);
    expect(first.totals.totalCents + second.totals.totalCents).toBe(-22400);
    // TVA et HT par taux : les avoirs reprennent exactement ceux de la facture (cumuls, pas d'écart d'arrondi).
    expect(first.totals.vatCents + second.totals.vatCents).toBe(-invoice.snapshot.totals.vatCents);
    invoice.snapshot.totals.byRate.forEach((r, i) => {
      expect(first.totals.byRate[i].htCents + second.totals.byRate[i].htCents).toBe(-r.htCents);
    });
    for (const c of [first, second]) expect(c.totals.htCents + c.totals.vatCents).toBe(c.totals.ttcCents);
    expect(() => creditNoteSnapshot(invoice, [first, second], 1, "Trop")).toThrow();
  });

  test("instantané d'avoir : montants négatifs, vendeur et acheteur repris, référence à la facture, motif", () => {
    const s = creditNoteSnapshot(invoice, [], 11200, "Remboursement du 6 décembre 2026");
    expect(s.creditsNumber).toBe("F-2026-0007");
    expect(s.creditReason).toBe("Remboursement du 6 décembre 2026");
    expect(s.seller).toEqual(invoice.snapshot.seller);
    expect(s.buyer).toEqual(invoice.snapshot.buyer);
    expect(s.paidAt).toBeNull();
    expect(s.rooms[0].lines.map((l) => [l.label, l.totalCents, l.vatRate])).toEqual([
      ["Prestations à 10 % de TVA", -10000, 10],
      ["Prestations à 20 % de TVA", -1000, 20],
      ["Taxe de séjour", -200, null],
    ]);
    expect(s.totals).toMatchObject({ ttcCents: -11000, touristTaxCents: -200, totalCents: -11200 });
    expect(s.totals.htCents + s.totals.vatCents).toBe(s.totals.ttcCents);
  });

  test("franchise en base : un seul groupe « Prestations » (sans TVA) + la taxe de séjour", () => {
    const fr = sampleSnapshot();
    fr.seller = { ...fr.seller, vatRegime: "franchise", vatNumber: null };
    const g = creditGroups(fr, []);
    expect(g.map((x) => [x.label, x.billedCents])).toEqual([
      ["Prestations", 22000],
      ["Taxe de séjour", 400],
    ]);
    const s = creditNoteSnapshot({ number: "F-2026-0001", snapshot: fr }, [], 2240, "x");
    expect(s.totals).toMatchObject({ vatCents: 0, byRate: [], totalCents: -2240 });
  });

  test("facture sans taxe de séjour : jamais de ligne de taxe sur l'avoir", () => {
    const noTax = sampleSnapshot();
    noTax.rooms = [{ ...noTax.rooms[0], lines: noTax.rooms[0].lines.filter((l) => l.kind !== "tax") }];
    const s = creditNoteSnapshot({ number: "F-2026-0002", snapshot: noTax }, [], 1, "x");
    expect(s.rooms[0].lines).toHaveLength(1);
    expect(s.rooms[0].lines[0].totalCents).toBe(-1);
  });
});

test.describe("Avoir — PDF", () => {
  test("« AVOIR », référence à la facture, motif, montants négatifs, pas d'« Acquittée » ; motif hostile imprimé tel quel", async () => {
    const snap = creditNoteSnapshot(invoice, [], 5000, "<script>alert(1)</script> geste commercial");
    const { bytes, filename } = await renderInvoicePdf({ kind: "credit_note", number: "A-2026-0003", issuedAt: new Date("2026-12-06T10:00:00Z"), demo: false, snapshot: snap });
    expect(filename).toBe("avoir-A-2026-0003.pdf");
    const t = pdfText(bytes);
    expect(t).toContain("AVOIR");
    expect(t).toContain("N° A-2026-0003");
    expect(t).toContain("Avoir sur la facture F-2026-0007");
    expect(t).toContain("Motif : <script>alert(1)</script> geste commercial");
    expect(t).toContain("Montant de l'avoir");
    expect(t).toContain("-50,00 €");
    expect(t).toContain("Les montants négatifs viennent en déduction de la facture F-2026-0007.");
    expect(t).not.toContain("Acquittée");
    expect(t).not.toContain("voyageur");
  });
});

test.describe("Remise avant émission — part des remboursements à déduire (ADR-0014)", () => {
  const base = { paidOnlineCents: 25400, dueCents: 25400, cancelledRooms: [] as { id: string; totalCents: number }[] };

  test("geste commercial sur une chambre maintenue : déduit en entier ; plusieurs mouvements s'additionnent", () => {
    expect(preIssueDiscountCents({ ...base, movements: [{ cents: 3000, bookingId: null }] })).toBe(3000);
    expect(preIssueDiscountCents({ ...base, movements: [{ cents: 1000, bookingId: "b1" }, { cents: 500, bookingId: null }] })).toBe(1500);
    expect(preIssueDiscountCents({ ...base, movements: [] })).toBe(0);
  });

  test("chambre annulée remboursée (liée ou non) : déjà hors facture, jamais déduite une 2e fois", () => {
    const c = { paidOnlineCents: 40000, dueCents: 25400, cancelledRooms: [{ id: "x", totalCents: 14600 }] };
    expect(preIssueDiscountCents({ ...c, movements: [{ cents: 14600, bookingId: "x" }] })).toBe(0);
    // Remboursement de la chambre annulée fait sans la lier : absorbé par le trop-perçu.
    expect(preIssueDiscountCents({ ...c, movements: [{ cents: 14600, bookingId: null }] })).toBe(0);
    // Liée et au-delà de son prix : seul l'excédent est une remise.
    expect(preIssueDiscountCents({ ...c, movements: [{ cents: 15600, bookingId: "x" }] })).toBe(1000);
    // Retenue d'annulation (remboursé 100 € sur 146 €) + geste de 20 € : la retenue n'absorbe pas le geste.
    expect(preIssueDiscountCents({ ...c, movements: [{ cents: 10000, bookingId: "x" }, { cents: 2000, bookingId: null }] })).toBe(2000);
    // Annulée non remboursée puis geste de 20 € : le trop-perçu (146 €) n'est pas rendu, il absorbe le geste.
    expect(preIssueDiscountCents({ ...c, movements: [{ cents: 2000, bookingId: null }] })).toBe(0);
    // Rendue sans lien (146 €) + geste (20 €) en un seul remboursement de 166 € : 20 €.
    expect(preIssueDiscountCents({ ...c, movements: [{ cents: 16600, bookingId: null }] })).toBe(2000);
  });

  test("baisse de prix remboursée : pas de remise ; prix monté après paiement : le geste est déduit en entier", () => {
    expect(preIssueDiscountCents({ paidOnlineCents: 25400, dueCents: 24400, cancelledRooms: [], movements: [{ cents: 1000, bookingId: null }] })).toBe(0);
    expect(preIssueDiscountCents({ paidOnlineCents: 20000, dueCents: 25400, cancelledRooms: [], movements: [{ cents: 1000, bookingId: null }] })).toBe(1000);
    // Sans paiement en ligne (litige impossible, remboursement impossible) : rien à absorber.
    expect(preIssueDiscountCents({ paidOnlineCents: 0, dueCents: 25400, cancelledRooms: [], movements: [] })).toBe(0);
  });
});

test.describe("Remise avant émission — lignes négatives ventilées par taux", () => {
  const lines = sampleSnapshot().rooms.flatMap((r) => r.lines); // 200 € à 10 %, 20 € à 20 %, 4 € de taxe

  test("somme exacte au centime, une ligne par taux, la taxe de séjour intacte tant que les prestations suffisent", () => {
    for (const amount of [1, 7, 333, 3000, 21999, 22000]) {
      const d = discountLines(lines, "assujetti", amount);
      expect(sum(d.map((l) => l.totalCents))).toBe(-amount);
      expect(d.every((l) => l.kind === "discount" && l.vatRate !== null && l.totalCents < 0)).toBe(true);
    }
    expect(discountLines(lines, "assujetti", 2200).map((l) => [l.vatRate, l.totalCents, l.label])).toEqual([
      [10, -2000, "Remise (geste commercial)"],
      [20, -200, "Remise (geste commercial)"],
    ]);
    const t = invoiceTotals([...lines, ...discountLines(lines, "assujetti", 2200)], "assujetti");
    expect(t.byRate.map((r) => [r.rate, r.ttcCents])).toEqual([
      [10, 18000],
      [20, 1800],
    ]);
    expect(t.htCents + t.vatCents).toBe(t.ttcCents);
    expect([t.touristTaxCents, t.totalCents]).toEqual([400, 20200]);
  });

  test("au-delà des prestations : l'excédent réduit la taxe de séjour ; au-delà du total : plafonné (net 0)", () => {
    const d = discountLines(lines, "assujetti", 22100);
    expect(d.at(-1)).toMatchObject({ vatRate: null, totalCents: -100, label: "Remise (geste commercial) · taxe de séjour" });
    expect(invoiceTotals([...lines, ...d], "assujetti").touristTaxCents).toBe(300);
    const all = discountLines(lines, "assujetti", 99999);
    expect(sum(all.map((l) => l.totalCents))).toBe(-22400);
    expect(invoiceTotals([...lines, ...all], "assujetti").totalCents).toBe(0);
  });

  test("franchise : une seule ligne ; 0, négatif → aucune ligne", () => {
    expect(discountLines(lines, "franchise", 1500).map((l) => l.totalCents)).toEqual([-1500]);
    expect(discountLines(lines, "assujetti", 0)).toEqual([]);
    expect(discountLines(lines, "assujetti", -50)).toEqual([]);
  });

  test("avoir après une facture remisée : le restant est le net par taux, solder rend exactement la TVA de la facture", () => {
    const snap = sampleSnapshot();
    snap.rooms.push({ name: "Remise", guestCount: 0, lines: discountLines(lines, "assujetti", 3001) });
    snap.totals = invoiceTotals(snap.rooms.flatMap((r) => r.lines), "assujetti");
    const g = creditGroups(snap, []);
    expect(creditableCents(g)).toBe(snap.totals.totalCents);
    const cn = creditNoteSnapshot({ number: "F-2026-0009", snapshot: snap }, [], snap.totals.totalCents, "Annulation");
    expect(cn.totals.vatCents).toBe(-snap.totals.vatCents);
    expect(cn.totals.totalCents).toBe(-snap.totals.totalCents);
  });
});
