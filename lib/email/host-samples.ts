/**
 * Un exemple réaliste par type d'email hôte : exemples rendus (scripts/render-emails.ts) et tests.
 * Typé sur toutes les clés : un type ajouté sans exemple fait échouer `tsc`.
 */
import type { HostEmailInputs } from "@/lib/email/host";

const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

const hotel = { hotelName: "La Maison des Tilleuls", tenantId: "tenant-exemple", admin: "https://maison-tilleuls.fr" };
const guest = { guestName: "Claire Martin", guestEmail: "claire@example.com" };
const stay = { checkIn: day(2027, 5, 14), checkOut: day(2027, 5, 17) };

export function hostSamples(): HostEmailInputs {
  return {
    new_booking: {
      ...hotel,
      ...guest,
      ...stay,
      guestPhone: "06 12 34 56 78",
      nights: 3,
      rooms: [
        { roomName: "Chambre Lavande", totalPrice: "294.00", guestCount: 2, extras: [{ label: "Petit-déjeuner", quantity: 2, unitPrice: 12, total: 24 }] },
        { roomName: "Suite Tilleul", totalPrice: "420.00", guestCount: 3 },
      ],
      totalPrice: "714.00",
      dossierId: "dossier-exemple",
    },
    paid_after_cancellation: {
      ...hotel,
      ...guest,
      ...stay,
      roomName: "Chambre Lavande",
      nights: 3,
      totalPrice: "294.00",
      stripePaymentId: "pi_3Exemple",
      cancelledRooms: [{ name: "Suite Tilleul", total: "420.00" }],
      dossierId: "dossier-exemple",
    },
    network_notice: {
      ...hotel,
      ...stay,
      role: "receiver",
      otherName: "Le Moulin du Pont",
      shared: true,
      partner: { name: "Le Moulin du Pont", phone: "02 96 11 22 33" },
      dossierId: "dossier-exemple",
    },
    network_report: { ...hotel, monthLabel: "avril 2027", sent: 3, received: 1, bookings: 2 },
    refund_failed: { ...hotel, ...guest, ...stay, amount: "120.00", reason: "expired_or_canceled_card", dossierId: "dossier-exemple" },
    email_bounced: {
      ...hotel,
      ...guest,
      ...stay,
      guestPhone: "06 12 34 56 78",
      kind: "confirmation",
      subject: "Confirmation de réservation — La Maison des Tilleuls",
      reason: "550 5.7.1 LPN007_510 rejected for policy reasons",
      transient: true,
      dossierId: "dossier-exemple",
    },
    ical_conflict: {
      ...hotel,
      roomName: "Chambre Lavande",
      sourceName: "Airbnb",
      summary: "Reserved",
      blockStart: day(2027, 5, 15),
      blockEnd: day(2027, 5, 18),
      guestName: guest.guestName,
      ...stay,
      bookingId: "reservation-exemple",
    },
    ical_sync_broken: {
      ...hotel,
      sources: [
        { sourceName: "Airbnb", roomName: "Chambre Lavande", category: "http_error", brokenSince: new Date("2027-05-02T08:30:00Z") },
        { sourceName: "Booking.com", roomName: "Suite Tilleul", category: "timeout", brokenSince: null },
      ],
    },
    dispute: { ...hotel, ...guest, ...stay, amount: "714.00", reason: "Paiement non reconnu", dueBy: new Date("2027-06-01T12:00:00Z"), dossierId: "dossier-exemple" },
    password_reset: { userName: "Emilien", resetUrl: "https://maison-tilleuls.fr/reset-password/exemple", hotelName: hotel.hotelName },
    callback_request: { name: "Jean Dupont", phone: "06 00 00 00 00", place: "Gîte du Moulin, Sarlat", ref: "partenaire-x" },
  };
}
