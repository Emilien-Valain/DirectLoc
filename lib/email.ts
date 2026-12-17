import nodemailer from "nodemailer";
import type { TenantConfig } from "@/lib/tenant-context";
import { isDemoTenant } from "@/lib/demo";
import { icalErrorLabel } from "@/lib/ical-error-labels";
import { htmlToText, senderName } from "@/lib/email-text";
import { BOUNCE_LABELS, type BounceKind } from "@/lib/email-kinds";
import { guestReplyTo, renderGuestEmail, type GuestEmailInputs, type RenderedKind } from "@/lib/email/build";
import type { CancellationInput, PartialCancellationInput, RefundInput } from "@/lib/email/content";
import type { BookingEmailData, DossierEmailData, EmailExtraLine, GuestEmailHost } from "@/lib/email/types";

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

function formatDate(d: Date): string {
  // Dates de séjour stockées en UTC minuit (ADR-0005) : sans timeZone, un serveur à l'ouest de UTC affiche la veille.
  return d.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ─── Template email brandé ──────────────────────────────────────────────────

type EmailLayoutOptions = {
  hotelName: string;
  config?: TenantConfig;
};

function renderEmailLayout(
  { hotelName, config }: EmailLayoutOptions,
  bodyHtml: string,
): string {
  const primary = config?.primaryColor ?? "#1c1917";
  const secondary = config?.secondaryColor ?? "#faf8f5";
  const logoUrl = config?.logoUrl;
  const address = config?.address;
  const phone = config?.phone;
  const contactEmail = config?.email;

  const footerParts: string[] = [];
  if (address) footerParts.push(escapeHtml(address));
  if (phone) footerParts.push(escapeHtml(phone));
  if (contactEmail) footerParts.push(escapeHtml(contactEmail));

  return `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 0; background-color: ${secondary}; font-family: 'Cormorant Garamond', Georgia, 'Times New Roman', serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: ${secondary};">
    <tr>
      <td align="center" style="padding: 40px 16px;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width: 600px; width: 100%;">
          <!-- Header -->
          <tr>
            <td style="padding: 32px 40px; text-align: center; border-bottom: 2px solid ${primary};">
              ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(hotelName)}" style="max-height: 60px; max-width: 200px; margin-bottom: 12px; display: block; margin-left: auto; margin-right: auto;">` : ""}
              <h1 style="margin: 0; font-size: 28px; font-weight: 600; color: ${primary}; letter-spacing: 0.02em;">
                ${escapeHtml(hotelName)}
              </h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="background-color: #ffffff; padding: 40px;">
              ${bodyHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 24px 40px; text-align: center; border-top: 1px solid #e5e5e5;">
              ${footerParts.length > 0 ? `<p style="margin: 0 0 8px 0; font-size: 13px; color: #999; line-height: 1.5;">${footerParts.join(" &middot; ")}</p>` : ""}
              <p style="margin: 0; font-size: 12px; color: #bbb;">
                Propuls&eacute; par <a href="https://directloc.app" style="color: #bbb; text-decoration: underline;">DirectLoc</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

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

// ─── Données de réservation communes ────────────────────────────────────────

const euros = (n: number) => n.toFixed(2).replace(".", ",");

/** Une ligne de tableau par Extra (libellé échappé : saisi par l'hôte). */
function renderExtraRows(extras: EmailExtraLine[] = [], cell: string): string {
  return extras
    .map(
      (x) => `
  <tr>
    <td style="${cell} color: #666;">${escapeHtml(x.label)}${x.quantity > 1 ? ` (${x.quantity} &times; ${euros(x.unitPrice)} &euro;)` : ""}</td>
    <td style="${cell} text-align: right;">${x.total === 0 ? "Offert" : `${euros(x.total)} &euro;`}</td>
  </tr>`,
    )
    .join("");
}

function renderBookingSummaryTable(data: {
  roomName: string;
  checkIn: Date;
  checkOut: Date;
  nights: number;
  totalPrice: string;
  extras?: EmailExtraLine[];
}, totalLabel = "Total pay&eacute;"): string {
  const { roomName, checkIn, checkOut, nights, totalPrice, extras } = data;
  return `
<table style="width: 100%; border-collapse: collapse; margin: 24px 0;">
  <tr>
    <td style="padding: 10px 0; border-bottom: 1px solid #e5e5e5; color: #666; font-size: 15px;">Chambre</td>
    <td style="padding: 10px 0; border-bottom: 1px solid #e5e5e5; text-align: right; font-weight: 600; font-size: 15px;">${escapeHtml(roomName)}</td>
  </tr>
  <tr>
    <td style="padding: 10px 0; border-bottom: 1px solid #e5e5e5; color: #666; font-size: 15px;">Arriv&eacute;e</td>
    <td style="padding: 10px 0; border-bottom: 1px solid #e5e5e5; text-align: right; font-size: 15px;">${formatDate(checkIn)}</td>
  </tr>
  <tr>
    <td style="padding: 10px 0; border-bottom: 1px solid #e5e5e5; color: #666; font-size: 15px;">D&eacute;part</td>
    <td style="padding: 10px 0; border-bottom: 1px solid #e5e5e5; text-align: right; font-size: 15px;">${formatDate(checkOut)}</td>
  </tr>
  <tr>
    <td style="padding: 10px 0; border-bottom: 1px solid #e5e5e5; color: #666; font-size: 15px;">Dur&eacute;e</td>
    <td style="padding: 10px 0; border-bottom: 1px solid #e5e5e5; text-align: right; font-size: 15px;">${nights} nuit${nights > 1 ? "s" : ""}</td>
  </tr>${renderExtraRows(extras, "padding: 10px 0; border-bottom: 1px solid #e5e5e5; font-size: 15px;")}
  <tr>
    <td style="padding: 10px 0; color: #666; font-weight: 600; font-size: 15px;">${totalLabel}</td>
    <td style="padding: 10px 0; text-align: right; font-size: 20px; font-weight: 700;">${escapeHtml(totalPrice)} &euro;</td>
  </tr>
</table>`;
}

const persons = (n?: number) => (n ? ` (${n} pers.)` : "");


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

// ─── 2. Notification admin ──────────────────────────────────────────────────

type AdminNotificationData = DossierEmailData & {
  guestPhone: string | null;
  adminEmail: string;
};

export async function sendAdminNotification(data: AdminNotificationData) {
  const { guestName, guestEmail, guestPhone, checkIn, checkOut, nights, totalPrice, rooms, hotelName, adminEmail, config } = data;
  const row = "padding: 8px 0; font-size: 15px;";
  const roomRows =
    rooms.length === 1
      ? `<tr>
    <td style="${row} color: #666;">Chambre</td>
    <td style="${row} text-align: right;">${escapeHtml(rooms[0].roomName)}</td>
  </tr>`
      : "";

  const body = `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #1a1a1a;">Nouvelle r&eacute;servation pay&eacute;e</h2>
<table style="width: 100%; border-collapse: collapse;">
  <tr>
    <td style="${row} color: #666;">Client</td>
    <td style="${row} text-align: right; font-weight: 600;">${escapeHtml(guestName)}</td>
  </tr>
  <tr>
    <td style="${row} color: #666;">Email</td>
    <td style="${row} text-align: right;">${escapeHtml(guestEmail)}</td>
  </tr>
  ${guestPhone ? `<tr><td style="${row} color: #666;">T&eacute;l&eacute;phone</td><td style="${row} text-align: right;">${escapeHtml(guestPhone)}</td></tr>` : ""}
  ${roomRows}
  <tr>
    <td style="${row} color: #666;">Dates</td>
    <td style="${row} text-align: right;">${formatDate(checkIn)} &rarr; ${formatDate(checkOut)} (${nights} nuit${nights > 1 ? "s" : ""})</td>
  </tr>${rooms
    .map((r) =>
      rooms.length === 1
        ? renderExtraRows(r.extras, row)
        : `
  <tr>
    <td style="${row} font-weight: 600;">${escapeHtml(r.roomName)}${persons(r.guestCount)}</td>
    <td style="${row} text-align: right;">${escapeHtml(r.totalPrice)} &euro;</td>
  </tr>${renderExtraRows(r.extras, `${row} padding-left: 16px;`)}`,
    )
    .join("")}
  <tr>
    <td style="${row} color: #666; font-weight: 600;">Montant</td>
    <td style="${row} text-align: right; font-weight: 700; font-size: 18px;">${escapeHtml(totalPrice)} &euro;</td>
  </tr>
</table>`;

  const html = renderEmailLayout({ hotelName, config }, body);

  await sendEmail({
    tenantId: data.tenantId ?? null,
    to: adminEmail,
    subject: `Nouvelle réservation — ${guestName} (${rooms.map((r) => r.roomName).join(", ")})`,
    html,
    hotelName: `DirectLoc`,
  });
}

// ─── 2b. Alerte admin : paiement reçu sur une réservation annulée ───────────

type PaidAfterCancellationData = BookingEmailData & {
  adminEmail: string;
  stripePaymentId: string;
  /**
   * Dossier en partie annulé (ADR-0012) : chambres annulées par l'hôte pendant le paiement.
   * Les autres sont confirmées ; seule la part de ces chambres est à rembourser.
   */
  cancelledRooms?: { name: string; total: string }[];
};

export async function sendPaidAfterCancellationAlert(data: PaidAfterCancellationData) {
  const { guestName, guestEmail, hotelName, config, adminEmail, stripePaymentId, cancelledRooms } = data;
  const partial = cancelledRooms && cancelledRooms.length > 0;

  const body = partial
    ? `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #b42318;">Paiement re&ccedil;u : une partie du s&eacute;jour est annul&eacute;e</h2>
<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">
  ${escapeHtml(guestName)} (${escapeHtml(guestEmail)}) a pay&eacute; tout son s&eacute;jour, mais
  ${cancelledRooms.map((r) => `<strong>${escapeHtml(r.name)}</strong> (${escapeHtml(r.total)} &euro;)`).join(", ")}
  ${cancelledRooms.length > 1 ? "avaient &eacute;t&eacute; annul&eacute;es" : "avait &eacute;t&eacute; annul&eacute;e"} entre-temps.
  Les autres chambres sont confirm&eacute;es. <strong>Remboursement partiel &agrave; faire depuis la fiche du Dossier (bouton &laquo;&nbsp;Rembourser&nbsp;&raquo;)</strong>
  (paiement <code>${escapeHtml(stripePaymentId)}</code>).
</p>
${renderBookingSummaryTable(data)}`
    : `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #b42318;">Paiement re&ccedil;u sur une r&eacute;servation annul&eacute;e</h2>
<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">
  ${escapeHtml(guestName)} (${escapeHtml(guestEmail)}) a pay&eacute; une r&eacute;servation qui avait &eacute;t&eacute; annul&eacute;e entre-temps.
  La r&eacute;servation reste annul&eacute;e : <strong>remboursez le client depuis la fiche du Dossier (bouton &laquo;&nbsp;Rembourser&nbsp;&raquo;)</strong>
  (paiement <code>${escapeHtml(stripePaymentId)}</code>), ou recr&eacute;ez la r&eacute;servation si la chambre est encore libre.
</p>
${renderBookingSummaryTable(data)}`;

  await sendEmail({
    tenantId: data.tenantId ?? null,
    to: adminEmail,
    subject: partial
      ? `Paiement reçu, une chambre annulée — remboursement partiel à faire via Stripe (${guestName})`
      : `Paiement reçu sur une réservation annulée — remboursez via Stripe (${guestName})`,
    html: renderEmailLayout({ hotelName, config }, body),
    hotelName: `DirectLoc`,
  });
}

// ─── 2c. Réseau des Voisins (ADR-0013) ──────────────────────────────────────

/** Contact de l'autre hôte d'un groupe partagé : faits publics de l'établissement. */
export type NetworkPartner = { name: string; phone: string | null };

type NetworkNoticeData = {
  adminEmail: string;
  /** Tenant destinataire (son nom et sa config habillent l'email). */
  tenantId: string;
  hotelName: string;
  config?: TenantConfig;
  /**
   * receiver : le Voisin qui a obtenu la réservation ; sender : l'hôte qui a orienté le voyageur ;
   * partner : groupe partagé, les deux Dossiers viennent d'être confirmés (échange des contacts).
   */
  role: "receiver" | "sender" | "partner";
  /** L'autre établissement (nom saisi par son hôte : toujours échappé). */
  otherName: string;
  checkIn: Date;
  checkOut: Date;
  /** Groupe partagé entre les deux établissements. */
  shared: boolean;
  /** Nom + téléphone de l'autre hôte (groupe partagé, les deux Dossiers confirmés). */
  partner?: NetworkPartner | null;
};

/**
 * Notification du réseau à un hôte. Jamais de donnée voyageur : l'envoyeur n'apprend que les dates
 * et le Voisin ; le Voisin a déjà le Dossier dans son admin.
 */
export async function sendNetworkNotice(d: NetworkNoticeData) {
  const other = escapeHtml(d.otherName);
  const stay = `du ${formatDate(d.checkIn)} au ${formatDate(d.checkOut)}`;
  const p = (html: string) => `<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">${html}</p>`;
  const partner = d.partner
    ? `<table style="width: 100%; border-collapse: collapse; margin-top: 8px;" data-network-partner>
  <tr><td style="padding: 8px 0; font-size: 15px; color: #666;">Groupe partag&eacute; avec</td><td style="padding: 8px 0; font-size: 15px; text-align: right; font-weight: 600;">${escapeHtml(d.partner.name)}</td></tr>
  <tr><td style="padding: 8px 0; font-size: 15px; color: #666;">T&eacute;l&eacute;phone</td><td style="padding: 8px 0; font-size: 15px; text-align: right;">${d.partner.phone ? escapeHtml(d.partner.phone) : "non renseign&eacute;"}</td></tr>
</table>
${p("Les deux r&eacute;servations sont confirm&eacute;es : vous pouvez vous coordonner pour l&rsquo;accueil du groupe.")}`
    : "";

  let subject: string;
  let body: string;
  if (d.role === "receiver") {
    subject = `Réservation obtenue grâce à ${d.otherName} (réseau DirectLoc)`;
    body = `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #1a1a1a;">R&eacute;servation obtenue gr&acirc;ce &agrave; ${other} (r&eacute;seau DirectLoc)</h2>
${p(`${d.shared ? "Une partie d&rsquo;un groupe" : "Un voyageur"} orient&eacute;${d.shared ? "e" : ""} par <strong>${other}</strong> a r&eacute;serv&eacute; chez vous ${stay}. Le Dossier est dans votre espace DirectLoc.`)}
${partner}`;
  } else if (d.role === "sender") {
    subject = `Réseau DirectLoc : le voyageur orienté vers ${d.otherName} y a réservé`;
    body = `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #1a1a1a;">Votre voyageur a r&eacute;serv&eacute; chez ${other}</h2>
${p(
  d.shared
    ? `Votre &eacute;tablissement ne pouvait pas loger tout le groupe ${stay} : la partie du groupe que vous avez orient&eacute;e vers <strong>${other}</strong> y a r&eacute;serv&eacute;.`
    : `Votre &eacute;tablissement &eacute;tait complet ${stay} : le voyageur que vous avez orient&eacute; vers <strong>${other}</strong> y a r&eacute;serv&eacute;.`,
)}
${p("Le r&eacute;seau DirectLoc garde vos voyageurs chez des h&ocirc;tes ind&eacute;pendants plut&ocirc;t que sur les plateformes.")}
${partner}`;
  } else {
    subject = `Groupe partagé avec ${d.otherName} : les deux réservations sont confirmées`;
    body = `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #1a1a1a;">Groupe partag&eacute; avec ${other}</h2>
${p(`Le groupe ${stay} est r&eacute;parti entre votre &eacute;tablissement et <strong>${other}</strong> (r&eacute;seau DirectLoc).`)}
${partner}`;
  }

  await sendEmail({
    tenantId: d.tenantId,
    to: d.adminEmail,
    subject,
    html: renderEmailLayout({ hotelName: d.hotelName, config: d.config }, body),
    hotelName: "DirectLoc",
  });
}

/** Bilan mensuel du réseau : les seuls chiffres du tenant, jamais de total du réseau ni de donnée voyageur. */
export async function sendNetworkMonthlyReport(d: {
  adminEmail: string;
  tenantId: string;
  hotelName: string;
  config?: TenantConfig;
  /** Libellé du mois, ex. « octobre 2026 ». */
  monthLabel: string;
  sent: number;
  received: number;
  bookings: number;
}) {
  const li = (n: number, one: string, many: string) => `<li style="margin: 0 0 6px 0;"><strong>${n}</strong> ${n > 1 ? many : one}</li>`;
  const body = `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #1a1a1a;">Bilan du r&eacute;seau DirectLoc &mdash; ${escapeHtml(d.monthLabel)}</h2>
<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">Voici l&rsquo;activit&eacute; de <strong>${escapeHtml(d.hotelName)}</strong> dans le r&eacute;seau des voisins le mois dernier.</p>
<ul data-network-report style="margin: 0 0 16px 0; padding-left: 20px; font-size: 15px; line-height: 1.6;">
${li(d.sent, "voyageur orient&eacute; vers un voisin", "voyageurs orient&eacute;s vers un voisin")}
${li(d.received, "voyageur re&ccedil;u d&rsquo;un voisin", "voyageurs re&ccedil;us de voisins")}
${li(d.bookings, "r&eacute;servation confirm&eacute;e gr&acirc;ce au r&eacute;seau", "r&eacute;servations confirm&eacute;es gr&acirc;ce au r&eacute;seau")}
</ul>`;
  await sendEmail({
    tenantId: d.tenantId,
    to: d.adminEmail,
    subject: `Réseau DirectLoc : votre bilan de ${d.monthLabel}`,
    html: renderEmailLayout({ hotelName: d.hotelName, config: d.config }, body),
    hotelName: "DirectLoc",
  });
}

/** Alerte admin : un remboursement a échoué chez Stripe (rien n'est parti), à refaire depuis la fiche du Dossier. */
export async function sendRefundFailedAlert(data: {
  tenantId: string;
  adminEmail: string;
  guestName: string;
  guestEmail: string;
  hotelName: string;
  config?: TenantConfig;
  checkIn: Date;
  checkOut: Date;
  /** En euros, au format « 12.50 ». */
  amount: string;
  reason: string | null;
}) {
  const { guestName, guestEmail, hotelName, config, checkIn, checkOut, adminEmail } = data;
  const amount = euros(parseFloat(data.amount));
  const body = `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #b42318;">Remboursement de ${amount} &euro; &eacute;chou&eacute;</h2>
<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">
  Le remboursement de <strong>${amount} &euro;</strong> pour ${escapeHtml(guestName)} (${escapeHtml(guestEmail)}), s&eacute;jour du ${formatDate(checkIn)} au ${formatDate(checkOut)}, a &eacute;chou&eacute; chez Stripe${data.reason ? ` (motif : <code>${escapeHtml(data.reason)}</code>)` : ""}.
  <strong>Rien n'a &eacute;t&eacute; rembours&eacute;</strong> : refaites-le depuis la fiche du Dossier (bouton &laquo;&nbsp;Rembourser&nbsp;&raquo;) ou contactez le voyageur pour un autre moyen de remboursement.
</p>`;
  await sendEmail({
    tenantId: data.tenantId,
    to: adminEmail,
    subject: `Remboursement de ${amount} € échoué (${guestName})`,
    html: renderEmailLayout({ hotelName, config }, body),
    hotelName: `DirectLoc`,
  });
}

/**
 * Alerte admin : la messagerie du voyageur a refusé un email (webhook Resend `email.bounced`).
 * L'hôte doit le prévenir autrement ; « Renvoyer {cet email} » reste possible depuis la fiche Dossier.
 * Sans tenant (aucun Dossier à cette adresse) : alerte opérateur.
 */
export async function sendEmailBouncedAlert(data: {
  tenantId: string | null;
  adminEmail: string;
  hotelName: string;
  config?: TenantConfig;
  guestName: string | null;
  guestEmail: string;
  guestPhone: string | null;
  checkIn?: Date;
  checkOut?: Date;
  /** Type de l'email refusé (lib/email-kinds.ts) ; absent pour l'opérateur. */
  kind?: BounceKind;
  /** Objet de l'email refusé. */
  subject: string;
  /** Réponse du serveur destinataire. */
  reason: string;
  /** Refus ponctuel (filtre anti-spam…) plutôt qu'adresse inexistante. */
  transient: boolean;
}) {
  const { guestName, guestEmail, guestPhone, hotelName, config, checkIn, checkOut, subject, reason } = data;
  const who = guestName ? `${escapeHtml(guestName)} (${escapeHtml(guestEmail)})` : escapeHtml(guestEmail);
  const stay = checkIn && checkOut ? `, s&eacute;jour du ${formatDate(checkIn)} au ${formatDate(checkOut)}` : "";
  const cause = data.transient
    ? "Sa messagerie a bloqu&eacute; l'email (filtre anti-spam) : l'adresse est valide."
    : "L'adresse semble ne pas exister : demandez au voyageur une autre adresse.";
  const p = '<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">';
  const body = `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #b42318;">Email non d&eacute;livr&eacute;</h2>
${p}L'email ${subject ? `&laquo;&nbsp;${escapeHtml(subject)}&nbsp;&raquo; ` : ""}envoy&eacute; &agrave; ${who}${stay} n'est pas arriv&eacute;. ${cause}</p>
${p}<strong>Pr&eacute;venez le voyageur directement</strong>${guestPhone ? ` (t&eacute;l&eacute;phone : <a href="tel:${escapeHtml(guestPhone.replace(/[^\d+]/g, ""))}">${escapeHtml(guestPhone)}</a>)` : ""}.${data.tenantId ? ` Vous pourrez ensuite lui renvoyer ${escapeHtml(BOUNCE_LABELS[data.kind ?? "other"].resend)} depuis la fiche du Dossier (bouton &laquo;&nbsp;Renvoyer&nbsp;&raquo; du bandeau rouge), ${data.transient ? "par exemple apr&egrave;s qu'il a ajout&eacute; l'exp&eacute;diteur &agrave; ses contacts" : "apr&egrave;s avoir corrig&eacute; son adresse"}. L'alerte reste aussi sur votre accueil tant qu'elle n'est pas trait&eacute;e.` : ""}</p>
${reason ? `<p style="margin: 0; font-size: 13px; color: #666; line-height: 1.5;">R&eacute;ponse du serveur : <code>${escapeHtml(reason)}</code></p>` : ""}`;
  await sendEmail({
    tenantId: data.tenantId,
    to: data.adminEmail,
    subject: `Email non délivré à ${guestName ?? guestEmail}`,
    html: renderEmailLayout({ hotelName, config }, body),
    hotelName: "DirectLoc",
  });
}

/**
 * Alerte admin : un bloc Airbnb/Booking (iCal) chevauche une réservation directe active.
 * Une seule fois par couple bloc/réservation (réservé par `ical_blocks.alerted_booking_id`).
 */
export async function sendIcalConflictAlert(data: {
  tenantId: string;
  adminEmail: string;
  hotelName: string;
  config?: TenantConfig;
  roomName: string;
  sourceName: string;
  summary: string | null;
  blockStart: Date;
  blockEnd: Date;
  guestName: string;
  checkIn: Date;
  checkOut: Date;
  bookingUrl: string;
}) {
  const { hotelName, config, adminEmail, roomName, sourceName, guestName } = data;
  const body = `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #b42318;">Double r&eacute;servation : ${escapeHtml(roomName)}</h2>
<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">
  Le calendrier <strong>${escapeHtml(sourceName)}</strong> bloque ${escapeHtml(roomName)} du ${formatDate(data.blockStart)} au ${formatDate(data.blockEnd)}${data.summary ? ` (&laquo;&nbsp;${escapeHtml(data.summary)}&nbsp;&raquo;)` : ""},
  alors que ${escapeHtml(guestName)} a r&eacute;serv&eacute; en direct du ${formatDate(data.checkIn)} au ${formatDate(data.checkOut)}.
</p>
<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">
  <strong>&Agrave; faire maintenant</strong> : annulez ou relogez l'une des deux r&eacute;servations (sur ${escapeHtml(sourceName)} ou sur votre site), puis pr&eacute;venez le voyageur concern&eacute;.
</p>
<p style="margin: 0 0 16px 0; font-size: 15px;"><a href="${escapeHtml(data.bookingUrl)}">Ouvrir la r&eacute;servation directe</a></p>`;
  await sendEmail({
    tenantId: data.tenantId,
    to: adminEmail,
    subject: `Double réservation — ${roomName} (${sourceName})`,
    html: renderEmailLayout({ hotelName, config }, body),
    hotelName: `DirectLoc`,
  });
}

/**
 * Alerte admin : des sources iCal ne se synchronisent plus depuis plus de 2 h. Un seul email par
 * établissement liste toutes les sources concernées (règles d'envoi dans lib/ical-alerts).
 */
export async function sendIcalSyncBrokenAlert(data: {
  tenantId: string;
  adminEmail: string;
  hotelName: string;
  config?: TenantConfig;
  sources: { sourceName: string; roomName: string; category: string; brokenSince: Date | null }[];
  settingsUrl: string;
}) {
  const { hotelName, config, adminEmail, sources } = data;
  const since = (d: Date | null) =>
    d
      ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })
      : "&mdash;";
  const cell = "padding: 8px 10px; border-bottom: 1px solid #eee; font-size: 14px; vertical-align: top;";
  const head = "padding: 8px 10px; border-bottom: 2px solid #ddd; font-size: 13px; text-align: left; color: #666;";
  const rows = sources
    .map(
      (s) => `<tr>
  <td style="${cell}">${escapeHtml(s.roomName)}</td>
  <td style="${cell}"><strong>${escapeHtml(s.sourceName)}</strong></td>
  <td style="${cell}">${escapeHtml(icalErrorLabel(s.category))}</td>
  <td style="${cell} white-space: nowrap;">${since(s.brokenSince)}</td>
</tr>`,
    )
    .join("");
  const one = sources.length === 1;
  const body = `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #b42318;">Synchro iCal en panne</h2>
<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">
  ${one ? "Un calendrier externe ne peut plus &ecirc;tre lu" : `${sources.length} calendriers externes ne peuvent plus &ecirc;tre lus`} depuis plus de 2&nbsp;heures.
  Tant que c'est le cas, une nouvelle r&eacute;servation faite sur ${one ? "cette plateforme" : "ces plateformes"} ne bloque pas votre site.
</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="width: 100%; border-collapse: collapse; margin: 0 0 16px 0;">
<tr><th style="${head}">Logement</th><th style="${head}">Calendrier</th><th style="${head}">Cause</th><th style="${head}">En panne depuis</th></tr>
${rows}
</table>
<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">
  <strong>&Agrave; v&eacute;rifier</strong> : que l'annonce existe toujours, que le lien iCal n'a pas &eacute;t&eacute; r&eacute;g&eacute;n&eacute;r&eacute; (recopiez-le depuis la plateforme), et qu'il s'ouvre bien dans un navigateur.
  Si la plateforme elle-m&ecirc;me est en panne, la synchro reprendra toute seule.
</p>
<p style="margin: 0 0 16px 0; font-size: 15px;"><a href="${escapeHtml(data.settingsUrl)}">Voir les calendriers externes</a></p>`;
  const what = one ? `${sources[0].sourceName} (${sources[0].roomName})` : `${sources.length} calendriers (${hotelName})`;
  await sendEmail({
    tenantId: data.tenantId,
    to: adminEmail,
    subject: `Synchro iCal en panne — ${what}`,
    html: renderEmailLayout({ hotelName, config }, body),
    hotelName: `DirectLoc`,
  });
}

/**
 * Alerte admin : un voyageur conteste le paiement auprès de sa banque (litige). Une seule fois par
 * litige (réservée par `disputes.alerted_at`). Montant, motif en français, date limite de réponse.
 */
export async function sendDisputeAlert(data: {
  tenantId: string;
  adminEmail: string;
  guestName: string;
  guestEmail: string;
  hotelName: string;
  config?: TenantConfig;
  checkIn: Date;
  checkOut: Date;
  /** En euros, au format « 12.50 ». */
  amount: string;
  /** Motif déjà traduit. */
  reason: string;
  dueBy: Date | null;
  dossierId: string;
}) {
  const { guestName, guestEmail, hotelName, config, checkIn, checkOut, adminEmail } = data;
  const amount = euros(parseFloat(data.amount));
  const due = data.dueBy
    ? data.dueBy.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" })
    : null;
  const body = `
<h2 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #b42318;">Litige : ${amount} &euro; contest&eacute;s par ${escapeHtml(guestName)}</h2>
<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">
  ${escapeHtml(guestName)} (${escapeHtml(guestEmail)}) conteste aupr&egrave;s de sa banque le paiement de <strong>${amount} &euro;</strong> pour le s&eacute;jour du ${formatDate(checkIn)} au ${formatDate(checkOut)}.
  Motif donn&eacute; par la banque : <strong>${escapeHtml(data.reason)}</strong>.
</p>
<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.6;">
  ${due ? `<strong>R&eacute;pondez avant le ${escapeHtml(due)}</strong>` : "<strong>R&eacute;pondez au plus vite</strong>"} : ouvrez la fiche du Dossier de ${escapeHtml(guestName)} dans DirectLoc, puis &laquo;&nbsp;R&eacute;pondre&nbsp;&raquo; (preuves pr&eacute;remplies) ou &laquo;&nbsp;Accepter&nbsp;&raquo;.
  Sans r&eacute;ponse &agrave; temps, la banque donne raison au voyageur et l'argent est repris.
</p>`;
  await sendEmail({
    tenantId: data.tenantId,
    to: adminEmail,
    subject: `Litige : ${amount} € contestés par ${guestName}${due ? ` — réponse avant le ${data.dueBy!.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" })}` : ""}`,
    html: renderEmailLayout({ hotelName, config }, body),
    hotelName: `DirectLoc`,
  });
}

// ─── 6. Reset mot de passe ──────────────────────────────────────────────────

type PasswordResetEmailData = {
  userName: string;
  userEmail: string;
  resetUrl: string;
  hotelName?: string;
  config?: TenantConfig;
  tenantId?: string;
};

export async function sendPasswordResetEmail(data: PasswordResetEmailData) {
  const { userName, userEmail, resetUrl, hotelName, config } = data;
  const displayName = hotelName ?? "DirectLoc";

  const primary = config?.primaryColor ?? "#1c1917";

  const body = `
<h2 style="margin: 0 0 16px 0; font-size: 24px; font-weight: 600; color: #1a1a1a;">R&eacute;initialisation du mot de passe</h2>
<p style="font-size: 15px; color: #333; line-height: 1.6;">Bonjour ${escapeHtml(userName)},</p>
<p style="font-size: 15px; color: #333; line-height: 1.6;">Vous avez demand&eacute; la r&eacute;initialisation de votre mot de passe. Cliquez sur le bouton ci-dessous :</p>
<p style="text-align: center; margin: 32px 0;">
  <a href="${escapeHtml(resetUrl)}" style="display: inline-block; padding: 14px 32px; background-color: ${primary}; color: #ffffff; text-decoration: none; font-size: 16px; font-weight: 600; letter-spacing: 0.02em;">
    R&eacute;initialiser mon mot de passe
  </a>
</p>
<p style="font-size: 13px; color: #999; line-height: 1.5;">Ce lien expire dans 1 heure. Si vous n'avez pas demand&eacute; cette r&eacute;initialisation, ignorez cet email.</p>`;

  const html = renderEmailLayout({ hotelName: displayName, config }, body);

  await sendEmail({
    tenantId: data.tenantId ?? null,
    to: userEmail,
    subject: `Réinitialisation de mot de passe — ${displayName}`,
    html,
    hotelName: displayName,
  });
}

// ─── Site vitrine : demande de rappel d'un hébergeur prospect ───────────────

export async function sendCallbackRequest(data: { name: string; phone: string; place: string; ref?: string }) {
  const to = process.env.OPERATOR_EMAIL ?? fromAddress;
  const html = `<p>Demande de rappel depuis directloc.app :</p>
<ul>
  <li>Nom : <strong>${escapeHtml(data.name)}</strong></li>
  <li>Téléphone : <strong>${escapeHtml(data.phone)}</strong></li>
  ${data.place ? `<li>Hébergement / commune : ${escapeHtml(data.place)}</li>` : ""}
  ${data.ref ? `<li>Partenaire (ref) : <strong>${escapeHtml(data.ref)}</strong></li>` : ""}
</ul>`;
  await sendEmail({ to, subject: `Rappel demandé — ${data.name}`, html, hotelName: "DirectLoc", tenantId: null });
}
