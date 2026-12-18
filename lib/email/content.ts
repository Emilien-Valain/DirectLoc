/**
 * Contenu des emails voyageur, décrit UNE fois et indépendamment du monde : une liste de blocs
 * que `build.ts` met en forme avec le monde de l'hôte. Aucun bloc sans donnée. Pur.
 */
import type { TenantConfig } from "@/lib/tenant-context";
import { escapeHtml as e } from "@/lib/email/html";
import { arrivalDay, dayMonth, euros, fullDate, inDays, plural, stayRange } from "@/lib/email/format";
import { hostParagraphs } from "@/lib/email/messages";
import type { DossierEmailData, GuestEmailHost } from "@/lib/email/types";
import { cap, g, thisUnit, unitWord, vocabulary, type Unit } from "@/lib/vocabulary";

export type RecapItem =
  | { kind: "row"; label: string; value: string; sub?: string | null }
  | { kind: "room"; num: number | null; name: string; people: string | null; price: string | null }
  | { kind: "opt"; label: string; price: string }
  | { kind: "total"; label: string; value: string };

/** Textes en clair (échappés au rendu) sauf les champs `…Html`. */
export type Block =
  | { type: "title"; eyebrow: string; text: string; two: [string, string] | null; leadHtml: string; negative?: boolean }
  | { type: "recap"; title: string | null; items: RecapItem[] }
  | { type: "message"; title: string; paragraphsHtml: string[]; sign: string }
  | { type: "facts"; title: string | null; pairs: { label: string; valueHtml: string }[] }
  | { type: "button"; introHtml: string | null; label: string; url: string }
  | { type: "text"; html: string };

export type EmailContent = {
  /** Aperçu affiché par la messagerie après l'objet : court et fidèle au contenu. */
  preheader: string;
  /** Tampon de l'en-tête des mondes qui en ont un (Carte postale). */
  stamp: { label: string; value: string } | null;
  blocks: Block[];
};

const strong = (html: string) => `<strong style="font-weight:700;">${html}</strong>`;

const firstName = (d: GuestEmailHost) => d.guestFirstName?.trim() || d.guestName;

const config = (d: GuestEmailHost): TenantConfig => d.config ?? {};

/** Vocabulaire choisi par l'hôte (« la résidence », « logements »…). */
const vocab = (d: GuestEmailHost, roomNames: string[] = []) => vocabulary(config(d), roomNames);
const unitOf = (d: DossierEmailData): Unit => vocab(d, d.rooms.map((r) => r.roomName)).unit;

/** « Arrivée / Départ / Durée », heures de l'hôte en sous-ligne quand il les a saisies. */
function stayRows(d: DossierEmailData, prefix = ""): RecapItem[] {
  const c = config(d);
  return [
    { kind: "row", label: `Arrivée${prefix}`, value: fullDate(d.checkIn), sub: c.checkInTime ? `à partir de ${c.checkInTime}` : null },
    { kind: "row", label: `Départ${prefix}`, value: fullDate(d.checkOut), sub: c.checkOutTime ? `avant ${c.checkOutTime}` : null },
    { kind: "row", label: "Durée", value: plural(d.nights, "nuit") },
  ];
}

/** Chambres sans détail (annulation) : nom et prix éventuel, numérotées s'il y en a plusieurs. */
const namedRooms = (rooms: { name: string; total?: string }[]): RecapItem[] =>
  rooms.map((r, i) => ({ kind: "room", num: rooms.length > 1 ? i + 1 : null, name: r.name, people: null, price: r.total ? euros(r.total) : null }));

/** Une ligne par chambre (numérotée s'il y en a plusieurs), puis ses options avec prix. */
function roomItems(d: DossierEmailData, withPrice: boolean): RecapItem[] {
  const many = d.rooms.length > 1;
  return d.rooms.flatMap((r, i): RecapItem[] => [
    {
      kind: "room",
      num: many ? i + 1 : null,
      name: r.roomName,
      people: r.guestCount ? `${r.guestCount} pers.` : null,
      price: withPrice ? euros(r.totalPrice) : null,
    },
    ...(withPrice
      ? (r.extras ?? []).map((x): RecapItem => ({
          kind: "opt",
          label: x.quantity > 1 ? `${x.label} · ${x.quantity} × ${euros(x.unitPrice)}` : x.label,
          price: x.total === 0 ? "Offert" : euros(x.total),
        }))
      : []),
  ]);
}

/** « Gare de Dinan : 10 min » → libellé + valeur ; sans « : », libellé « Accès ». */
function accessPairs(c: TenantConfig) {
  return (c.accessLines ?? [])
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf(":");
      return i > 0 && i < line.length - 1
        ? { label: line.slice(0, i).trim(), valueHtml: e(line.slice(i + 1).trim()) }
        : { label: "Accès", valueHtml: e(line) };
    });
}

function messageBlock(d: DossierEmailData, general: string | null | undefined, withRooms: boolean): Block[] {
  const paragraphsHtml = hostParagraphs(general, d, withRooms);
  return paragraphsHtml.length ? [{ type: "message", title: `Un mot ${vocab(d).place.of}`, paragraphsHtml, sign: d.hotelName }] : [];
}

function accessBlock(d: DossierEmailData): Block[] {
  const pairs = accessPairs(config(d));
  return pairs.length ? [{ type: "facts", title: "Pour venir", pairs }] : [];
}

/** Le Reply-To est toujours l'hôte (son email de contact, sinon celui de son compte). */
const replyBlock = (d: GuestEmailHost): Block => ({
  type: "text",
  html: `Une question ? Répondez simplement à cet email : votre message arrive directement à ${e(d.hotelName)}.`,
});

/** « Total payé » seulement si le Dossier a été payé en ligne (saisie admin « Sur place » : « Total du séjour »). */
const totalLabel = (d: DossierEmailData) => (d.paidOnline === false ? "Total du séjour" : "Total payé");

const pricedRecap = (d: DossierEmailData, label: string): Block => ({
  type: "recap",
  title: "Votre séjour",
  items: [...stayRows(d), ...roomItems(d, true), { kind: "total", label, value: euros(d.totalPrice) }],
});

const stayPreheader = (d: DossierEmailData) => `Séjour ${stayRange(d.checkIn, d.checkOut)} · ${d.rooms.length} ${unitWord(unitOf(d), d.rooms.length)} · ${euros(d.totalPrice)}`;

const arrivalStamp = (d: { checkIn: Date }) => ({ label: "Arrivée", value: dayMonth(d.checkIn) });

const greetTitle = (d: DossierEmailData, now: Date) => {
  const day = arrivalDay(d.checkIn, now);
  const first = firstName(d);
  return { text: `À ${day}, ${first}.`, two: [`À ${day},`, `${first}.`] as [string, string] };
};

// ─── 1. Confirmation ──────────────────────────────────────────────────────────

export type ConfirmationInput = DossierEmailData & { confirmationMessage?: string };

export function confirmationContent(d: ConfirmationInput, now: Date = new Date()): EmailContent {
  return {
    preheader: stayPreheader(d),
    stamp: arrivalStamp(d),
    blocks: [
      {
        type: "title",
        eyebrow: "Réservation confirmée",
        ...greetTitle(d, now),
        leadHtml: `Votre réservation à ${strong(e(d.hotelName))} est confirmée. Voici le récapitulatif de votre séjour.`,
      },
      pricedRecap(d, totalLabel(d)),
      ...messageBlock(d, d.confirmationMessage, true),
      ...accessBlock(d),
      replyBlock(d),
    ],
  };
}

// ─── 2. Modification par l'hôte ───────────────────────────────────────────────

export function modificationContent(d: DossierEmailData): EmailContent {
  return {
    preheader: `Nouveau récapitulatif : ${stayRange(d.checkIn, d.checkOut)} · ${euros(d.totalPrice)}`,
    stamp: arrivalStamp(d),
    blocks: [
      {
        type: "title",
        eyebrow: "Réservation modifiée",
        text: "Votre séjour a été modifié.",
        two: ["Votre séjour", "a été modifié."],
        leadHtml: `${strong(e(d.hotelName))} a mis à jour votre réservation. Voici le nouveau récapitulatif.`,
      },
      pricedRecap(d, "Total du séjour"),
      replyBlock(d),
    ],
  };
}

// ─── 3. Lien de paiement ──────────────────────────────────────────────────────

export type PaymentLinkInput = DossierEmailData & { url: string };

export function paymentLinkContent(d: PaymentLinkInput): EmailContent {
  const url = e(d.url);
  return {
    preheader: `Montant à régler : ${euros(d.totalPrice)} · séjour ${stayRange(d.checkIn, d.checkOut)}`,
    stamp: arrivalStamp(d),
    blocks: [
      {
        type: "title",
        eyebrow: "Paiement en ligne",
        text: "Votre réservation à régler.",
        two: ["Votre réservation", "à régler."],
        leadHtml: `${strong(e(d.hotelName))} a enregistré votre réservation. Vous pouvez la régler en ligne, par carte, en toute sécurité.`,
      },
      pricedRecap(d, "Montant à régler"),
      { type: "button", introHtml: null, label: "Payer ma réservation", url: d.url },
      {
        type: "text",
        // Texte du lien = l'URL elle-même (délivrabilité : jamais un lien qui cache sa destination).
        html: `Le bouton ne fonctionne pas ? Copiez ce lien dans votre navigateur : <a href="${url}" style="color:inherit;word-break:break-all;">${url}</a><br>Si la réservation change d'ici là, la page de paiement affiche toujours le montant à jour.`,
      },
      replyBlock(d),
    ],
  };
}

// ─── 4. Annulation ────────────────────────────────────────────────────────────

export type CancellationInput = GuestEmailHost & {
  checkIn: Date;
  checkOut: Date;
  /** Chambres annulées (une seule pour une réservation simple). */
  roomNames: string[];
  reason: "admin" | "payment_expired";
};

export function cancellationContent(d: CancellationInput): EmailContent {
  const range = stayRange(d.checkIn, d.checkOut);
  const expired = d.reason === "payment_expired";
  return {
    preheader: expired ? `Paiement non finalisé : votre réservation ${range} n'a pas été enregistrée.` : `Votre réservation ${range} a été annulée par l'établissement.`,
    stamp: null,
    blocks: [
      expired
        ? {
            type: "title",
            eyebrow: "Réservation annulée",
            text: "Votre réservation n'a pas été finalisée.",
            two: null,
            leadHtml: `Le paiement n'a pas été finalisé dans le délai imparti : votre réservation ${e(range)} à ${strong(e(d.hotelName))} n'a pas été enregistrée.`,
            negative: true,
          }
        : {
            type: "title",
            eyebrow: "Réservation annulée",
            text: "Votre réservation est annulée.",
            two: null,
            leadHtml: `${strong(e(d.hotelName))} a annulé votre réservation ${e(range)}.`,
            negative: true,
          },
      {
        type: "recap",
        title: null,
        items: [
          { kind: "row", label: "Arrivée prévue", value: fullDate(d.checkIn) },
          { kind: "row", label: "Départ prévu", value: fullDate(d.checkOut) },
          ...namedRooms(d.roomNames.map((name) => ({ name }))),
          { kind: "row", label: "Motif", value: expired ? "Paiement non finalisé" : "Annulée par l'établissement" },
        ],
      },
      replyBlock(d),
    ],
  };
}

// ─── 5. Annulation partielle ──────────────────────────────────────────────────

export type PartialCancellationInput = GuestEmailHost & {
  checkIn: Date;
  checkOut: Date;
  cancelledRooms: { name: string; total: string }[];
  keptRooms: { name: string; total: string }[];
  /** Somme des chambres maintenues. */
  newTotal: string;
};

export function partialCancellationContent(d: PartialCancellationInput): EmailContent {
  const many = d.cancelledRooms.length > 1;
  const range = stayRange(d.checkIn, d.checkOut);
  const u = vocab(d, [...d.cancelledRooms, ...d.keptRooms].map((r) => r.name)).unit;
  const cancelled = (n: number) => `${cap(unitWord(u, n))} ${g(u, "annulé", "annulée")}${n > 1 ? "s" : ""}`;
  return {
    preheader: `${many ? `Des ${u.many} ${g(u, "annulés", "annulées")}` : `${cap(g(u, "un", "une"))} ${u.one} ${g(u, "annulé", "annulée")}`}, le reste de votre séjour ${range} est maintenu.`,
    stamp: null,
    blocks: [
      {
        type: "title",
        eyebrow: "Annulation partielle",
        text: "Une partie de votre réservation est annulée.",
        two: null,
        leadHtml: `${strong(e(d.hotelName))} a annulé ${many ? `des ${u.many}` : `${g(u, "un", "une")} ${u.one}`} de votre réservation ${e(range)}. Le reste de votre séjour est maintenu.`,
        negative: true,
      },
      { type: "recap", title: cancelled(d.cancelledRooms.length), items: namedRooms(d.cancelledRooms) },
      {
        type: "recap",
        title: `${cap(unitWord(u, d.keptRooms.length))} ${g(u, "maintenu", "maintenue")}${d.keptRooms.length > 1 ? "s" : ""}`,
        items: [...namedRooms(d.keptRooms), { kind: "total", label: "Nouveau total", value: euros(d.newTotal) }],
      },
      {
        type: "text",
        html: `Si vous aviez déjà payé ${many ? `ces ${u.many}` : thisUnit(u)}, le remboursement est effectué directement par l'établissement.`,
      },
      replyBlock(d),
    ],
  };
}

// ─── 6. Remboursement ─────────────────────────────────────────────────────────

export type RefundInput = GuestEmailHost & { checkIn: Date; checkOut: Date; /** En euros. */ amount: number };

export function refundContent(d: RefundInput): EmailContent {
  const amount = euros(d.amount);
  return {
    preheader: `${amount} remboursés sur la carte utilisée pour le paiement.`,
    stamp: null,
    blocks: [
      {
        type: "title",
        eyebrow: "Remboursement",
        text: `${amount} remboursés.`,
        two: null,
        leadHtml: `${strong(e(d.hotelName))} vous rembourse ${strong(amount)} pour votre réservation ${e(stayRange(d.checkIn, d.checkOut))}.`,
      },
      {
        type: "text",
        html: "Le montant est rendu sur la carte utilisée pour le paiement. Selon votre banque, il apparaît sur votre compte sous 5 à 10 jours ouvrés.",
      },
      replyBlock(d),
    ],
  };
}

// ─── 7. Rappel avant l'arrivée ────────────────────────────────────────────────

export type ReminderInput = DossierEmailData & { daysUntil: number };

export function reminderContent(d: ReminderInput, now: Date = new Date()): EmailContent {
  const c = config(d);
  const when = inDays(d.daysUntil);
  const pairs = [
    ...(c.address?.trim() ? [{ label: "Adresse", valueHtml: e(c.address.trim()).replace(/\r?\n/g, "<br>") }] : []),
    ...accessPairs(c),
    ...(c.phone?.trim() ? [{ label: "Téléphone", valueHtml: e(c.phone.trim()) }] : []),
  ];
  return {
    preheader: `Arrivée ${fullDate(d.checkIn)}${c.checkInTime ? ` à partir de ${c.checkInTime}` : ""}${c.address ? ` · ${c.address.split(/\r?\n/)[0]}` : ""}`,
    stamp: arrivalStamp(d),
    blocks: [
      {
        type: "title",
        eyebrow: `Votre séjour ${when}`,
        ...greetTitle(d, now),
        leadHtml: `Votre séjour à ${strong(e(d.hotelName))} commence ${when}. Voici l'essentiel pour arriver sereinement.`,
      },
      { type: "recap", title: "Votre séjour", items: [...stayRows(d), ...roomItems(d, false)] },
      ...messageBlock(d, c.reminderMessage, true),
      ...(pairs.length ? [{ type: "facts", title: "Pour venir", pairs } as Block] : []),
      replyBlock(d),
    ],
  };
}

// ─── 8. Remerciement après le séjour ──────────────────────────────────────────

export type ThankYouInput = DossierEmailData & { invoiceNumber?: string };

export function thankYouContent(d: ThankYouInput): EmailContent {
  const c = config(d);
  const first = firstName(d);
  const pairs = [
    { label: "Séjour", valueHtml: e(stayRange(d.checkIn, d.checkOut)) },
    { label: cap(unitWord(unitOf(d), d.rooms.length)), valueHtml: d.rooms.map((r) => e(r.roomName)).join(", ") },
    ...(d.invoiceNumber ? [{ label: "Facture", valueHtml: `n°&nbsp;${e(d.invoiceNumber)}, en pièce jointe (PDF)` }] : []),
  ];
  return {
    preheader: d.invoiceNumber ? `Votre facture ${d.invoiceNumber} est jointe à cet email.` : `Merci pour votre séjour à ${d.hotelName}.`,
    stamp: null,
    blocks: [
      {
        type: "title",
        eyebrow: "Merci pour votre séjour",
        text: `Merci, ${first}.`,
        two: ["Merci,", `${first}.`],
        leadHtml: `Nous espérons que votre séjour à ${strong(e(d.hotelName))} a été agréable.`,
      },
      { type: "facts", title: null, pairs },
      ...messageBlock(d, c.postStayMessage, false),
      ...(c.reviewUrl?.trim()
        ? [{ type: "button", introHtml: "Votre avis aide d'autres voyageurs à nous trouver et à réserver en direct.", label: "Laisser un avis", url: c.reviewUrl.trim() } as Block]
        : []),
      replyBlock(d),
    ],
  };
}

// ─── 9–10. Facture et avoir (PDF en pièce jointe) ─────────────────────────────

export type InvoiceInput = GuestEmailHost & { number: string };

export function invoiceContent(d: InvoiceInput): EmailContent {
  return {
    preheader: `Facture n° ${d.number} en pièce jointe (PDF).`,
    stamp: null,
    blocks: [
      {
        type: "title",
        eyebrow: "Facture",
        text: "Votre facture.",
        two: null,
        leadHtml: `Vous trouverez en pièce jointe la facture n°&nbsp;${e(d.number)} de votre séjour à ${strong(e(d.hotelName))}.`,
      },
      replyBlock(d),
    ],
  };
}

export type CreditNoteInput = GuestEmailHost & { number: string; invoiceNumber: string };

export function creditNoteContent(d: CreditNoteInput): EmailContent {
  return {
    preheader: `Avoir n° ${d.number} en pièce jointe (PDF).`,
    stamp: null,
    blocks: [
      {
        type: "title",
        eyebrow: "Avoir",
        text: "Votre avoir.",
        two: null,
        leadHtml: `Vous trouverez en pièce jointe l'avoir n°&nbsp;${e(d.number)}, qui corrige la facture n°&nbsp;${e(d.invoiceNumber)} de votre séjour à ${strong(e(d.hotelName))}. Conservez-le avec votre facture.`,
      },
      replyBlock(d),
    ],
  };
}
