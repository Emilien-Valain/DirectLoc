/** Le Carnet (`carnet`) : éditorial, italiques, numéros de chambre, un seul accent (celui de l'hôte). */
import { defineWorld, type BasePalette } from "@/lib/email/world";
import { FONTS, TABULAR, box, escapeHtml as e, spacer, st } from "@/lib/email/html";

type Palette = BasePalette & { accent: string; raised: string };

const h1 = (size: string, lh: string, ls: string, color: string, html: string) =>
  `<h1 style="margin:0 0 18px 0;font-family:${FONTS.serif};font-size:${size};line-height:${lh};font-weight:400;letter-spacing:${ls};color:${color};">${html}</h1>`;

export const carnet = defineWorld<Palette>({
  key: "carnet",
  name: "Le Carnet",
  hostColors: {
    accent: { from: "primaryColor", siteVar: "--c-accent", bounds: { lMax: 0.48, cMax: 0.16 } },
  },
  palette: (host) => ({
    accent: host.accent,
    raised: "#FFFDF8",
    page: "#F5F1E9",
    content: "#F5F1E9",
    ink: "#1F1B16",
    soft: "#4A4237",
    label: "#6B604F",
    rule: "#CFC6B6",
    bad: "#A3261D",
    bodyFont: FONTS.serif,
    bodySize: "17px",
  }),
  slots: (p, self) => ({
    headerRows: (h) =>
      `<tr><td class="px" bgcolor="${p.page}" style="background-color:${p.page};padding:8px 40px 0 40px;">` +
      `<p style="margin:0;font-family:${FONTS.serif};font-size:30px;line-height:1.1;font-style:italic;color:${p.ink};text-align:center;">${e(h.hotelName)}</p>` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;">${spacer(1, p.ink)}</table></td></tr>`,
    footerRow: (inner) =>
      `<tr><td class="px" bgcolor="${p.page}" style="background-color:${p.page};padding:22px 40px 8px 40px;border-top:1px solid ${p.ink};">${inner}</td></tr>`,
    footer: { font: FONTS.grot, soft: p.soft, strong: p.ink },
    // Libellé puis filet qui court jusqu'au bord. `th`, pas `td` : deux `td` côte à côte
    // donneraient « Libellé : » (orphelin) dans la version texte.
    eyebrow: (text, negative) =>
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;"><tr>` +
      `<th align="left" style="white-space:nowrap;padding:0 14px 0 0;text-align:left;font-family:${FONTS.grot};font-size:12px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:${negative ? p.bad : p.label};">${e(text)}</th>` +
      `<td width="100%" valign="middle" style="border-bottom:1px solid ${p.rule};"></td></tr></table>`,
    title: ({ html, two, negative }) => {
      if (negative) return h1("38px", "1.05", "-0.01em", p.ink, html);
      if (two) return h1("50px", "0.98", "-0.02em", p.ink, `${e(two[0])}<br><em style="font-style:italic;color:${p.accent};">${e(two[1])}</em>`);
      return h1("50px", "0.98", "-0.02em", p.ink, html);
    },
    section: (title) =>
      `<h2 style="margin:0 0 4px 0;padding-bottom:10px;border-bottom:1px solid ${p.ink};font-family:${FONTS.serif};font-size:26px;font-weight:400;font-style:italic;color:${p.ink};">${e(title)}</h2>`,
    recap: {
      label: st({ fontFamily: FONTS.grot, fontSize: "12px", fontWeight: "600", letterSpacing: "0.1em", textTransform: "uppercase", color: p.label }),
      value: st({ fontFamily: FONTS.serif, fontSize: "17px", color: p.ink }) + TABULAR,
      room: st({ fontFamily: FONTS.serif, fontSize: "20px", color: p.ink }),
      price: st({ fontFamily: FONTS.serif, fontSize: "18px", color: p.ink }) + TABULAR,
      opt: st({ fontFamily: FONTS.serif, fontSize: "15px", fontStyle: "italic", color: p.soft }) + TABULAR,
      totalLabel: st({ fontFamily: FONTS.grot, fontSize: "12px", fontWeight: "600", letterSpacing: "0.1em", textTransform: "uppercase", color: p.ink }),
      total: st({ fontFamily: FONTS.serif, fontSize: "30px", color: p.accent }) + TABULAR,
      totalRule: `border-top:1px solid ${p.ink};`,
      roomNum: (i) => `<span style="font-family:${FONTS.serif};font-style:italic;color:${p.accent};">N°${String(i).padStart(2, "0")}</span>&nbsp;&nbsp;`,
      wrap: (t) =>
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${p.raised}" style="background-color:${p.raised};border:1px solid ${p.rule};padding:6px 24px 20px 24px;">${t}</td></tr></table>`,
    },
    message: (paras, sign) =>
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ${p.ink};border-bottom:1px solid ${p.ink};padding:24px 0 22px 0;">` +
      paras.map((x, i) => (i === 0 ? self.p(x, { size: "22px", extra: "font-style:italic;line-height:1.45;" }) : self.p(x, { size: "17px", color: p.soft }))).join("") +
      `<p style="margin:0;font-family:${FONTS.grot};font-size:12px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:${p.label};">— ${e(sign)}</p></td></tr></table>`,
    button: (label, url) =>
      box(
        `<tr><td bgcolor="${p.accent}" style="background-color:${p.accent};border-radius:999px;"><a href="${e(url)}" style="display:block;padding:14px 30px;font-family:${FONTS.grot};font-size:16px;font-weight:600;color:#FFFFFF;text-decoration:none;">${e(label)}</a></td></tr>`,
      ),
  }),
});
