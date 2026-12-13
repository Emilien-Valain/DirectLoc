/**
 * Version texte des emails (multipart/alternative) et nom d'expéditeur.
 * Un email HTML seul, ou dont le nom affiché ne correspond pas au domaine d'envoi, est un
 * signal de spam pour certains filtres (La Poste a refusé une confirmation : LPN007_510).
 */

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  eacute: "é", Eacute: "É", egrave: "è", Egrave: "È", ecirc: "ê", euml: "ë",
  agrave: "à", Agrave: "À", acirc: "â", ccedil: "ç", Ccedil: "Ç",
  icirc: "î", iuml: "ï", ocirc: "ô", ucirc: "û", ugrave: "ù",
  euro: "€", deg: "°", laquo: "«", raquo: "»", mdash: "—", ndash: "–",
  middot: "·", rarr: "→", rsquo: "’", lsquo: "‘", hellip: "…", times: "×",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code] ?? m;
  });
}

/** Texte lisible tiré du HTML des emails : paragraphes, lignes de tableau, liens « texte (url) ». */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<(head|style|script)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
      const label = inner.replace(/<[^>]+>/g, "").trim();
      const url = decodeEntities(href);
      if (!url || url.startsWith("#")) return label;
      const bare = url.replace(/^mailto:|^tel:/, "");
      return !label || decodeEntities(label) === bare ? bare : `${label} (${bare})`;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/td>\s*<td[^>]*>/gi, " : ")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|h[1-6]|tr|table|li|ul|ol)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  s = decodeEntities(s)
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return s.trim() + "\n";
}

const PLATFORM = "DirectLoc";

/** Nom affiché : « {Établissement} via DirectLoc », cohérent avec le domaine d'envoi (directloc.app). */
export function senderName(hotelName: string): string {
  const name = hotelName.replace(/[\r\n"<>]+/g, " ").replace(/\s+/g, " ").trim();
  if (!name || name.toLowerCase() === PLATFORM.toLowerCase()) return PLATFORM;
  return `${name} via ${PLATFORM}`;
}
