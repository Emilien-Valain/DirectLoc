/**
 * Met en page les emails envoyés à l'hôte et à l'opérateur, aux couleurs de l'admin DirectLoc
 * (DESIGN.md, palette forêt et terracotta sur lin) et jamais à celles du site de l'hôte : l'hôte
 * connaît l'admin, pas son site tel que ses voyageurs le voient. Ce n'est pas un monde (ADR-0015) :
 * les emplacements des mondes sont faits pour le voyageur.
 *
 * Mêmes règles de délivrabilité que les emails voyageur : polices système, aucune ressource externe,
 * tables + styles inline, version texte propre, objets inchangés. Pur.
 */
import { htmlToText } from "@/lib/email-text";
import * as H from "@/lib/email/host-content";
import type { HostBlock, HostEmail } from "@/lib/email/host-content";
import { bgCell, escapeHtml as e, FONTS, table } from "@/lib/email/html";
import type { RenderedEmail } from "@/lib/email/build";

/** Entrée de chaque type d'email hôte. */
export type HostEmailInputs = {
  new_booking: H.NewBookingInput;
  paid_after_cancellation: H.PaidAfterCancellationInput;
  network_notice: H.NetworkNoticeInput;
  network_report: H.NetworkReportInput;
  refund_failed: H.RefundFailedInput;
  email_bounced: H.EmailBouncedInput;
  ical_conflict: H.IcalConflictInput;
  ical_sync_broken: H.IcalSyncBrokenInput;
  dispute: H.DisputeInput;
  password_reset: H.PasswordResetInput;
  callback_request: H.CallbackRequestInput;
};
export type HostKind = keyof HostEmailInputs;

const CONTENT: { [K in HostKind]: (d: HostEmailInputs[K]) => HostEmail } = {
  new_booking: H.newBookingContent,
  paid_after_cancellation: H.paidAfterCancellationContent,
  network_notice: H.networkNoticeContent,
  network_report: H.networkReportContent,
  refund_failed: H.refundFailedContent,
  email_bounced: H.emailBouncedContent,
  ical_conflict: H.icalConflictContent,
  ical_sync_broken: H.icalSyncBrokenContent,
  dispute: H.disputeContent,
  password_reset: H.passwordResetContent,
  callback_request: H.callbackRequestContent,
};

/** Palette de l'admin (DESIGN.md › Colors). */
export const ADMIN = {
  linen: "#F8F6F3",
  paper: "#FFFFFF",
  ink: "#1C1917",
  stone: "#6B645F",
  pebble: "#736C66",
  line: "#E7E2DA",
  lineLight: "#F0EDE7",
  forest: "#2A5C40",
  terracotta: "#A9532A",
  danger: "#B91C1C",
} as const;

const FONT = `font-family:${FONTS.grot};`;
const TEXT = `${FONT}font-size:15px;line-height:1.6;color:${ADMIN.ink};`;

function renderBlock(b: HostBlock): string {
  switch (b.type) {
    case "p":
      return `<p style="margin:0;${TEXT}">${b.html}</p>`;
    case "rows": {
      const rows = table(
        b.rows
          .map((r, i) => {
            const rule = i === b.rows.length - 1 ? "" : `border-bottom:1px solid ${ADMIN.lineLight};`;
            const size = r.strong ? "font-size:18px;font-weight:800;" : "font-size:15px;";
            return (
              `<tr><td valign="top" style="padding:9px 12px 9px ${r.indent ? 16 : 0}px;${rule}${FONT}font-size:14px;line-height:1.5;color:${ADMIN.stone};${r.strong ? "font-weight:700;" : ""}">${e(r.label)}</td>` +
              `<td align="right" valign="top" style="padding:9px 0;text-align:right;${rule}${FONT}${size}line-height:1.5;color:${ADMIN.ink};font-variant-numeric:tabular-nums;">${r.valueHtml}</td></tr>`
            );
          })
          .join(""),
      );
      return b.marker ? rows.replace("<table ", `<table data-${b.marker} `) : rows;
    }
    case "button":
      return (
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>` +
        bgCell(ADMIN.forest, "border-radius:8px;", `<a href="${e(b.url)}" style="display:inline-block;padding:12px 22px;${FONT}font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:8px;">${e(b.label)}</a>`) +
        `</tr></table>`
      );
    case "note":
      return `<p style="margin:0;${FONT}font-size:13px;line-height:1.5;color:${ADMIN.pebble};">${b.html}</p>`;
  }
}

/** Marque DirectLoc (carré terracotta + « D », comme la barre latérale) et l'établissement concerné. */
function header(hotelName?: string | null): string {
  // th, pas td : htmlToText joint deux td par « : » (« D : DirectLoc »).
  const tile = `<th width="30" height="30" align="center" bgcolor="${ADMIN.terracotta}" style="background-color:${ADMIN.terracotta};width:30px;height:30px;border-radius:7px;text-align:center;vertical-align:middle;${FONT}font-size:17px;font-weight:800;line-height:30px;color:#FFFFFF;">D</th>`;
  const brand = `<th align="left" style="padding:0 0 0 10px;text-align:left;${FONT}font-size:17px;font-weight:800;letter-spacing:-0.3px;color:${ADMIN.ink};">\nDirectLoc</th>`;
  const hotel = hotelName
    ? `<tr><td style="padding:6px 0 0 0;${FONT}font-size:13px;line-height:1.4;color:${ADMIN.stone};">${e(hotelName)}</td></tr>`
    : "";
  return `<tr><td style="padding:0 4px 18px 4px;">${table(`<tr><td>${`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>${tile}${brand}</tr></table>`}</td></tr>${hotel}`)}</td></tr>`;
}

function footer(admin?: string): string {
  const link = admin && /^https?:\/\//.test(admin) ? { href: `${admin}/admin`, label: "Ouvrir DirectLoc" } : { href: "https://directloc.app", label: "directloc.app" };
  return `<tr><td style="padding:18px 4px 0 4px;${FONT}font-size:12px;line-height:1.6;color:${ADMIN.pebble};">Email envoyé par DirectLoc · <a href="${e(link.href)}" style="color:${ADMIN.pebble};text-decoration:underline;">${e(link.label)}</a></td></tr>`;
}

const HEAD_STYLE =
  ":root{color-scheme:light only;supported-color-schemes:light only;}" +
  "body{margin:0;padding:0;-webkit-text-size-adjust:100%;}a{color:#2A5C40;}" +
  "@media only screen and (max-width:620px){.w100{width:100%!important;max-width:100%!important;}.px{padding-left:20px!important;padding-right:20px!important;}}";

function document(m: HostEmail): string {
  const titleColor = m.tone === "alert" ? ADMIN.danger : ADMIN.ink;
  const blocks = m.blocks.map((b) => `<tr><td style="padding:16px 0 0 0;">${renderBlock(b)}</td></tr>`).join("");
  const card =
    `<tr><td class="px" bgcolor="${ADMIN.paper}" style="background-color:${ADMIN.paper};border:1px solid ${ADMIN.line};border-radius:10px;padding:28px 32px 30px 32px;">` +
    table(`<tr><td><h1 style="margin:0;${FONT}font-size:22px;line-height:1.3;font-weight:800;letter-spacing:-0.4px;color:${titleColor};">${e(m.title)}</h1></td></tr>${blocks}`) +
    `</td></tr>`;
  const body =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${ADMIN.linen}" style="width:100%;background-color:${ADMIN.linen};">` +
    `<tr><td align="center" style="padding:32px 12px;">` +
    `<table role="presentation" class="w100" width="560" cellpadding="0" cellspacing="0" border="0" style="width:560px;max-width:560px;border-collapse:separate;">${header(m.hotelName)}${card}${footer(m.admin)}</table>` +
    `</td></tr></table>`;
  return (
    '<!DOCTYPE html>\n<html lang="fr" xmlns="http://www.w3.org/1999/xhtml">\n<head>\n' +
    '<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<meta name="x-apple-disable-message-reformatting">\n' +
    '<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">\n' +
    '<meta name="color-scheme" content="light only">\n<meta name="supported-color-schemes" content="light only">\n' +
    `<title>${e(m.subject)}</title>\n<style>${HEAD_STYLE}</style>\n</head>\n` +
    `<body style="margin:0;padding:0;background-color:${ADMIN.linen};">\n${body}\n</body>\n</html>\n`
  );
}

/** L'email hôte `kind` : objet, HTML au style de l'admin, version texte. */
export function renderHostEmail<K extends HostKind>(kind: K, data: HostEmailInputs[K]): RenderedEmail {
  const m = CONTENT[kind](data);
  const html = document(m);
  return { subject: m.subject, html, text: htmlToText(html) };
}
