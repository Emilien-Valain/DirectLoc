/** L'Affiche touristique (`affiche`) : ciel, paysage en aplats, bandeau sombre qui porte le titre et le récap. */
import { mix } from "@/lib/email/colors";
import { defineWorld, type BasePalette } from "@/lib/email/world";
import { FONTS, TABULAR, box, escapeHtml as e, spacer, st, table } from "@/lib/email/html";

type Palette = BasePalette & { band: string; sky: string; paper: string; red: string; onBandSoft: string; onBandRule: string };

const GREENS = ["#6F9A5B", "#3E7A4F", "#2B5E3A", "#1D4429"];

export const affiche = defineWorld<Palette>({
  key: "affiche",
  name: "L'Affiche touristique",
  hostColors: {
    band: { from: "primaryColor", fallback: "#1F3B57", bounds: { lMax: 0.36 } },
    sky: { from: "secondaryColor", fallback: "#F2B33D", bounds: { lMin: 0.8 } },
  },
  palette: (host) => {
    const paper = "#F7F0E1";
    return {
      band: host.band,
      sky: host.sky,
      paper,
      red: "#C4462F",
      onBandSoft: mix(paper, host.band, 0.85),
      onBandRule: mix(paper, host.band, 0.35),
      page: host.sky,
      content: paper,
      ink: host.band,
      soft: host.band,
      label: host.band,
      rule: mix(host.band, paper, 0.55),
      bad: "#9E2B1B",
      bodyFont: FONTS.franklin,
      bodySize: "16px",
    };
  },
  slots: (p, self) => ({
    outerPad: "0 0 32px 0",
    headerRows: (h) => {
      const town = h.town
        ? `<p style="margin:0 0 8px 0;font-family:${FONTS.franklin};font-size:14px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:${p.band};">${e(h.town)}</p>`
        : "";
      return (
        `<tr><td class="px" bgcolor="${p.sky}" style="background-color:${p.sky};padding:40px 40px 28px 40px;">${town}` +
        `<p style="margin:0;font-family:${FONTS.condHeavy};font-size:60px;line-height:0.92;font-weight:400;letter-spacing:0.01em;text-transform:uppercase;color:${p.band};">${e(h.hotelName)}</p></td></tr>` +
        `<tr><td>${table(GREENS.map((g, i) => spacer([10, 12, 14, 18][i], g)).join(""))}</td></tr>`
      );
    },
    // Le titre et le récap vivent sur le bandeau ; le reste sur le papier.
    heroBand: true,
    contentCell: (zone) => ({ bg: zone === "hero" ? p.band : p.paper, pad: "40px 40px 40px 40px" }),
    footerRow: (inner) =>
      `<tr><td class="px" bgcolor="${p.band}" style="background-color:${p.band};padding:28px 40px 32px 40px;border-top:1px solid ${p.onBandRule};">${inner}</td></tr>`,
    footer: { font: FONTS.franklin, soft: p.onBandSoft, strong: p.paper },
    eyebrow: (text) =>
      `<p style="margin:0 0 10px 0;font-family:${FONTS.franklin};font-size:14px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:${p.sky};">${e(text)}</p>`,
    title: ({ html }) =>
      `<h1 style="margin:0 0 14px 0;font-family:${FONTS.condHeavy};font-size:50px;line-height:0.95;font-weight:400;letter-spacing:0.01em;text-transform:uppercase;color:${p.paper};">${html}</h1>`,
    leadColor: p.paper,
    section: (title, zone) =>
      `<h2 style="margin:0 0 10px 0;font-family:${FONTS.condHeavy};font-size:30px;line-height:1;font-weight:400;letter-spacing:0.02em;text-transform:uppercase;color:${zone === "hero" ? p.sky : p.band};">${e(title)}</h2>`,
    recap: {
      label: st({ fontFamily: FONTS.franklin, fontSize: "14px", fontWeight: "700", letterSpacing: "0.1em", textTransform: "uppercase", color: p.onBandSoft }),
      value: st({ fontFamily: FONTS.franklin, fontSize: "16px", color: p.paper }) + TABULAR,
      room: st({ fontFamily: FONTS.condHeavy, fontSize: "26px", lineHeight: "1", fontWeight: "400", letterSpacing: "0.02em", textTransform: "uppercase", color: p.paper }),
      price: st({ fontFamily: FONTS.condHeavy, fontSize: "26px", lineHeight: "1", fontWeight: "400", color: p.paper }) + TABULAR,
      opt: st({ fontFamily: FONTS.franklin, fontSize: "14px", color: p.onBandSoft }) + TABULAR,
      totalLabel: st({ fontFamily: FONTS.franklin, fontSize: "15px", fontWeight: "700", letterSpacing: "0.1em", textTransform: "uppercase", color: p.sky }),
      total: st({ fontFamily: FONTS.condHeavy, fontSize: "40px", lineHeight: "1", fontWeight: "400", color: p.sky }) + TABULAR,
      rule: `border-bottom:1px solid ${p.onBandRule};`,
      totalRule: `border-top:2px solid ${p.sky};`,
    },
    // Bloc pratique : sur le papier, encre du bandeau.
    facts: {
      label: st({ fontFamily: FONTS.franklin, fontSize: "14px", fontWeight: "700", letterSpacing: "0.1em", textTransform: "uppercase", color: p.band }),
      value: st({ fontFamily: FONTS.franklin, fontSize: "16px", color: p.band }) + TABULAR,
      rule: `border-bottom:1px solid ${p.rule};`,
    },
    message: (paras, sign) =>
      paras.map((x) => self.p(x, { size: "17px" })).join("") +
      `<p style="margin:0;font-family:${FONTS.condHeavy};font-size:24px;font-weight:400;letter-spacing:0.02em;text-transform:uppercase;color:${p.band};">${e(sign)}</p>`,
    button: (label, url) =>
      box(
        `<tr><td bgcolor="${p.red}" style="background-color:${p.red};"><a href="${e(url)}" style="display:block;padding:13px 30px;font-family:${FONTS.condHeavy};font-size:24px;font-weight:400;letter-spacing:0.03em;text-transform:uppercase;color:#FFFFFF;text-decoration:none;">${e(label)}</a></td></tr>`,
      ),
  }),
});
