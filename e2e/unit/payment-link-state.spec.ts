import { test, expect } from "@playwright/test";
import { paymentLinkAmount, paymentLinkState } from "../../lib/payment-link-state";

/** Spécification : Tests de non-régression > Paiement > Lien de paiement (état du lien). */

const room = (status: string, totalPrice = "100.00", paidAt: Date | null = null) => ({ status, totalPrice, paidAt });
const state = (bookings: ReturnType<typeof room>[], paidOnline = false, stripeReady = true) =>
  paymentLinkState({ bookings, paidOnline, stripeReady });

test.describe("paymentLinkState", () => {
  test("Dossier confirmé, rien payé, Stripe prêt → payable", () => {
    expect(state([room("confirmed"), room("confirmed")])).toBe("payable");
  });

  test("toutes les chambres annulées → cancelled, même si payé (remboursement côté admin)", () => {
    expect(state([room("cancelled"), room("cancelled")])).toBe("cancelled");
    expect(state([room("cancelled")], true)).toBe("cancelled");
  });

  test("une chambre annulée sur deux → toujours payable", () => {
    expect(state([room("cancelled"), room("confirmed")])).toBe("payable");
  });

  test("déjà payé en ligne → paid (un seul paiement en ligne par Dossier)", () => {
    expect(state([room("confirmed")], true)).toBe("paid");
  });

  test("marqué réglé : toutes les chambres actives réglées → settled ; une seule réglée → payable", () => {
    const d = new Date();
    expect(state([room("confirmed", "100.00", d), room("cancelled")])).toBe("settled");
    expect(state([room("confirmed", "100.00", d), room("confirmed")])).toBe("payable");
  });

  test("montant sous 0,50 € (borne Stripe) → nothing_due ; 0,50 € pile → payable", () => {
    expect(state([room("confirmed", "0.00")])).toBe("nothing_due");
    expect(state([room("confirmed", "0.49")])).toBe("nothing_due");
    expect(state([room("confirmed", "0.50")])).toBe("payable");
  });

  test("Stripe non connecté → stripe_missing (après les états qui ne demandent rien)", () => {
    expect(state([room("confirmed")], false, false)).toBe("stripe_missing");
    expect(state([room("confirmed")], true, false)).toBe("paid");
  });

  test("séjour terminé non payé → payable (le voyageur peut régler après)", () => {
    expect(state([room("completed")])).toBe("payable");
  });
});

test.describe("paymentLinkAmount", () => {
  test("additionne au centime les chambres non annulées", () => {
    expect(paymentLinkAmount([room("confirmed", "0.10"), room("confirmed", "0.20"), room("cancelled", "999.00")])).toBe(0.3);
  });
});
