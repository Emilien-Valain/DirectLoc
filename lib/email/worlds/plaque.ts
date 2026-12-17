/** La Plaque émaillée (`classic`) : nom sur une plaque émaillée, récap et message en contre-plaques. */
import { defineWorld, type BasePalette } from "@/lib/email/world";
import { FONTS, TABULAR, box, escapeHtml as e, st } from "@/lib/email/html";

type Palette = BasePalette & { enamel: string; white: string; red: string };

const plate = (inner: string, bg: string, filet: string, pad: string, radius = 14) =>
  box(
    `<tr><td bgcolor="${bg}" style="background-color:${bg};border-radius:${radius}px;padding:6px;">${box(
      `<tr><td style="border:2px solid ${filet};border-radius:${radius - 5}px;padding:${pad};">${inner}</td></tr>`,
      ' width="100%"',
    )}</td></tr>`,
    ' width="100%"',
  );

const card = (p: Palette, inner: string, pad: string) =>
  box(
    `<tr><td bgcolor="${p.white}" style="background-color:${p.white};border:1px solid ${p.rule};border-radius:14px;padding:${pad};">${inner}</td></tr>`,
    ' width="100%"',
  );

export const plaque = defineWorld<Palette>({
  key: "classic",
  name: "La Plaque émaillée",
  hostColors: {
    enamel: { from: "primaryColor", siteVar: "--s-plate", bounds: { lMax: 0.42 } },
    wall: { from: "secondaryColor", siteVar: "--s-ground", bounds: { lMin: 0.85, cMax: 0.04 }, mixToward: { color: "#D3CDBF", ratio: 0.45 } },
  },
  palette: (host) => ({
    enamel: host.enamel,
    page: host.wall,
    content: host.wall,
    white: "#FBFAF6",
    red: "#B5342B",
    ink: "#222428",
    soft: "#46474C",
    label: "#46474C",
    rule: "#8A8478",
    bad: "#A3261E",
    bodyFont: FONTS.verdana,
    bodySize: "15px",
  }),
  slots: (p) => ({
    headerRows: (h) => {
      const name = `<p style="margin:0;font-family:${FONTS.cond};font-size:34px;line-height:1.05;font-weight:700;letter-spacing:0.03em;text-transform:uppercase;color:${p.white};text-align:center;">${e(h.hotelName)}</p>`;
      const town = h.town
        ? `<p style="margin:8px 0 0 0;font-family:${FONTS.cond};font-size:14px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${p.white};text-align:center;">${e(h.town)}</p>`
        : "";
      return `<tr><td class="px" bgcolor="${p.page}" style="background-color:${p.page};padding:8px 40px 8px 40px;">${plate(name + town, p.enamel, p.white, "20px 24px")}</td></tr>`;
    },
    eyebrow: (text, negative) => {
      const bg = negative ? p.ink : p.enamel;
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px 0;"><tr><td bgcolor="${bg}" style="background-color:${bg};border-radius:6px;padding:5px 12px;font-family:${FONTS.cond};font-size:14px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${p.white};">${e(text)}</td></tr></table>`;
    },
    title: ({ html }) =>
      `<h1 style="margin:0 0 14px 0;font-family:${FONTS.cond};font-size:40px;line-height:1.02;font-weight:700;letter-spacing:0.03em;text-transform:uppercase;color:${p.ink};">${html}</h1>`,
    section: (title) =>
      `<h2 style="margin:0 0 12px 0;font-family:${FONTS.cond};font-size:20px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${p.enamel};">${e(title)}</h2>`,
    recap: {
      label: st({ fontFamily: FONTS.cond, fontSize: "15px", fontWeight: "700", letterSpacing: "0.05em", textTransform: "uppercase", color: p.soft }),
      value: st({ fontFamily: FONTS.verdana, fontSize: "15px", color: p.ink }) + TABULAR,
      room: st({ fontFamily: FONTS.cond, fontSize: "19px", fontWeight: "700", letterSpacing: "0.04em", textTransform: "uppercase", color: p.ink }),
      price: st({ fontFamily: FONTS.cond, fontSize: "19px", fontWeight: "700", letterSpacing: "0.03em", color: p.ink }) + TABULAR,
      opt: st({ fontFamily: FONTS.verdana, fontSize: "14px", color: p.soft }) + TABULAR,
      totalLabel: st({ fontFamily: FONTS.cond, fontSize: "17px", fontWeight: "700", letterSpacing: "0.06em", textTransform: "uppercase", color: p.white }),
      total: st({ fontFamily: FONTS.cond, fontSize: "26px", fontWeight: "700", color: p.white }) + TABULAR,
      totalBg: p.enamel,
      wrap: (t) => card(p, t, "8px 22px 18px 22px"),
    },
    message: (paras, sign) =>
      card(
        p,
        paras.map((x) => `<p style="margin:0 0 14px 0;font-family:${p.bodyFont};font-size:${p.bodySize};line-height:1.55;color:${p.ink};">${x}</p>`).join("") +
          `<p style="margin:0;font-family:${p.bodyFont};font-size:${p.bodySize};line-height:1.55;color:${p.soft};">— ${e(sign)}</p>`,
        "20px 22px",
      ),
    button: (label, url) =>
      box(
        `<tr><td bgcolor="${p.red}" style="background-color:${p.red};border-radius:10px;padding:4px;"><a href="${e(url)}" style="display:block;border:2px solid ${p.white};border-radius:7px;padding:12px 26px;font-family:${FONTS.cond};font-size:19px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#FFFFFF;text-decoration:none;">${e(label)}</a></td></tr>`,
      ),
  }),
});
