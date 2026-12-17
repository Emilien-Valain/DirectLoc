/** Le Défilant (`defilant`) : Forest et Néon fixes ; comme sur le site, la couleur de l'hôte est ignorée. */
import { defineWorld, type BasePalette } from "@/lib/email/world";
import { FONTS, TABULAR, box, escapeHtml as e, st } from "@/lib/email/html";

type Palette = BasePalette & { forest: string; neon: string; night: string; sheet: string; onAcc: string; labDark: string; softDark: string; ruleDark: string };

const big = (size: string, lh: string, color: string, html: string) =>
  `<h1 style="margin:0 0 14px 0;font-family:${FONTS.condHeavy};font-size:${size};line-height:${lh};font-weight:400;text-transform:uppercase;color:${color};">${html}</h1>`;

export const defilant = defineWorld<Palette>({
  key: "defilant",
  name: "Le Défilant",
  hostColors: {},
  palette: () => ({
    forest: "#2F6B47",
    neon: "#D9FF5C",
    night: "#0D1A12",
    sheet: "#F2F0E8",
    onAcc: "#E9F5EC",
    labDark: "#8FB59B",
    softDark: "#C7DCCD",
    ruleDark: "#2A3D30",
    page: "#2F6B47",
    content: "#F2F0E8",
    ink: "#0D1A12",
    soft: "#3D4A40",
    label: "#3D4A40",
    rule: "#C9C6BA",
    bad: "#A3261D",
    bodyFont: FONTS.grot,
    bodySize: "16px",
  }),
  slots: (p, self) => ({
    headerRows: (h) => {
      const pill = h.town
        ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 18px 0;"><tr><td style="border:1.5px solid ${p.onAcc};border-radius:999px;padding:6px 14px;font-family:${FONTS.grot};font-size:13px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${p.onAcc};">${e(h.town)}</td></tr></table>`
        : "";
      return (
        `<tr><td class="px" bgcolor="${p.forest}" style="background-color:${p.forest};padding:8px 28px 36px 28px;">${pill}` +
        `<p style="margin:0;font-family:${FONTS.condHeavy};font-size:64px;line-height:0.9;font-weight:400;letter-spacing:0;text-transform:uppercase;color:${p.neon};">${e(h.hotelName)}</p></td></tr>`
      );
    },
    contentCell: (_zone, first) => ({ bg: p.sheet, pad: "40px 32px 40px 32px", extra: first ? "border-radius:32px 32px 0 0;" : "" }),
    footerRow: (inner) => `<tr><td class="px" bgcolor="${p.night}" style="background-color:${p.night};padding:28px 32px 32px 32px;">${inner}</td></tr>`,
    footer: { font: FONTS.grot, soft: p.softDark, strong: p.onAcc },
    eyebrow: (text, negative) =>
      `<p style="margin:0 0 10px 0;font-family:${FONTS.grot};font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${negative ? p.bad : p.forest};">${e(text)}</p>`,
    title: ({ html, negative }) => (negative ? big("38px", "1", p.night, html) : big("54px", "0.95", p.night, html)),
    section: (title) =>
      `<h2 style="margin:0 0 12px 0;font-family:${FONTS.condHeavy};font-size:30px;line-height:1;font-weight:400;text-transform:uppercase;color:${p.night};">${e(title)}</h2>`,
    // Récap sur la carte de nuit ; bloc pratique sur la feuille claire.
    recap: {
      label: st({ fontFamily: FONTS.grot, fontSize: "12px", fontWeight: "700", letterSpacing: "0.08em", textTransform: "uppercase", color: p.labDark }),
      value: st({ fontFamily: FONTS.grot, fontSize: "16px", fontWeight: "500", color: p.onAcc }) + TABULAR,
      room: st({ fontFamily: FONTS.condHeavy, fontSize: "28px", lineHeight: "1", fontWeight: "400", textTransform: "uppercase", color: p.onAcc }),
      price: st({ fontFamily: FONTS.grot, fontSize: "17px", fontWeight: "700", color: p.onAcc }) + TABULAR,
      opt: st({ fontFamily: FONTS.grot, fontSize: "14px", color: p.softDark }) + TABULAR,
      totalLabel: st({ fontFamily: FONTS.grot, fontSize: "12px", fontWeight: "700", letterSpacing: "0.08em", textTransform: "uppercase", color: p.neon }),
      total: st({ fontFamily: FONTS.condHeavy, fontSize: "44px", lineHeight: "1", fontWeight: "400", color: p.neon }) + TABULAR,
      rule: `border-bottom:1px solid ${p.ruleDark};`,
      totalRule: `border-top:1px solid ${p.neon};`,
      roomNum: (i) => `<span style="color:${p.labDark};">${String(i).padStart(2, "0")}</span>&nbsp;&nbsp;`,
      wrap: (t) =>
        box(`<tr><td bgcolor="${p.night}" style="background-color:${p.night};border-radius:24px;padding:10px 26px 24px 26px;">${t}</td></tr>`, ' width="100%"'),
    },
    facts: {
      label: st({ fontFamily: FONTS.grot, fontSize: "12px", fontWeight: "700", letterSpacing: "0.08em", textTransform: "uppercase", color: p.soft }),
      value: st({ fontFamily: FONTS.grot, fontSize: "16px", fontWeight: "600", color: p.night }) + TABULAR,
      rule: `border-bottom:1px solid ${p.rule};`,
    },
    message: (paras, sign) =>
      paras.map((x, i) => (i === 0 ? self.p(x, { size: "21px", extra: "font-weight:600;line-height:1.4;letter-spacing:-0.01em;" }) : self.p(x, { size: "17px", color: p.soft }))).join("") +
      `<p style="margin:0;font-family:${FONTS.condHeavy};font-size:22px;font-weight:400;text-transform:uppercase;color:${p.forest};">${e(sign)}</p>`,
    button: (label, url) =>
      box(
        `<tr><td bgcolor="${p.neon}" style="background-color:${p.neon};border-radius:999px;"><a href="${e(url)}" style="display:block;padding:16px 32px;font-family:${FONTS.grot};font-size:17px;font-weight:700;color:${p.night};text-decoration:none;">${e(label)}</a></td></tr>`,
      ),
  }),
});
