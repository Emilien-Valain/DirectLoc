import { MIN_STRIPE_AMOUNT } from "@/lib/checkout-window";

/**
 * Ce que le Lien de paiement d'un Dossier permet (pur, testé en unitaire) :
 * - `cancelled` : toutes les chambres sont annulées ;
 * - `paid` : un paiement en ligne a abouti (un seul par Dossier) ;
 * - `settled` : l'hôte a marqué le Dossier réglé (hors ligne) ;
 * - `nothing_due` : montant sous le minimum Stripe (0,50 €) ;
 * - `stripe_missing` : l'établissement n'encaisse pas en ligne ;
 * - `payable` : le voyageur peut payer.
 * L'ordre compte : un Dossier payé puis annulé reste `cancelled` côté voyageur (le remboursement
 * se fait depuis la fiche Dossier).
 */
export type PaymentLinkState = "payable" | "paid" | "settled" | "cancelled" | "nothing_due" | "stripe_missing";

export function paymentLinkState(input: {
  bookings: { status: string; totalPrice: string; paidAt: Date | null }[];
  paidOnline: boolean;
  stripeReady: boolean;
}): PaymentLinkState {
  const active = input.bookings.filter((b) => b.status !== "cancelled");
  if (active.length === 0) return "cancelled";
  if (input.paidOnline) return "paid";
  if (active.every((b) => b.paidAt)) return "settled";
  if (paymentLinkAmount(input.bookings) < MIN_STRIPE_AMOUNT) return "nothing_due";
  if (!input.stripeReady) return "stripe_missing";
  return "payable";
}

/** Montant du lien = total des chambres non annulées, au centime. */
export function paymentLinkAmount(bookings: { status: string; totalPrice: string }[]): number {
  return bookings.filter((b) => b.status !== "cancelled").reduce((s, b) => s + Math.round(parseFloat(b.totalPrice) * 100), 0) / 100;
}
