/**
 * Contenu des emails envoyés à l'hôte et à l'opérateur, écrit une fois en blocs, sans style :
 * `host.ts` les met en page aux couleurs de l'admin DirectLoc. Les objets ne changent pas.
 * Tout texte saisi (voyageur, hôte, serveur distant) est échappé ici.
 */
import { BOUNCE_LABELS, type BounceKind } from "@/lib/email-kinds";
import { icalErrorLabel } from "@/lib/ical-error-labels";
import { escapeHtml as e } from "@/lib/email/html";
import { euros, longDate, plural } from "@/lib/email/format";
import type { BookingEmailData, DossierEmailData, EmailExtraLine } from "@/lib/email/types";

export type HostBlock =
  | { type: "p"; html: string }
  /** Lignes « libellé : valeur » ; `strong` met la ligne en avant (montant). */
  | { type: "rows"; rows: HostRow[]; /** Repère `data-…` (tests E2E). */ marker?: string }
  | { type: "button"; label: string; url: string }
  /** Petit texte secondaire (réponse du serveur, expiration d'un lien). */
  | { type: "note"; html: string };

export type HostRow = { label: string; valueHtml: string; strong?: boolean; indent?: boolean };

export type HostEmail = {
  subject: string;
  /** « alert » : titre en rouge (action à faire) ; « info » : simple information. */
  tone: "info" | "alert";
  title: string;
  /** Établissement concerné, sous la marque DirectLoc (un hôte peut en gérer plusieurs). */
  hotelName?: string | null;
  /** Origine de l'admin (`adminOrigin`) : lien du pied ; absente = directloc.app. */
  admin?: string;
  blocks: HostBlock[];
};

/** Ce que tout email hôte peut recevoir pour ses liens vers l'admin. */
type AdminLink = { admin?: string };

const p = (html: string): HostBlock => ({ type: "p", html });
const strong = (s: string) => `<strong>${e(s)}</strong>`;
const quoted = (s: string) => `&laquo;&nbsp;${s}&nbsp;&raquo;`;
const stay = (from: Date, to: Date) => `du ${longDate(from)} au ${longDate(to)}`;
const nights = (n: number) => plural(n, "nuit");
const persons = (n?: number) => (n ? ` (${n} pers.)` : "");

/** Bouton vers une page de l'admin, seulement si l'origine est une URL absolue. */
function adminButton(admin: string | undefined, path: string, label: string): HostBlock[] {
  return admin && /^https?:\/\//.test(admin) ? [{ type: "button", label, url: `${admin}${path}` }] : [];
}

const extraRows = (extras: EmailExtraLine[] = [], indent = false): HostRow[] =>
  extras.map((x) => ({
    label: `${x.label}${x.quantity > 1 ? ` (${x.quantity} × ${euros(x.unitPrice)})` : ""}`,
    valueHtml: x.total === 0 ? "Offert" : e(euros(x.total)),
    indent,
  }));

// ─── Nouvelle réservation payée ─────────────────────────────────────────────

export type NewBookingInput = DossierEmailData & AdminLink & { guestPhone: string | null; dossierId?: string };

export function newBookingContent(d: NewBookingInput): HostEmail {
  const one = d.rooms.length === 1;
  const rows: HostRow[] = [
    { label: "Client", valueHtml: strong(d.guestName) },
    { label: "Email", valueHtml: e(d.guestEmail) },
    ...(d.guestPhone ? [{ label: "Téléphone", valueHtml: e(d.guestPhone) }] : []),
    ...(one ? [{ label: "Chambre", valueHtml: e(d.rooms[0].roomName) }] : []),
    { label: "Dates", valueHtml: `${e(longDate(d.checkIn))} &rarr; ${e(longDate(d.checkOut))} (${nights(d.nights)})` },
    ...d.rooms.flatMap((r) =>
      one
        ? extraRows(r.extras)
        : [{ label: `${r.roomName}${persons(r.guestCount)}`, valueHtml: e(euros(r.totalPrice)) }, ...extraRows(r.extras, true)],
    ),
    { label: "Montant", valueHtml: e(euros(d.totalPrice)), strong: true },
  ];
  return {
    subject: `Nouvelle réservation — ${d.guestName} (${d.rooms.map((r) => r.roomName).join(", ")})`,
    tone: "info",
    title: "Nouvelle réservation payée",
    hotelName: d.hotelName,
    admin: d.admin,
    blocks: [{ type: "rows", rows }, ...(d.dossierId ? adminButton(d.admin, `/admin/dossiers/${d.dossierId}`, "Ouvrir le Dossier") : [])],
  };
}

// ─── Paiement reçu sur une réservation (en partie) annulée ──────────────────

export type PaidAfterCancellationInput = BookingEmailData &
  AdminLink & {
    stripePaymentId: string;
    /** Dossier en partie annulé (ADR-0012) : chambres annulées par l'hôte pendant le paiement. */
    cancelledRooms?: { name: string; total: string }[];
    dossierId?: string;
  };

export function paidAfterCancellationContent(d: PaidAfterCancellationInput): HostEmail {
  const cancelled = d.cancelledRooms ?? [];
  const partial = cancelled.length > 0;
  const who = `${e(d.guestName)} (${e(d.guestEmail)})`;
  const payment = `(paiement <code>${e(d.stripePaymentId)}</code>)`;
  const refund = `depuis la fiche du Dossier (bouton ${quoted("Rembourser")})`;
  const text = partial
    ? `${who} a payé tout son séjour, mais ${cancelled.map((r) => `${strong(r.name)} (${e(euros(r.total))})`).join(", ")} ${cancelled.length > 1 ? "avaient été annulées" : "avait été annulée"} entre-temps. Les autres chambres sont confirmées. <strong>Remboursement partiel à faire ${refund}</strong> ${payment}.`
    : `${who} a payé une réservation qui avait été annulée entre-temps. La réservation reste annulée : <strong>remboursez le client ${refund}</strong> ${payment}, ou recréez la réservation si la chambre est encore libre.`;
  return {
    subject: partial
      ? `Paiement reçu, une chambre annulée — remboursement partiel à faire via Stripe (${d.guestName})`
      : `Paiement reçu sur une réservation annulée — remboursez via Stripe (${d.guestName})`,
    tone: "alert",
    title: partial ? "Paiement reçu : une partie du séjour est annulée" : "Paiement reçu sur une réservation annulée",
    hotelName: d.hotelName,
    admin: d.admin,
    blocks: [
      p(text),
      {
        type: "rows",
        rows: [
          { label: "Chambre", valueHtml: e(d.roomName) },
          { label: "Arrivée", valueHtml: e(longDate(d.checkIn)) },
          { label: "Départ", valueHtml: e(longDate(d.checkOut)) },
          { label: "Durée", valueHtml: nights(d.nights) },
          ...extraRows(d.extras),
          { label: "Total payé", valueHtml: e(euros(d.totalPrice)), strong: true },
        ],
      },
      ...(d.dossierId ? adminButton(d.admin, `/admin/dossiers/${d.dossierId}`, "Ouvrir le Dossier") : []),
    ],
  };
}

// ─── Réseau des Voisins (ADR-0013) ──────────────────────────────────────────

/** Contact de l'autre hôte d'un groupe partagé : faits publics de l'établissement. */
export type NetworkPartner = { name: string; phone: string | null };

export type NetworkNoticeInput = AdminLink & {
  hotelName: string;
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
  /** Dossier du destinataire (receiver seulement : les autres n'ont pas ce Dossier). */
  dossierId?: string;
};

/** Jamais de donnée voyageur : l'envoyeur n'apprend que les dates et le Voisin. */
export function networkNoticeContent(d: NetworkNoticeInput): HostEmail {
  const other = strong(d.otherName);
  const when = stay(d.checkIn, d.checkOut);
  const partner: HostBlock[] = d.partner
    ? [
        {
          type: "rows",
          marker: "network-partner",
          rows: [
            { label: "Groupe partagé avec", valueHtml: strong(d.partner.name) },
            { label: "Téléphone", valueHtml: d.partner.phone ? e(d.partner.phone) : "non renseigné" },
          ],
        },
        p("Les deux réservations sont confirmées : vous pouvez vous coordonner pour l’accueil du groupe."),
      ]
    : [];
  const base = { tone: "info" as const, hotelName: d.hotelName, admin: d.admin };
  if (d.role === "receiver") {
    return {
      ...base,
      subject: `Réservation obtenue grâce à ${d.otherName} (réseau DirectLoc)`,
      title: `Réservation obtenue grâce à ${d.otherName} (réseau DirectLoc)`,
      blocks: [
        p(`${d.shared ? "Une partie d’un groupe orientée" : "Un voyageur orienté"} par ${other} a réservé chez vous ${when}. Le Dossier est dans votre espace DirectLoc.`),
        ...partner,
        ...(d.dossierId ? adminButton(d.admin, `/admin/dossiers/${d.dossierId}`, "Ouvrir le Dossier") : []),
      ],
    };
  }
  if (d.role === "sender") {
    return {
      ...base,
      subject: `Réseau DirectLoc : le voyageur orienté vers ${d.otherName} y a réservé`,
      title: `Votre voyageur a réservé chez ${d.otherName}`,
      blocks: [
        p(
          d.shared
            ? `Votre établissement ne pouvait pas loger tout le groupe ${when} : la partie du groupe que vous avez orientée vers ${other} y a réservé.`
            : `Votre établissement était complet ${when} : le voyageur que vous avez orienté vers ${other} y a réservé.`,
        ),
        p("Le réseau DirectLoc garde vos voyageurs chez des hôtes indépendants plutôt que sur les plateformes."),
        ...partner,
      ],
    };
  }
  return {
    ...base,
    subject: `Groupe partagé avec ${d.otherName} : les deux réservations sont confirmées`,
    title: `Groupe partagé avec ${d.otherName}`,
    blocks: [p(`Le groupe ${when} est réparti entre votre établissement et ${other} (réseau DirectLoc).`), ...partner],
  };
}

export type NetworkReportInput = AdminLink & {
  hotelName: string;
  /** Libellé du mois, ex. « octobre 2026 ». */
  monthLabel: string;
  sent: number;
  received: number;
  bookings: number;
};

/** Bilan mensuel du réseau : les seuls chiffres du tenant, jamais de total du réseau ni de donnée voyageur. */
export function networkReportContent(d: NetworkReportInput): HostEmail {
  const line = (n: number, one: string, many: string) => p(`<strong>${n}</strong> ${n > 1 ? many : one}`);
  return {
    subject: `Réseau DirectLoc : votre bilan de ${d.monthLabel}`,
    tone: "info",
    title: `Bilan du réseau DirectLoc — ${d.monthLabel}`,
    hotelName: d.hotelName,
    admin: d.admin,
    blocks: [
      p(`Voici l’activité de ${strong(d.hotelName)} dans le réseau des voisins le mois dernier.`),
      line(d.sent, "voyageur orienté vers un voisin", "voyageurs orientés vers un voisin"),
      line(d.received, "voyageur reçu d’un voisin", "voyageurs reçus de voisins"),
      line(d.bookings, "réservation confirmée grâce au réseau", "réservations confirmées grâce au réseau"),
    ],
  };
}

// ─── Remboursement échoué ───────────────────────────────────────────────────

export type RefundFailedInput = AdminLink & {
  hotelName: string;
  guestName: string;
  guestEmail: string;
  checkIn: Date;
  checkOut: Date;
  /** En euros, au format « 12.50 ». */
  amount: string;
  reason: string | null;
  dossierId?: string;
};

export function refundFailedContent(d: RefundFailedInput): HostEmail {
  const amount = euros(d.amount);
  return {
    subject: `Remboursement de ${amount} échoué (${d.guestName})`,
    tone: "alert",
    title: `Remboursement de ${amount} échoué`,
    hotelName: d.hotelName,
    admin: d.admin,
    blocks: [
      p(
        `Le remboursement de ${strong(amount)} pour ${e(d.guestName)} (${e(d.guestEmail)}), séjour ${stay(d.checkIn, d.checkOut)}, a échoué chez Stripe${d.reason ? ` (motif : <code>${e(d.reason)}</code>)` : ""}.`,
      ),
      p(`<strong>Rien n'a été remboursé</strong> : refaites-le depuis la fiche du Dossier (bouton ${quoted("Rembourser")}) ou contactez le voyageur pour un autre moyen de remboursement.`),
      ...(d.dossierId ? adminButton(d.admin, `/admin/dossiers/${d.dossierId}`, "Ouvrir le Dossier") : []),
    ],
  };
}

// ─── Email voyageur refusé (webhook Resend) ─────────────────────────────────

export type EmailBouncedInput = AdminLink & {
  /** null : alerte opérateur (aucun Dossier à cette adresse). */
  tenantId: string | null;
  hotelName: string;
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
  dossierId?: string;
};

export function emailBouncedContent(d: EmailBouncedInput): HostEmail {
  const who = d.guestName ? `${e(d.guestName)} (${e(d.guestEmail)})` : e(d.guestEmail);
  const when = d.checkIn && d.checkOut ? `, séjour ${stay(d.checkIn, d.checkOut)}` : "";
  const cause = d.transient
    ? "Sa messagerie a bloqué l'email (filtre anti-spam) : l'adresse est valide."
    : "L'adresse semble ne pas exister : demandez au voyageur une autre adresse.";
  const phone = d.guestPhone ? ` (téléphone : <a href="tel:${e(d.guestPhone.replace(/[^\d+]/g, ""))}">${e(d.guestPhone)}</a>)` : "";
  const resend = d.tenantId
    ? ` Vous pourrez ensuite lui renvoyer ${e(BOUNCE_LABELS[d.kind ?? "other"].resend)} depuis la fiche du Dossier (bouton ${quoted("Renvoyer")} du bandeau rouge), ${d.transient ? "par exemple après qu'il a ajouté l'expéditeur à ses contacts" : "après avoir corrigé son adresse"}. L'alerte reste aussi sur votre accueil tant qu'elle n'est pas traitée.`
    : "";
  return {
    subject: `Email non délivré à ${d.guestName ?? d.guestEmail}`,
    tone: "alert",
    title: "Email non délivré",
    hotelName: d.tenantId ? d.hotelName : null,
    admin: d.admin,
    blocks: [
      p(`L'email ${d.subject ? `${quoted(e(d.subject))} ` : ""}envoyé à ${who}${when} n'est pas arrivé. ${cause}`),
      p(`<strong>Prévenez le voyageur directement</strong>${phone}.${resend}`),
      ...(d.tenantId && d.dossierId ? adminButton(d.admin, `/admin/dossiers/${d.dossierId}`, "Ouvrir le Dossier") : []),
      ...(d.reason ? [{ type: "note" as const, html: `Réponse du serveur : <code>${e(d.reason)}</code>` }] : []),
    ],
  };
}

// ─── iCal ────────────────────────────────────────────────────────────────────

export type IcalConflictInput = AdminLink & {
  hotelName: string;
  roomName: string;
  sourceName: string;
  summary: string | null;
  blockStart: Date;
  blockEnd: Date;
  guestName: string;
  checkIn: Date;
  checkOut: Date;
  bookingId: string;
};

export function icalConflictContent(d: IcalConflictInput): HostEmail {
  return {
    subject: `Double réservation — ${d.roomName} (${d.sourceName})`,
    tone: "alert",
    title: `Double réservation : ${d.roomName}`,
    hotelName: d.hotelName,
    admin: d.admin,
    blocks: [
      p(
        `Le calendrier ${strong(d.sourceName)} bloque ${e(d.roomName)} ${stay(d.blockStart, d.blockEnd)}${d.summary ? ` (${quoted(e(d.summary))})` : ""}, alors que ${e(d.guestName)} a réservé en direct ${stay(d.checkIn, d.checkOut)}.`,
      ),
      p(`<strong>À faire maintenant</strong> : annulez ou relogez l'une des deux réservations (sur ${e(d.sourceName)} ou sur votre site), puis prévenez le voyageur concerné.`),
      ...adminButton(d.admin, `/admin/reservations/${d.bookingId}`, "Ouvrir la réservation directe"),
    ],
  };
}

export type IcalSyncBrokenInput = AdminLink & {
  hotelName: string;
  sources: { sourceName: string; roomName: string; category: string; brokenSince: Date | null }[];
};

export function icalSyncBrokenContent(d: IcalSyncBrokenInput): HostEmail {
  const since = (x: Date | null) =>
    x ? `en panne depuis le ${x.toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}` : "";
  const one = d.sources.length === 1;
  const what = one ? `${d.sources[0].sourceName} (${d.sources[0].roomName})` : `${d.sources.length} calendriers (${d.hotelName})`;
  return {
    subject: `Synchro iCal en panne — ${what}`,
    tone: "alert",
    title: "Synchro iCal en panne",
    hotelName: d.hotelName,
    admin: d.admin,
    blocks: [
      p(
        `${one ? "Un calendrier externe ne peut plus être lu" : `${d.sources.length} calendriers externes ne peuvent plus être lus`} depuis plus de 2&nbsp;heures. Tant que c'est le cas, une nouvelle réservation faite sur ${one ? "cette plateforme" : "ces plateformes"} ne bloque pas votre site.`,
      ),
      {
        type: "rows",
        rows: d.sources.map((s) => ({
          label: `${s.roomName} · ${s.sourceName}`,
          valueHtml: `${e(icalErrorLabel(s.category))}${s.brokenSince ? `<br><span style="font-size:13px;">${e(since(s.brokenSince))}</span>` : ""}`,
        })),
      },
      p(
        `<strong>À vérifier</strong> : que l'annonce existe toujours, que le lien iCal n'a pas été régénéré (recopiez-le depuis la plateforme), et qu'il s'ouvre bien dans un navigateur. Si la plateforme elle-même est en panne, la synchro reprendra toute seule.`,
      ),
      ...adminButton(d.admin, "/admin/parametres?tab=calendriers", "Voir les calendriers externes"),
    ],
  };
}

// ─── Litige ──────────────────────────────────────────────────────────────────

export type DisputeInput = AdminLink & {
  hotelName: string;
  guestName: string;
  guestEmail: string;
  checkIn: Date;
  checkOut: Date;
  /** En euros, au format « 12.50 ». */
  amount: string;
  /** Motif déjà traduit. */
  reason: string;
  dueBy: Date | null;
  dossierId: string;
};

export function disputeContent(d: DisputeInput): HostEmail {
  const amount = euros(d.amount);
  const due = d.dueBy
    ? d.dueBy.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" })
    : null;
  const dueShort = d.dueBy?.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" });
  return {
    subject: `Litige : ${amount} contestés par ${d.guestName}${dueShort ? ` — réponse avant le ${dueShort}` : ""}`,
    tone: "alert",
    title: `Litige : ${amount} contestés par ${d.guestName}`,
    hotelName: d.hotelName,
    admin: d.admin,
    blocks: [
      p(
        `${e(d.guestName)} (${e(d.guestEmail)}) conteste auprès de sa banque le paiement de ${strong(amount)} pour le séjour ${stay(d.checkIn, d.checkOut)}. Motif donné par la banque : ${strong(d.reason)}.`,
      ),
      p(
        `${due ? `<strong>Répondez avant le ${e(due)}</strong>` : "<strong>Répondez au plus vite</strong>"} : ouvrez la fiche du Dossier de ${e(d.guestName)} dans DirectLoc, puis ${quoted("Répondre")} (preuves préremplies) ou ${quoted("Accepter")}. Sans réponse à temps, la banque donne raison au voyageur et l'argent est repris.`,
      ),
      ...adminButton(d.admin, `/admin/dossiers/${d.dossierId}`, "Ouvrir le Dossier"),
    ],
  };
}

// ─── Compte et plateforme ───────────────────────────────────────────────────

export type PasswordResetInput = { userName: string; resetUrl: string; hotelName?: string };

export function passwordResetContent(d: PasswordResetInput): HostEmail {
  return {
    subject: `Réinitialisation de mot de passe — ${d.hotelName ?? "DirectLoc"}`,
    tone: "info",
    title: "Réinitialisation du mot de passe",
    hotelName: d.hotelName,
    blocks: [
      p(`Bonjour ${e(d.userName)},`),
      p("Vous avez demandé la réinitialisation de votre mot de passe. Le bouton ci-dessous vous permet d’en choisir un nouveau."),
      { type: "button", label: "Réinitialiser mon mot de passe", url: d.resetUrl },
      { type: "note", html: "Ce lien expire dans 1 heure. Si vous n'avez pas demandé cette réinitialisation, ignorez cet email." },
    ],
  };
}

export type CallbackRequestInput = { name: string; phone: string; place: string; ref?: string };

/** Demande de rappel d'un hébergeur prospect (site vitrine) : destinée à l'opérateur. */
export function callbackRequestContent(d: CallbackRequestInput): HostEmail {
  return {
    subject: `Rappel demandé — ${d.name}`,
    tone: "info",
    title: "Demande de rappel",
    blocks: [
      p("Un hébergeur demande à être rappelé, depuis le site directloc.app."),
      {
        type: "rows",
        rows: [
          { label: "Nom", valueHtml: strong(d.name) },
          { label: "Téléphone", valueHtml: strong(d.phone) },
          ...(d.place ? [{ label: "Hébergement / commune", valueHtml: e(d.place) }] : []),
          ...(d.ref ? [{ label: "Partenaire (ref)", valueHtml: strong(d.ref) }] : []),
        ],
      },
    ],
  };
}
