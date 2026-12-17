/** Le Linge de maison (`boutique`) : rayures tissées, monogramme brodé, serviettes à surpiqûre. */
import { bound } from "@/lib/email/colors";
import { defineWorld, type BasePalette } from "@/lib/email/world";
import { FONTS, TABULAR, box, escapeHtml as e, logoImg, spacer, st, table } from "@/lib/email/html";

type Palette = BasePalette & { stripe: string; deep: string; napkin: string };

export const linge = defineWorld<Palette>({
  key: "boutique",
  name: "Le Linge de maison",
  hostColors: {
    stripe: { from: "primaryColor", siteVar: "--l-stripe", bounds: { lMax: 0.5 } },
    linen: { from: "secondaryColor", siteVar: "--s-ground", bounds: { lMin: 0.85, cMax: 0.04 }, mixToward: { color: "#D6D4CC", ratio: 0.5 } },
  },
  palette: (host) => ({
    stripe: host.stripe,
    deep: bound(host.stripe, { lDelta: -0.1 }),
    napkin: "#FDFDFB",
    page: host.linen,
    content: host.linen,
    ink: "#262B36",
    soft: "#4A4F5A",
    label: "#4A4F5A",
    rule: "#8D8A82",
    bad: "#A3261E",
    bodyFont: FONTS.serif,
    bodySize: "17px",
  }),
  slots: (p, self) => {
    const band = `<tr><td>${table(spacer(12, p.stripe) + spacer(6) + spacer(4, p.stripe) + spacer(6) + spacer(12, p.stripe))}</td></tr>`;
    const napkin = (inner: string) =>
      box(
        `${spacer(10, p.stripe)}<tr><td bgcolor="${p.napkin}" style="background-color:${p.napkin};padding:6px;">${box(
          `<tr><td style="border:1.5px dashed ${p.rule};padding:14px 20px 18px 20px;">${inner}</td></tr>`,
          ' width="100%"',
        )}</td></tr>`,
        ' width="100%"',
      );
    return {
      outerPad: "0 0 32px 0",
      headerRows: (h) => {
        const mark =
          logoImg(h.logoUrl, h.hotelName, 64) ??
          box(
            `<tr><td width="64" height="64" align="center" valign="middle" style="width:64px;height:64px;border:1.5px dashed ${p.stripe};border-radius:50%;font-family:${FONTS.heavy};font-size:22px;font-weight:900;letter-spacing:-0.02em;color:${p.deep};">${e(h.initials)}</td></tr>`,
            ' align="center" style="margin:0 auto;"',
          );
        const town = h.town
          ? `<p style="margin:8px 0 0 0;font-family:${FONTS.grot};font-size:14px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${p.soft};text-align:center;">${e(h.town)}</p>`
          : "";
        return (
          band +
          `<tr><td class="px" bgcolor="${p.page}" style="background-color:${p.page};padding:32px 40px 8px 40px;">${mark}` +
          `<p style="margin:16px 0 0 0;font-family:${FONTS.heavy};font-size:32px;line-height:1.05;font-weight:900;letter-spacing:-0.03em;color:${p.deep};text-align:center;">${e(h.hotelName)}</p>${town}</td></tr>`
        );
      },
      footerRow: (inner) => band + `<tr><td class="px" bgcolor="${p.page}" style="background-color:${p.page};padding:24px 40px 8px 40px;">${inner}</td></tr>`,
      footer: { font: FONTS.grot, soft: p.soft, strong: p.ink },
      eyebrow: (text, negative) =>
        `<p style="margin:0 0 10px 0;font-family:${FONTS.heavy};font-size:15px;font-weight:900;letter-spacing:0.01em;color:${negative ? p.ink : p.deep};">${e(text)}</p>`,
      title: ({ html }) =>
        `<h1 style="margin:0 0 14px 0;font-family:${FONTS.heavy};font-size:36px;line-height:1.05;font-weight:900;letter-spacing:-0.025em;color:${p.ink};">${html}</h1>`,
      section: (title) =>
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="48" style="width:48px;margin:0 0 10px 0;">${spacer(4, p.stripe)}${spacer(3)}${spacer(4, p.stripe)}</table>` +
        `<h2 style="margin:0 0 12px 0;font-family:${FONTS.heavy};font-size:20px;font-weight:900;letter-spacing:-0.01em;color:${p.deep};">${e(title)}</h2>`,
      recap: {
        label: st({ fontFamily: FONTS.serif, fontSize: "16px", color: p.soft }),
        value: st({ fontFamily: FONTS.serif, fontSize: "16px", color: p.ink }) + TABULAR,
        room: st({ fontFamily: FONTS.heavy, fontSize: "17px", fontWeight: "900", letterSpacing: "-0.01em", color: p.ink }),
        price: st({ fontFamily: FONTS.heavy, fontSize: "17px", fontWeight: "900", color: p.deep }) + TABULAR,
        opt: st({ fontFamily: FONTS.serif, fontSize: "15px", color: p.soft }) + TABULAR,
        totalLabel: st({ fontFamily: FONTS.heavy, fontSize: "17px", fontWeight: "900", color: p.ink }),
        total: st({ fontFamily: FONTS.heavy, fontSize: "26px", fontWeight: "900", letterSpacing: "-0.02em", color: p.deep }) + TABULAR,
        rule: `border-bottom:1px dashed ${p.rule};`,
        totalRule: `border-top:2px solid ${p.ink};`,
        wrap: napkin,
      },
      message: (paras, sign) =>
        napkin(
          paras.map((x) => self.p(x, { size: "19px", extra: "line-height:1.6;" })).join("") +
            `<p style="margin:0;font-family:${FONTS.heavy};font-size:15px;font-weight:900;color:${p.deep};">${e(sign)}</p>`,
        ),
      button: (label, url) =>
        box(
          `<tr><td bgcolor="${p.stripe}" style="background-color:${p.stripe};border-radius:3px;"><a href="${e(url)}" style="display:block;padding:15px 28px;font-family:${FONTS.heavy};font-size:17px;font-weight:900;color:#FFFFFF;text-decoration:none;">${e(label)}</a></td></tr>`,
        ),
    };
  },
});
