/**
 * Messages personnalisés de l'hôte (confirmation, rappel, après séjour, message par chambre) :
 * variables remplies (`fillTemplate` + `emailVariables`, infos pratiques de chaque chambre),
 * puis échappés avec les retours à la ligne. Pur.
 */
import { emailVariables, fillTemplate, type EmailTemplateContext } from "@/lib/email-template";
import { nl2br } from "@/lib/email/html";
import type { DossierEmailData, RoomEmailData } from "@/lib/email/types";

export const stayOf = (d: DossierEmailData) => ({
  guestName: d.guestName,
  guestFirstName: d.guestFirstName,
  checkIn: d.checkIn,
  checkOut: d.checkOut,
  nights: d.nights,
  hotelName: d.hotelName,
  config: d.config,
});

/** Contexte des messages généraux de l'hôte : une chambre = comme avant ; plusieurs = noms joints, personnes et lits additionnés. */
export function generalContext(d: DossierEmailData) {
  if (d.rooms.length === 1) return { ...stayOf(d), ...d.rooms[0] };
  const sum = (f: (r: RoomEmailData) => number | null | undefined) =>
    d.rooms.every((r) => f(r) != null) ? d.rooms.reduce((a, r) => a + (f(r) as number), 0) : undefined;
  // Infos pratiques : pour chaque clé, la première valeur renseignée (les messages de chambre voient les leurs).
  const roomInfo: Record<string, string> = {};
  for (const r of d.rooms) for (const [k, v] of Object.entries(r.roomInfo ?? {})) if (v && !roomInfo[k]) roomInfo[k] = v;
  for (const r of d.rooms) for (const k of Object.keys(r.roomInfo ?? {})) roomInfo[k] ??= "";
  return {
    ...stayOf(d),
    roomName: d.rooms.map((r) => r.roomName).join(", "),
    guestCount: sum((r) => r.guestCount),
    roomCapacity: sum((r) => r.roomCapacity),
    roomBeds: sum((r) => r.roomBeds) ?? null,
    roomInfo,
  };
}


/** Texte saisi par l'hôte, variables remplies ; vide → null. Non échappé. */
export function fillMessage(text: string | null | undefined, ctx: EmailTemplateContext): string | null {
  if (!text?.trim()) return null;
  return fillTemplate(text.trim(), emailVariables(ctx));
}

/**
 * Paragraphes HTML (échappés, `<br>` conservés) du bloc « Un mot de la maison » : le message
 * général avec le contexte du Dossier, puis, si `withRooms`, le message de chaque chambre avec
 * les variables de CETTE chambre, précédé de son nom.
 */
export function hostParagraphs(general: string | null | undefined, d: DossierEmailData, withRooms: boolean): string[] {
  const out: string[] = [];
  const g = fillMessage(general, generalContext(d));
  if (g) out.push(nl2br(g));
  if (withRooms) {
    for (const r of d.rooms) {
      const m = fillMessage(r.roomMessage, { ...stayOf(d), ...r });
      if (m) out.push(`${nl2br(r.roomName)} : ${nl2br(m)}`);
    }
  }
  return out;
}

export type { RoomEmailData };
