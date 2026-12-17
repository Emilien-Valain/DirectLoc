/** Petits outils HTML des emails (tables de mise en page, styles inline). Pur. */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/** Texte saisi (multi-lignes) : échappé, retours à la ligne conservés. */
export const nl2br = (text: string) => escapeHtml(text).replace(/\r?\n/g, "<br>");

/** `st({ fontSize: "16px" })` → `font-size:16px;` */
export function st(styles: Record<string, string | undefined>): string {
  return Object.entries(styles)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v};`)
    .join("");
}

export const TABULAR = "font-variant-numeric:tabular-nums;";

/** Table de mise en page pleine largeur. */
export const table = (inner: string, style = "") =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;${style}">${inner}</table>`;

/** Table aux coins arrondis possibles (border-collapse: separate). */
export const box = (inner: string, attrs = "") =>
  `<table role="presentation"${attrs} cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">${inner}</table>`;

/** Cellule colorée : `bgcolor` ET `background-color` (Outlook lit l'un, Gmail l'autre). */
export const bgCell = (bg: string, style: string, inner: string, attrs = "") =>
  `<td${attrs} bgcolor="${bg}" style="background-color:${bg};${style}">${inner}</td>`;

/** Ligne vide colorée (bande, filet épais) : jamais de texte, rien dans la version texte. */
export const spacer = (height: number, bg?: string) =>
  `<tr><td height="${height}"${bg ? ` bgcolor="${bg}"` : ""} style="height:${height}px;line-height:${height}px;font-size:${height}px;${bg ? `background-color:${bg};` : ""}"></td></tr>`;

// ─── Piles de polices système (aucune police web : délivrabilité) ─────────────
export const FONTS = {
  condHeavy: "Impact, 'HelveticaNeue-CondensedBlack', 'Arial Narrow Bold', 'sans-serif-condensed', 'Arial Narrow', sans-serif",
  cond: "'Arial Narrow', 'HelveticaNeue-CondensedBold', 'Roboto Condensed', 'sans-serif-condensed', Arial, sans-serif",
  serif: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
  heavy: "'Arial Black', 'Helvetica Neue', Arial, sans-serif",
  grot: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  helv: "'Helvetica Neue', Helvetica, Arial, sans-serif",
  verdana: "Verdana, Tahoma, 'DejaVu Sans', 'Segoe UI', sans-serif",
  franklin: "'Franklin Gothic Medium', 'Franklin Gothic Book', 'Libre Franklin', Arial, sans-serif",
} as const;

/**
 * Logo de l'hôte (seule image autorisée, Linge et Classique) : URL absolue https seulement
 * (un chemin relatif serait cassé dans une boîte mail). Sinon null : le monde affiche les initiales.
 */
export function logoImg(url: string | null, alt: string, height: number): string | null {
  if (!url || !/^https:\/\/[^\s"<>]+$/i.test(url)) return null;
  return `<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" height="${height}" style="display:block;height:${height}px;width:auto;max-width:220px;border:0;margin:0 auto;">`;
}
