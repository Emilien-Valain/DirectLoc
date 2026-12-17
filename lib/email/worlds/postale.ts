/** La Carte postale (`postale`) : « Bons baisers de », lettres du lieu, cachet d'arrivée, cartes à ombre portée. */
import { mix } from "@/lib/email/colors";
import { defineWorld, type BasePalette } from "@/lib/email/world";
import { FONTS, TABULAR, box, escapeHtml as e, st } from "@/lib/email/html";

type Palette = BasePalette & { accent: string; stamp: string; card: string };

export const postale = defineWorld<Palette>({
  key: "postale",
  name: "La Carte postale",
  hostColors: {
    accent: { from: "primaryColor", siteVar: "--p-accent", bounds: { lMax: 0.47, cMax: 0.16 } },
  },
  palette: (host) => {
    const ink = "#1D2A44";
    const card = "#FFFAF0";
    return {
      accent: host.accent,
      stamp: "#C23B26",
      card,
      page: "#F6ECD9",
      content: "#F6ECD9",
      ink,
      soft: "#4A5570",
      label: "#4A5570",
      rule: mix(ink, card, 0.35),
      bad: "#A3261D",
      bodyFont: FONTS.grot,
      bodySize: "16px",
    };
  },
  slots: (p, self) => {
    const cardBox = (inner: string, pad = "22px 24px", shadow = 6) =>
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${p.card}" style="background-color:${p.card};border:2px solid ${p.ink};border-right-width:${shadow}px;border-bottom-width:${shadow}px;padding:${pad};">${inner}</td></tr></table>`;
    return {
      headerRows: (h) => {
        const [hello, place] = h.greeting;
        // Le nom de l'établissement sous le lieu, sauf s'il EST le lieu (pas de ville connue).
        const name = h.town
          ? `<p style="margin:10px 0 0 0;font-family:${FONTS.grot};font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${p.soft};">${e(h.hotelName)}</p>`
          : "";
        const left =
          `<p style="margin:0;font-family:${FONTS.serif};font-size:22px;font-style:italic;color:${p.ink};">${e(hello)}</p>` +
          `<p style="margin:2px 0 0 0;font-family:${FONTS.condHeavy};font-size:72px;line-height:0.95;font-weight:400;letter-spacing:0.01em;text-transform:uppercase;color:${p.accent};text-shadow:3px 3px 0 ${p.ink};">${e(place)}</p>${name}`;
        const stamp = h.stamp
          ? `<td class="stack" width="110" valign="top" style="width:110px;"><table role="presentation" align="right" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td width="96" height="96" align="center" valign="middle" style="width:96px;height:96px;border:2px solid ${p.stamp};border-radius:50%;">` +
            `<p style="margin:0;font-family:${FONTS.grot};font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${p.stamp};">${e(h.stamp.label)}</p>` +
            `<p style="margin:2px 0 0 0;font-family:${FONTS.condHeavy};font-size:22px;line-height:1;font-weight:400;text-transform:uppercase;color:${p.stamp};">${e(h.stamp.value)}</p></td></tr></table></td>`
          : "";
        // `th`, pas `td`, pour le lieu : à côté du cachet, deux `td` donneraient « : Arrivée » dans la version texte.
        const inner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><th class="stack" align="left" valign="bottom" style="font-weight:400;text-align:left;">${left}</th>${stamp}</tr></table>`;
        return `<tr><td class="px" bgcolor="${p.page}" style="background-color:${p.page};padding:8px 40px 8px 40px;">${cardBox(inner, "24px 24px 22px 26px", 8)}</td></tr>`;
      },
      footerRow: (inner) =>
        `<tr><td class="px" bgcolor="${p.page}" style="background-color:${p.page};padding:22px 40px 8px 40px;border-top:2px dashed ${p.rule};">${inner}</td></tr>`,
      eyebrow: (text, negative) =>
        `<p style="margin:0 0 10px 0;font-family:${FONTS.grot};font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${negative ? p.bad : p.soft};">${e(text)}</p>`,
      title: ({ html }) =>
        `<h1 style="margin:0 0 14px 0;font-family:${FONTS.serif};font-size:42px;line-height:1.05;font-weight:400;font-style:italic;color:${p.ink};">${html}</h1>`,
      section: (title) =>
        `<h2 style="margin:0 0 10px 0;font-family:${FONTS.grot};font-size:13px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${p.ink};">${e(title)}</h2>`,
      recap: {
        label: st({ fontFamily: FONTS.grot, fontSize: "12px", fontWeight: "700", letterSpacing: "0.1em", textTransform: "uppercase", color: p.soft }),
        value: st({ fontFamily: FONTS.serif, fontSize: "18px", fontStyle: "italic", color: p.ink }) + TABULAR,
        room: st({ fontFamily: FONTS.serif, fontSize: "20px", fontStyle: "italic", color: p.ink }),
        price: st({ fontFamily: FONTS.grot, fontSize: "16px", fontWeight: "700", color: p.ink }) + TABULAR,
        opt: st({ fontFamily: FONTS.grot, fontSize: "14px", color: p.soft }) + TABULAR,
        totalLabel: st({ fontFamily: FONTS.grot, fontSize: "12px", fontWeight: "700", letterSpacing: "0.12em", textTransform: "uppercase", color: p.ink }),
        total: st({ fontFamily: FONTS.condHeavy, fontSize: "38px", lineHeight: "1", fontWeight: "400", color: p.accent }) + TABULAR,
        rule: `border-bottom:1px dashed ${p.rule};`,
        totalRule: `border-top:2px solid ${p.ink};`,
        wrap: (t) => cardBox(t, "6px 24px 20px 24px"),
      },
      message: (paras, sign) =>
        cardBox(
          paras.map((x) => self.p(x, { size: "20px", extra: `font-family:${FONTS.serif};font-style:italic;line-height:1.5;` })).join("") +
            `<p style="margin:0;font-family:${FONTS.serif};font-size:22px;font-style:italic;color:${p.accent};">${e(sign)}</p>`,
          "24px 26px",
        ),
      button: (label, url) =>
        box(
          `<tr><td bgcolor="${p.stamp}" style="background-color:${p.stamp};border:2px solid ${p.ink};border-right-width:5px;border-bottom-width:5px;"><a href="${e(url)}" style="display:block;padding:14px 28px;font-family:${FONTS.grot};font-size:14px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#FFFFFF;text-decoration:none;">${e(label)}</a></td></tr>`,
        ),
    };
  },
});
