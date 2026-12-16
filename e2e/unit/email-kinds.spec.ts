import { test, expect } from "@playwright/test";
import { GUEST_EMAIL_KINDS, bounceIsActionable, classifyGuestEmail, documentNumberOf, guestSubject, isBounceKind, type BounceKind } from "@/lib/email-kinds";

// Types d'emails voyageur : l'objet construit par lib/email.ts est relu par le webhook Resend.
// Ce test verrouille la correspondance : un objet modifié sans son motif casserait ici.
test.describe("Reconnaissance du type d'email refusé", () => {
  const HOTEL = "APPART ALMA";
  const built: Record<(typeof GUEST_EMAIL_KINDS)[number], string> = {
    confirmation: guestSubject.confirmation(HOTEL),
    modification: guestSubject.modification(HOTEL),
    cancellation: guestSubject.cancellation(HOTEL),
    partial_cancellation: guestSubject.partial_cancellation(HOTEL),
    refund: guestSubject.refund("131,58", HOTEL),
    reminder: guestSubject.reminder("dans 3 jours", HOTEL),
    thank_you: guestSubject.thank_you(HOTEL),
    invoice: guestSubject.invoice("F-2026-0001", HOTEL),
    credit_note: guestSubject.credit_note("A-2026-0002", HOTEL),
    payment_link: guestSubject.payment_link(HOTEL),
  };

  test("chaque objet d'email voyageur est reconnu comme son type (aucun oublié)", () => {
    expect(Object.keys(built).sort()).toEqual([...GUEST_EMAIL_KINDS].sort());
    for (const [kind, subject] of Object.entries(built)) expect(classifyGuestEmail(subject), subject).toBe(kind);
    expect(classifyGuestEmail(guestSubject.reminder("demain", HOTEL))).toBe("reminder");
  });

  test("emails admin, opérateur, vide ou inconnus → « other »", () => {
    for (const s of [
      "Nouvelle réservation — Kropp (Chambre 1)",
      "Remboursement de 12,50 € échoué (Kropp)",
      "Rappel demandé — Martine",
      "Email non délivré à Kropp",
      "Double réservation — Chambre 1 (Airbnb)",
      "",
      "Re: Confirmation de réservation — X",
    ])
      expect(classifyGuestEmail(s), s).toBe("other");
  });

  test("hôtel au nom piégé : le type reste juste, espaces autour ignorés", () => {
    expect(classifyGuestEmail(`  ${guestSubject.confirmation("Votre facture X — <script>")}  `)).toBe("confirmation");
  });

  test("numéro de facture / d'avoir lu dans l'objet", () => {
    expect(documentNumberOf(built.invoice)).toBe("F-2026-0001");
    expect(documentNumberOf(built.credit_note)).toBe("A-2026-0002");
    expect(documentNumberOf(built.confirmation)).toBeNull();
  });

  test("type stocké en base : seuls les types connus passent", () => {
    expect(isBounceKind("invoice")).toBe(true);
    expect(isBounceKind("other")).toBe(true);
    expect(isBounceKind("drop table")).toBe(false);
  });
});

test.describe("Quand un refus mérite l'alerte (accueil + email)", () => {
  const checkOut = new Date("2027-07-29T00:00:00Z");
  const at = (iso: string) => new Date(iso);
  const ok = (kind: BounceKind, hasActive: boolean, now: string) => bounceIsActionable(kind, { checkOut, hasActive }, at(now));

  test("cas général : chambre active et départ pas passé (le jour du départ compte encore)", () => {
    expect(ok("confirmation", true, "2026-12-13T11:18:00Z")).toBe(true);
    expect(ok("confirmation", true, "2027-07-29T22:00:00Z")).toBe(true);
    expect(ok("confirmation", true, "2027-07-30T00:00:00Z")).toBe(false);
    expect(ok("reminder", false, "2026-12-13T11:18:00Z")).toBe(false); // Dossier annulé
    expect(ok("other", false, "2026-12-13T11:18:00Z")).toBe(false);
  });

  test("annulation, annulation partielle, remboursement : même Dossier annulé, jusqu'au départ", () => {
    for (const kind of ["cancellation", "partial_cancellation", "refund"] as const) {
      expect(ok(kind, false, "2027-07-01T00:00:00Z"), kind).toBe(true);
      expect(ok(kind, false, "2027-07-30T00:00:00Z"), kind).toBe(false);
    }
  });

  test("facture, avoir, remerciement : jusqu'à 30 jours après le départ, même sans chambre active", () => {
    for (const kind of ["thank_you", "invoice", "credit_note"] as const) {
      expect(ok(kind, false, "2027-08-10T00:00:00Z"), kind).toBe(true);
      expect(ok(kind, false, "2027-08-28T23:59:00Z"), kind).toBe(true);
      expect(ok(kind, false, "2027-08-29T00:00:00Z"), kind).toBe(false);
    }
  });
});
