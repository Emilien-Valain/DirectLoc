/**
 * Assemble un email voyageur : contenu (content.ts) × monde de l'hôte (worlds/). Ne connaît
 * aucun monde par son nom. Résultat pur : objet, HTML complet, version texte.
 *
 * Délivrabilité (docs/handoff/emails-design/BRIEF.md) : aucune ressource externe ni police web,
 * tables + styles inline, texte jamais en image, rien de caché hors préheader.
 */
import { guestSubject } from "@/lib/email-kinds";
import { htmlToText } from "@/lib/email-text";
import { greeting, initials, townName } from "@/lib/place";
import * as C from "@/lib/email/content";
import type { Block, EmailContent, RecapItem } from "@/lib/email/content";
import { euros, inDays } from "@/lib/email/format";
import { escapeHtml as e, table } from "@/lib/email/html";
import type { HeaderContext, World, Zone } from "@/lib/email/world";
import type { DossierEmailData, GuestEmailHost } from "@/lib/email/types";
import { worldFor } from "@/lib/email/worlds";

/** Entrée de chaque type d'email voyageur (mêmes clés que `guestSubject`). */
export type GuestEmailInputs = {
  confirmation: C.ConfirmationInput;
  modification: DossierEmailData;
  payment_link: C.PaymentLinkInput;
  cancellation: C.CancellationInput;
  partial_cancellation: C.PartialCancellationInput;
  refund: C.RefundInput;
  reminder: C.ReminderInput;
  thank_you: C.ThankYouInput;
  invoice: C.InvoiceInput;
  credit_note: C.CreditNoteInput;
};
export type RenderedKind = keyof GuestEmailInputs;

const CONTENT: { [K in RenderedKind]: (d: GuestEmailInputs[K], now: Date) => EmailContent } = {
  confirmation: C.confirmationContent,
  modification: C.modificationContent,
  payment_link: C.paymentLinkContent,
  cancellation: C.cancellationContent,
  partial_cancellation: C.partialCancellationContent,
  refund: C.refundContent,
  reminder: C.reminderContent,
  thank_you: C.thankYouContent,
  invoice: C.invoiceContent,
  credit_note: C.creditNoteContent,
};

/** Objets : `guestSubject` reste la seule source (le webhook Resend classe les refus par objet). */
const SUBJECT: { [K in RenderedKind]: (d: GuestEmailInputs[K]) => string } = {
  confirmation: (d) => guestSubject.confirmation(d.hotelName),
  modification: (d) => guestSubject.modification(d.hotelName),
  payment_link: (d) => guestSubject.payment_link(d.hotelName),
  cancellation: (d) => guestSubject.cancellation(d.hotelName),
  partial_cancellation: (d) => guestSubject.partial_cancellation(d.hotelName),
  refund: (d) => guestSubject.refund(euros(d.amount).replace(" €", ""), d.hotelName),
  reminder: (d) => guestSubject.reminder(inDays(d.daysUntil), d.hotelName),
  thank_you: (d) => guestSubject.thank_you(d.hotelName),
  invoice: (d) => guestSubject.invoice(d.number, d.hotelName),
  credit_note: (d) => guestSubject.credit_note(d.number, d.hotelName),
};

// ─── Récap et bloc pratique ──────────────────────────────────────────────────

function recapTable(w: World, items: RecapItem[]): string {
  const r = w.recap;
  const rows = items.map((it) => {
    switch (it.kind) {
      case "row": {
        const sub = it.sub ? `<br><span style="${r.opt}">${e(it.sub)}</span>` : "";
        return `<tr><td valign="top" style="padding:13px 0;${r.rule}${r.label}">${e(it.label)}</td><td align="right" valign="top" style="padding:13px 0 13px 16px;text-align:right;${r.rule}${r.value}">${e(it.value)}${sub}</td></tr>`;
      }
      case "room": {
        const num = it.num ? r.roomNum(it.num) : "";
        const people = it.people && it.price ? ` <span style="${r.opt}text-transform:none;letter-spacing:0;white-space:nowrap;">· ${e(it.people)}</span>` : "";
        const right = it.price ? e(it.price) : it.people ? `<span style="${r.value}">${e(it.people)}</span>` : "";
        // Sans valeur à droite : une seule cellule (sinon « Chambre : » orphelin dans la version texte).
        if (!right) return `<tr><td colspan="2" style="padding:16px 0 10px 0;${r.rule}${r.room}">${num}${e(it.name)}</td></tr>`;
        return `<tr><td valign="bottom" style="padding:16px 0 10px 0;${r.rule}${r.room}">${num}${e(it.name)}${people}</td><td align="right" valign="bottom" style="padding:16px 0 10px 16px;white-space:nowrap;text-align:right;${r.rule}${r.price}">${right}</td></tr>`;
      }
      case "opt":
        return `<tr><td style="padding:9px 0 9px 18px;${r.rule}${r.opt}">dont ${e(it.label)}</td><td align="right" style="padding:9px 0 9px 16px;white-space:nowrap;text-align:right;${r.rule}${r.opt}">${e(it.price)}</td></tr>`;
      case "total":
        if (r.totalBg) {
          const bg = r.totalBg;
          return `<tr><td colspan="2" style="padding:14px 0 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td bgcolor="${bg}" style="background-color:${bg};border-radius:8px 0 0 8px;padding:12px 16px;${r.totalLabel}">${e(it.label)}</td><td align="right" bgcolor="${bg}" style="background-color:${bg};border-radius:0 8px 8px 0;padding:10px 16px;text-align:right;white-space:nowrap;${r.total}">${e(it.value)}</td></tr></table></td></tr>`;
        }
        return `<tr><td valign="bottom" style="padding:16px 0 0 0;${r.totalRule}${r.totalLabel}">${e(it.label)}</td><td align="right" valign="bottom" style="padding:12px 0 0 16px;text-align:right;white-space:nowrap;${r.totalRule}${r.total}">${e(it.value)}</td></tr>`;
    }
  });
  return r.wrap(table(rows.join("")));
}

function factsTable(w: World, pairs: { label: string; valueHtml: string }[]): string {
  const f = w.facts;
  return table(
    pairs
      .map(
        ({ label, valueHtml }) =>
          `<tr><td class="stack" width="38%" valign="top" style="width:38%;padding:10px 12px 10px 0;${f.rule}${f.label}">${e(label)}</td><td class="stack" valign="top" style="padding:10px 0;${f.rule}${f.value}">${valueHtml}</td></tr>`,
      )
      .join(""),
  );
}

// ─── Blocs ───────────────────────────────────────────────────────────────────

/** Titre et récap en tête : zone « hero » si le monde leur donne un fond propre (Affiche) ; le reste : « main ». */
const zoneOf = (w: World, b: Block): Zone => (w.heroBand && (b.type === "title" || b.type === "recap") ? "hero" : "main");

function renderBlock(w: World, b: Block, zone: Zone): string {
  const section = (title: string | null) => (title ? w.section(title, zone) : "");
  switch (b.type) {
    case "title":
      return (
        w.eyebrow(b.eyebrow, !!b.negative) +
        w.title({ html: e(b.text), two: b.two, negative: !!b.negative }) +
        w.p(b.leadHtml, { color: w.leadColor, extra: "margin:0;" })
      );
    case "recap":
      return section(b.title) + recapTable(w, b.items);
    case "message":
      return section(b.title) + w.message(b.paragraphsHtml, b.sign);
    case "facts":
      return section(b.title) + factsTable(w, b.pairs);
    case "button":
      return (b.introHtml ? w.p(b.introHtml) : "") + w.button(b.label, b.url);
    case "text":
      return w.p(b.html, { extra: "margin:0;" });
  }
}

// ─── Pied ────────────────────────────────────────────────────────────────────

type FooterData = { hotelName: string; address?: string; phone?: string; email?: string; siteDomain?: string | null };

function footer(w: World, d: FooterData): string {
  const { font, soft, strong } = w.footer;
  const base = `font-family:${font};font-size:13px;line-height:1.6;color:${soft};`;
  // Adresse saisie sur plusieurs lignes : une seule ligne dans le pied.
  const oneLine = (x: string) => x.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(", ");
  const coords = [d.address, d.phone, d.email].filter((x): x is string => !!x?.trim()).map((x) => e(oneLine(x))).join(" · ");
  return (
    `<p style="margin:0 0 4px 0;${base}font-size:15px;font-weight:700;color:${strong};">${e(d.hotelName)}</p>` +
    (coords ? `<p style="margin:0 0 4px 0;${base}">${coords}</p>` : "") +
    (d.siteDomain
      ? `<p style="margin:0 0 14px 0;${base}"><a href="https://${e(d.siteDomain)}" style="color:${strong};text-decoration:underline;">${e(d.siteDomain)}</a></p>`
      : "") +
    `<p style="margin:${d.siteDomain ? "0" : "10px 0 0 0"};${base}font-size:12px;">Propulsé par <a href="https://directloc.app" style="color:${soft};text-decoration:underline;">DirectLoc</a></p>`
  );
}

// ─── Document ────────────────────────────────────────────────────────────────

const HEAD_STYLE =
  ":root{color-scheme:light only;supported-color-schemes:light only;}" +
  "body{margin:0;padding:0;-webkit-text-size-adjust:100%;}" +
  "a{text-decoration:underline;}" +
  "@media only screen and (max-width:620px){" +
  ".w100{width:100%!important;max-width:100%!important;}" +
  ".px{padding-left:22px!important;padding-right:22px!important;}" +
  ".stack{display:block!important;width:100%!important;}" +
  "h1{font-size:34px!important;}" +
  "}";

function document(w: World, subject: string, content: EmailContent, header: HeaderContext, foot: FooterData): string {
  // Blocs consécutifs de même zone dans UNE cellule (pas de jointure d'un pixel entre deux fonds).
  const groups: { zone: Zone; html: string[] }[] = [];
  for (const b of content.blocks) {
    const zone = zoneOf(w, b);
    const last = groups.at(-1);
    if (last?.zone === zone) last.html.push(renderBlock(w, b, zone));
    else groups.push({ zone, html: [renderBlock(w, b, zone)] });
  }
  const contentRows = groups
    .map(({ zone, html }, i) => {
      const inner = table(html.map((h, j) => `<tr><td style="padding:0 0 ${j === html.length - 1 ? 0 : 32}px 0;">${h}</td></tr>`).join(""));
      const c = w.contentCell(zone, i === 0);
      return `<tr><td class="px" bgcolor="${c.bg}" style="background-color:${c.bg};padding:${c.pad};${c.extra ?? ""}">${inner}</td></tr>`;
    })
    .join("");

  const column = w.headerRows(header) + contentRows + w.footerRow(footer(w, foot));
  const body =
    `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${e(content.preheader)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${w.page}" style="width:100%;background-color:${w.page};">` +
    `<tr><td align="center" style="padding:${w.outerPad};">` +
    `<table role="presentation" class="w100" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;border-collapse:separate;">${column}</table>` +
    `</td></tr></table>`;

  return (
    '<!DOCTYPE html>\n<html lang="fr" xmlns="http://www.w3.org/1999/xhtml">\n<head>\n' +
    '<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<meta name="x-apple-disable-message-reformatting">\n' +
    '<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">\n' +
    '<meta name="color-scheme" content="light only">\n<meta name="supported-color-schemes" content="light only">\n' +
    `<title>${e(subject)}</title>\n<style>${HEAD_STYLE}</style>\n</head>\n` +
    `<body style="margin:0;padding:0;background-color:${w.page};">\n${body}\n</body>\n</html>\n`
  );
}

export type RenderedEmail = { subject: string; html: string; text: string };

/** L'email `kind` pour ce Dossier, dans le monde de l'hôte (ou `world` imposé : exemples, tests). */
export function renderGuestEmail<K extends RenderedKind>(kind: K, data: GuestEmailInputs[K], o: { world?: World; now?: Date } = {}): RenderedEmail {
  const config = data.config ?? {};
  const w = o.world ?? worldFor(config);
  const content = CONTENT[kind](data, o.now ?? new Date());
  const subject = SUBJECT[kind](data);
  const town = townName(config);
  const header: HeaderContext = {
    hotelName: data.hotelName,
    town,
    initials: initials(data.hotelName),
    logoUrl: config.logoUrl ?? null,
    greeting: greeting(town ?? data.hotelName),
    stamp: content.stamp,
  };
  const html = document(w, subject, content, header, {
    hotelName: data.hotelName,
    address: config.address,
    phone: config.phone,
    email: config.email,
    siteDomain: data.siteDomain,
  });
  return { subject, html, text: htmlToText(html) };
}

/** Reply-To des emails voyageur : toujours l'hôte — son email de contact, sinon celui de son compte. */
export function guestReplyTo(d: Pick<GuestEmailHost, "config" | "hostAccountEmail">): string | undefined {
  return d.config?.email?.trim() || d.hostAccountEmail?.trim() || undefined;
}
