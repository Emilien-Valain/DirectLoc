/** Le Guide du parc (`guide`) : barre noire, bande d'accent, filets épais, numéros. */
import { defineWorld, type BasePalette } from "@/lib/email/world";
import { FONTS, TABULAR, box, escapeHtml as e, spacer, st } from "@/lib/email/html";

type Palette = BasePalette & { accent: string; bar: string; onBar: string };

export const guide = defineWorld<Palette>({
  key: "guide",
  name: "Le Guide du parc",
  hostColors: {
    accent: { from: "primaryColor", siteVar: "--g-accent", bounds: { lMax: 0.48, cMax: 0.16 } },
  },
  palette: (host) => ({
    accent: host.accent,
    bar: "#111111",
    onBar: "#BDBDBD",
    page: "#FBFAF7",
    content: "#FBFAF7",
    ink: "#1B1B1B",
    soft: "#3D3D3D",
    label: "#5F5F5F",
    rule: "#D8D4CA",
    bad: "#A3261D",
    bodyFont: FONTS.helv,
    bodySize: "16px",
  }),
  slots: (p, self) => ({
    outerPad: "0 0 32px 0",
    headerRows: (h) => {
      const town = h.town
        ? `<p style="margin:0 0 6px 0;font-family:${FONTS.helv};font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${p.onBar};">${e(h.town)}</p>`
        : "";
      return (
        `<tr><td class="px" bgcolor="${p.bar}" style="background-color:${p.bar};padding:22px 40px 24px 40px;">${town}` +
        `<p style="margin:0;font-family:${FONTS.helv};font-size:32px;line-height:1.05;font-weight:800;letter-spacing:-0.02em;color:#FFFFFF;">${e(h.hotelName)}</p></td></tr>` +
        spacer(6, p.accent)
      );
    },
    footerRow: (inner) => `<tr><td class="px" bgcolor="${p.bar}" style="background-color:${p.bar};padding:26px 40px 30px 40px;">${inner}</td></tr>`,
    footer: { font: FONTS.helv, soft: p.onBar, strong: "#FFFFFF" },
    eyebrow: (text, negative) =>
      `<p style="margin:0 0 10px 0;font-family:${FONTS.helv};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${negative ? p.bad : p.label};">${e(text)}</p>`,
    title: ({ html }) =>
      `<h1 style="margin:0 0 14px 0;font-family:${FONTS.helv};font-size:38px;line-height:1.02;font-weight:800;letter-spacing:-0.025em;color:${p.ink};">${html}</h1>`,
    section: (title) =>
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px 0;">${spacer(6, p.bar)}</table>` +
      `<h2 style="margin:0 0 8px 0;font-family:${FONTS.helv};font-size:24px;line-height:1.1;font-weight:800;letter-spacing:-0.02em;color:${p.ink};">${e(title)}</h2>`,
    recap: {
      label: st({ fontFamily: FONTS.helv, fontSize: "12px", fontWeight: "700", letterSpacing: "0.06em", textTransform: "uppercase", color: p.label }),
      value: st({ fontFamily: FONTS.helv, fontSize: "16px", fontWeight: "600", color: p.ink }) + TABULAR,
      room: st({ fontFamily: FONTS.helv, fontSize: "17px", fontWeight: "800", color: p.ink }),
      price: st({ fontFamily: FONTS.helv, fontSize: "17px", fontWeight: "700", color: p.ink }) + TABULAR,
      opt: st({ fontFamily: FONTS.serif, fontSize: "15px", color: p.soft }) + TABULAR,
      totalLabel: st({ fontFamily: FONTS.helv, fontSize: "12px", fontWeight: "700", letterSpacing: "0.06em", textTransform: "uppercase", color: p.ink }),
      total: st({ fontFamily: FONTS.helv, fontSize: "30px", fontWeight: "800", letterSpacing: "-0.02em", color: p.accent }) + TABULAR,
      totalRule: `border-top:1px solid ${p.bar};`,
      roomNum: (i) => `<span style="color:${p.accent};">N°${i}</span>&nbsp;&nbsp;`,
      wrap: (t) =>
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ${p.bar};border-bottom:1px solid ${p.bar};padding:0 0 6px 0;">${t}</td></tr></table>`,
    },
    message: (paras, sign) =>
      paras.map((x) => self.p(x, { size: "18px", extra: `font-family:${FONTS.serif};` })).join("") +
      `<p style="margin:0;font-family:${FONTS.serif};font-size:17px;font-style:italic;color:${p.accent};">${e(sign)}</p>`,
    button: (label, url) =>
      box(
        `<tr><td bgcolor="${p.accent}" style="background-color:${p.accent};"><a href="${e(url)}" style="display:block;padding:15px 28px;font-family:${FONTS.helv};font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;">${e(label)}</a></td></tr>`,
      ),
  }),
});
