import nodemailer from "nodemailer";
import { isDemoTenant } from "@/lib/demo";
import { htmlToText, senderName } from "@/lib/email-text";
import { guestReplyTo, renderGuestEmail, type GuestEmailInputs, type RenderedKind } from "@/lib/email/build";
import type { CancellationInput, PartialCancellationInput, RefundInput } from "@/lib/email/content";
import { renderHostEmail, type HostEmailInputs, type HostKind } from "@/lib/email/host";
import type { BookingEmailData, DossierEmailData, GuestEmailHost } from "@/lib/email/types";

export type { DossierEmailData, RoomEmailData } from "@/lib/email/types";

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT ?? "587", 10),
  secure: process.env.SMTP_SECURE === "true",
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

export const fromAddress = process.env.SMTP_FROM ?? "reservations@send.directloc.app";

// ─── Helpers d'envoi ────────────────────────────────────────────────────────

type SendOptions = {
  to: string;
  subject: string;
  html: string;
  hotelName: string;
  replyTo?: string;
  /** Tenant concerné : rien ne part pour l'hôtel de démo public (admin ouvert à tous). */
  // Obligatoire : un envoi qui oublie le tenant partirait aussi depuis la démo. null = email plateforme.
  tenantId: string | null;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
};

async function sendEmail({ to, subject, html, hotelName, replyTo, tenantId, attachments }: SendOptions) {
  if (tenantId && (await isDemoTenant(tenantId))) return;
  await transporter.sendMail({
    from: { name: senderName(hotelName), address: fromAddress },
    to,
    subject,
    html,
    text: htmlToText(html),
    ...(replyTo ? { replyTo } : {}),
    ...(attachments?.length ? { attachments } : {}),
  });
}

// ─── Emails voyageur : rendus dans le monde du site de l'hôte (lib/email/) ────

/** Rend l'email `kind` dans le monde de l'hôte et l'envoie au voyageur, au nom de l'hôte. */
async function sendGuestEmail<K extends RenderedKind>(kind: K, data: GuestEmailInputs[K], attachments?: SendOptions["attachments"]) {
  const { subject, html } = renderGuestEmail(kind, data);
  await sendEmail({
    tenantId: data.tenantId ?? null,
    to: data.guestEmail,
    subject,
    html,
    hotelName: data.hotelName,
    replyTo: guestReplyTo(data),
    attachments,
  });
}

/** Réservation d'une chambre (ancien format) → Dossier d'une chambre. */
const asDossier = ({ roomName, totalPrice, extras, roomMessage, roomInfo, guestCount, roomCapacity, roomBeds, ...stay }: BookingEmailData): DossierEmailData => ({
  ...stay,
  rooms: [{ roomName, totalPrice, extras, roomMessage, roomInfo, guestCount, roomCapacity, roomBeds }],
  totalPrice,
});

export const sendBookingConfirmation = (data: DossierEmailData & { confirmationMessage?: string }) => sendGuestEmail("confirmation", data);

/** Séjour modifié par l'établissement : le nouveau récapitulatif. */
export const sendBookingModification = (data: BookingEmailData) => sendGuestEmail("modification", asDossier(data));
export const sendDossierModification = (data: DossierEmailData) => sendGuestEmail("modification", data);

/** Réservation saisie par l'hôte, à régler en ligne : récapitulatif + bouton vers `/payer/<token>`. */
export const sendPaymentLinkEmail = (data: DossierEmailData & { url: string }) => sendGuestEmail("payment_link", data);

/** Annulation de tout le séjour (par l'hôte ou paiement non finalisé). */
export const sendBookingCancellation = (data: CancellationInput) => sendGuestEmail("cancellation", data);

/** Annulation d'une ou plusieurs chambres, le reste du séjour maintenu. */
export const sendPartialCancellation = (data: PartialCancellationInput) => sendGuestEmail("partial_cancellation", data);

/** Remboursement (un email par remboursement, jamais depuis la démo). */
export const sendRefundNotice = (data: RefundInput) => sendGuestEmail("refund", data);

/** Rappel avant l'arrivée (J-2 par défaut, réglable par l'hôte). */
export const sendCheckInReminder = (data: DossierEmailData & { daysUntil: number }) => sendGuestEmail("reminder", data);

/** Facture à joindre à un email : numéro (cité dans le corps) et PDF rendu depuis l'instantané. */
export type InvoiceAttachment = { number: string; filename: string; bytes: Uint8Array };

const invoiceAttachment = (inv: InvoiceAttachment) => ({
  filename: inv.filename,
  content: Buffer.from(inv.bytes),
  contentType: "application/pdf",
});

/** Remerciement après le séjour, facture en pièce jointe si elle est émise. */
export const sendPostStayThankYou = (data: DossierEmailData, invoice?: InvoiceAttachment) =>
  sendGuestEmail("thank_you", { ...data, invoiceNumber: invoice?.number }, invoice ? [invoiceAttachment(invoice)] : undefined);

/** « Renvoyer par email » depuis la fiche Dossier : la facture seule, en pièce jointe. */
export const sendInvoiceEmail = (data: GuestEmailHost, invoice: InvoiceAttachment) =>
  sendGuestEmail("invoice", { ...data, number: invoice.number }, [invoiceAttachment(invoice)]);

/** Avoir émis (remboursement, litige perdu, correction de l'hôte) : le PDF de l'avoir en pièce jointe. */
export const sendCreditNoteEmail = (data: GuestEmailHost & { invoiceNumber: string }, creditNote: InvoiceAttachment) =>
  sendGuestEmail("credit_note", { ...data, number: creditNote.number }, [invoiceAttachment(creditNote)]);

// ─── Emails à l'hôte et à l'opérateur : style de l'admin (lib/email/host.ts) ──

/** Destinataire d'un email hôte ; `tenantId` null = email plateforme (opérateur). */
type HostTo = { adminEmail: string; tenantId: string | null };

async function sendHostEmail<K extends HostKind>(kind: K, data: HostEmailInputs[K], to: HostTo, fromName = "DirectLoc") {
  const { subject, html } = renderHostEmail(kind, data);
  await sendEmail({ tenantId: to.tenantId, to: to.adminEmail, subject, html, hotelName: fromName });
}

export type { NetworkPartner } from "@/lib/email/host-content";

/** Nouvelle réservation payée (une par admin du tenant). */
export const sendAdminNotification = (d: HostEmailInputs["new_booking"] & { adminEmail: string }) =>
  sendHostEmail("new_booking", d, { adminEmail: d.adminEmail, tenantId: d.tenantId ?? null });

/** Paiement reçu sur une réservation annulée, ou en partie annulée (ADR-0012) : remboursement à faire. */
export const sendPaidAfterCancellationAlert = (d: HostEmailInputs["paid_after_cancellation"] & { adminEmail: string }) =>
  sendHostEmail("paid_after_cancellation", d, { adminEmail: d.adminEmail, tenantId: d.tenantId ?? null });

/** Réseau des Voisins (ADR-0013) : jamais de donnée voyageur. */
export const sendNetworkNotice = (d: HostEmailInputs["network_notice"] & { adminEmail: string; tenantId: string }) =>
  sendHostEmail("network_notice", d, d);

/** Bilan mensuel du réseau : les seuls chiffres du tenant. */
export const sendNetworkMonthlyReport = (d: HostEmailInputs["network_report"] & { adminEmail: string; tenantId: string }) =>
  sendHostEmail("network_report", d, d);

/** Un remboursement a échoué chez Stripe (rien n'est parti), à refaire depuis la fiche du Dossier. */
export const sendRefundFailedAlert = (d: HostEmailInputs["refund_failed"] & { adminEmail: string; tenantId: string }) =>
  sendHostEmail("refund_failed", d, d);

/**
 * La messagerie du voyageur a refusé un email (webhook Resend `email.bounced`). L'hôte doit le
 * prévenir autrement. Sans tenant (aucun Dossier à cette adresse) : alerte opérateur.
 */
export const sendEmailBouncedAlert = (d: HostEmailInputs["email_bounced"] & { adminEmail: string }) =>
  sendHostEmail("email_bounced", d, d);

/** Un bloc Airbnb/Booking (iCal) chevauche une réservation directe active. */
export const sendIcalConflictAlert = (d: HostEmailInputs["ical_conflict"] & { adminEmail: string; tenantId: string }) =>
  sendHostEmail("ical_conflict", d, d);

/** Des sources iCal ne se synchronisent plus depuis plus de 2 h : un email liste toutes les sources. */
export const sendIcalSyncBrokenAlert = (d: HostEmailInputs["ical_sync_broken"] & { adminEmail: string; tenantId: string }) =>
  sendHostEmail("ical_sync_broken", d, d);

/** Un voyageur conteste le paiement auprès de sa banque (litige). */
export const sendDisputeAlert = (d: HostEmailInputs["dispute"] & { adminEmail: string; tenantId: string }) =>
  sendHostEmail("dispute", d, d);

/** Lien de réinitialisation du mot de passe, au nom de l'établissement s'il est connu. */
export const sendPasswordResetEmail = (d: HostEmailInputs["password_reset"] & { userEmail: string; tenantId?: string }) =>
  sendHostEmail("password_reset", d, { adminEmail: d.userEmail, tenantId: d.tenantId ?? null }, d.hotelName ?? "DirectLoc");

/** Site vitrine : demande de rappel d'un hébergeur prospect, à l'opérateur. */
export const sendCallbackRequest = (d: HostEmailInputs["callback_request"]) =>
  sendHostEmail("callback_request", d, { adminEmail: process.env.OPERATOR_EMAIL ?? fromAddress, tenantId: null });
