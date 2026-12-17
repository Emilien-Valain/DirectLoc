/**
 * Contenu des emails voyageur, décrit UNE fois et indépendamment du monde : une liste de blocs
 * que `build.ts` met en forme avec le monde de l'hôte. Aucun bloc sans donnée. Pur.
 */
import type { TenantConfig } from "@/lib/tenant-context";
import { escapeHtml as e } from "@/lib/email/html";
import { arrivalDay, dayMonth, euros, fullDate, plural, stayRange } from "@/lib/email/format";
import { hostParagraphs } from "@/lib/email/messages";
import type { DossierEmailData } from "@/lib/email/types";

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

const firstName = (d: DossierEmailData) => d.guestFirstName?.trim() || d.guestName;

const config = (d: DossierEmailData): TenantConfig => d.config ?? {};

/** « Arrivée / Départ / Durée », heures de l'hôte en sous-ligne quand il les a saisies. */
function stayRows(d: DossierEmailData, prefix = ""): RecapItem[] {
  const c = config(d);
  return [
    { kind: "row", label: `Arrivée${prefix}`, value: fullDate(d.checkIn), sub: c.checkInTime ? `à partir de ${c.checkInTime}` : null },
    { kind: "row", label: `Départ${prefix}`, value: fullDate(d.checkOut), sub: c.checkOutTime ? `avant ${c.checkOutTime}` : null },
    { kind: "row", label: "Durée", value: plural(d.nights, "nuit") },
  ];
}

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
  return paragraphsHtml.length ? [{ type: "message", title: "Un mot de la maison", paragraphsHtml, sign: d.hotelName }] : [];
}

function accessBlock(d: DossierEmailData): Block[] {
  const pairs = accessPairs(config(d));
  return pairs.length ? [{ type: "facts", title: "Pour venir", pairs }] : [];
}

/** Le Reply-To est toujours l'hôte (son email de contact, sinon celui de son compte). */
const replyBlock = (d: DossierEmailData): Block => ({
  type: "text",
  html: `Une question ? Répondez simplement à cet email : votre message arrive directement à ${e(d.hotelName)}.`,
});

export type ConfirmationInput = DossierEmailData & { confirmationMessage?: string };

export function confirmationContent(d: ConfirmationInput, now: Date = new Date()): EmailContent {
  const day = arrivalDay(d.checkIn, now);
  const first = firstName(d);
  return {
    preheader: `Séjour ${stayRange(d.checkIn, d.checkOut)} · ${plural(d.rooms.length, "chambre")} · ${euros(d.totalPrice)}`,
    stamp: { label: "Arrivée", value: dayMonth(d.checkIn) },
    blocks: [
      {
        type: "title",
        eyebrow: "Réservation confirmée",
        text: `À ${day}, ${first}.`,
        two: [`À ${day},`, `${first}.`],
        leadHtml: `Votre réservation à ${strong(e(d.hotelName))} est confirmée. Voici le récapitulatif de votre séjour.`,
      },
      {
        type: "recap",
        title: "Votre séjour",
        items: [...stayRows(d), ...roomItems(d, true), { kind: "total", label: "Total payé", value: euros(d.totalPrice) }],
      },
      ...messageBlock(d, d.confirmationMessage, true),
      ...accessBlock(d),
      replyBlock(d),
    ],
  };
}
