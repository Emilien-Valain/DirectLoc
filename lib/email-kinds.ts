/**
 * Types d'emails envoyés au voyageur : objet (construit ici ET relu par le webhook Resend pour
 * reconnaître un email refusé), libellés de l'admin, et quand un refus mérite l'attention de l'hôte.
 * Pur (aucun accès base) : testé dans e2e/unit/email-kinds.spec.ts.
 */

export const GUEST_EMAIL_KINDS = [
  "confirmation",
  "modification",
  "cancellation",
  "partial_cancellation",
  "refund",
  "reminder",
  "thank_you",
  "invoice",
  "credit_note",
  "payment_link",
] as const;
export type GuestEmailKind = (typeof GUEST_EMAIL_KINDS)[number];
/** « other » : objet non reconnu (ancien email, email de plateforme) ; on propose la confirmation. */
export type BounceKind = GuestEmailKind | "other";

/** Objets des emails voyageur : seule source, utilisée par lib/email.ts. */
export const guestSubject = {
  confirmation: (hotel: string) => `Confirmation de réservation — ${hotel}`,
  modification: (hotel: string) => `Votre réservation a été modifiée — ${hotel}`,
  cancellation: (hotel: string) => `Réservation annulée — ${hotel}`,
  partial_cancellation: (hotel: string) => `Annulation partielle de votre réservation — ${hotel}`,
  refund: (amount: string, hotel: string) => `Remboursement de ${amount} € pour votre réservation — ${hotel}`,
  reminder: (when: string, hotel: string) => `Rappel : votre séjour ${when} — ${hotel}`,
  thank_you: (hotel: string) => `Merci pour votre séjour — ${hotel}`,
  invoice: (number: string, hotel: string) => `Votre facture ${number} — ${hotel}`,
  credit_note: (number: string, hotel: string) => `Votre avoir ${number} — ${hotel}`,
  payment_link: (hotel: string) => `Votre réservation à régler en ligne — ${hotel}`,
} satisfies Record<GuestEmailKind, (...args: string[]) => string>;

const MATCHERS: [GuestEmailKind, RegExp][] = [
  ["confirmation", /^Confirmation de réservation — /],
  ["modification", /^Votre réservation a été modifiée — /],
  ["cancellation", /^Réservation annulée — /],
  ["partial_cancellation", /^Annulation partielle de votre réservation — /],
  ["refund", /^Remboursement de .+ € pour votre réservation — /],
  ["reminder", /^Rappel : votre séjour /],
  ["thank_you", /^Merci pour votre séjour — /],
  ["invoice", /^Votre facture \S+ — /],
  ["credit_note", /^Votre avoir \S+ — /],
  ["payment_link", /^Votre réservation à régler en ligne — /],
];

export function classifyGuestEmail(subject: string): BounceKind {
  const s = subject.trim();
  return MATCHERS.find(([, re]) => re.test(s))?.[0] ?? "other";
}

/** Numéro de facture ou d'avoir lu dans l'objet (« Votre facture F-2026-0001 — … »). */
export function documentNumberOf(subject: string): string | null {
  return /^Votre (?:facture|avoir) (\S+) — /.exec(subject.trim())?.[1] ?? null;
}

/** Nom de l'email (bandeau, accueil) et complément de « Renvoyer … ». */
export const BOUNCE_LABELS: Record<BounceKind, { name: string; resend: string }> = {
  confirmation: { name: "Confirmation de réservation", resend: "la confirmation" },
  modification: { name: "Réservation modifiée", resend: "le récapitulatif à jour" },
  cancellation: { name: "Annulation", resend: "l'annulation" },
  partial_cancellation: { name: "Annulation partielle", resend: "l'annulation partielle" },
  refund: { name: "Avis de remboursement", resend: "l'avis de remboursement" },
  reminder: { name: "Rappel avant l'arrivée", resend: "le rappel" },
  thank_you: { name: "Remerciement après le séjour", resend: "le remerciement" },
  invoice: { name: "Facture", resend: "la facture" },
  credit_note: { name: "Avoir", resend: "l'avoir" },
  payment_link: { name: "Lien de paiement", resend: "le lien de paiement" },
  other: { name: "Email", resend: "la confirmation" },
};

export const isBounceKind = (v: string): v is BounceKind => v === "other" || (GUEST_EMAIL_KINDS as readonly string[]).includes(v);

/** Documents envoyés après le séjour : leur refus reste utile 30 jours après le départ. */
const AFTER_STAY: ReadonlySet<BounceKind> = new Set(["thank_you", "invoice", "credit_note"]);
/** Annulations : le voyageur doit l'apprendre même si le Dossier est annulé. */
const CANCELLATION: ReadonlySet<BounceKind> = new Set(["cancellation", "partial_cancellation", "refund"]);
const AFTER_STAY_DAYS = 30;

/**
 * Un refus mérite-t-il l'alerte (email + accueil) ? Sinon il reste seulement sur la fiche Dossier.
 * - Facture, avoir, remerciement : jusqu'à 30 jours après le départ.
 * - Annulation, annulation partielle, remboursement : jusqu'au départ prévu, même Dossier annulé.
 * - Les autres : Dossier avec une chambre active (en attente ou confirmée), départ pas encore passé.
 * Dates de séjour à minuit UTC (ADR-0005) : le jour du départ compte encore.
 */
export function bounceIsActionable(kind: BounceKind, stay: { checkOut: Date; hasActive: boolean }, now: Date = new Date()): boolean {
  const endOfDeparture = stay.checkOut.getTime() + 86_400_000;
  if (AFTER_STAY.has(kind)) return now.getTime() < endOfDeparture + AFTER_STAY_DAYS * 86_400_000;
  if (now.getTime() >= endOfDeparture) return false;
  return CANCELLATION.has(kind) || stay.hasActive;
}
