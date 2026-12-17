/** Classique (`standard`) : bandeau de marque arrondi, pastilles, cartes douces. */
import { mix } from "@/lib/email/colors";
import { defineWorld, type BasePalette } from "@/lib/email/world";
import { FONTS, TABULAR, box, escapeHtml as e, logoImg, st } from "@/lib/email/html";

type Palette = BasePalette & { brand: string; tint: string };

export const standard = defineWorld<Palette>({
  key: "standard",
  name: "Classique",
  hostColors: {
    // 0,42 : la valeur réellement en production dans standard.css (décision 12).
    brand: { from: "primaryColor", siteVar: "--st-brand", bounds: { lMax: 0.42 } },
  },
  palette: (host) => ({
    brand: host.brand,
    tint: mix(host.brand, "#FFFFFF", 0.07),
    page: "#FAFAF9",
    content: "#FFFFFF",
    ink: "#1C1917",
    soft: "#57534E",
    label: "#57534E",
    rule: "#E7E5E4",
    bad: "#B91C1C",
    bodyFont: FONTS.grot,
    bodySize: "16px",
  }),
  slots: (p, self) => ({
    headerRows: (h) => {
      const tile = box(
        `<tr><td width="48" height="48" align="center" valign="middle" bgcolor="#FFFFFF" style="width:48px;height:48px;background-color:#FFFFFF;border-radius:12px;font-family:${FONTS.grot};font-size:18px;font-weight:700;color:${p.brand};">${e(h.initials)}</td></tr>`,
      );
      const logo = logoImg(h.logoUrl, h.hotelName, 48);
      const mark = logo ? box(`<tr><td bgcolor="#FFFFFF" style="background-color:#FFFFFF;border-radius:12px;padding:8px 12px;">${logo}</td></tr>`) : tile;
      const town = h.town ? `<p style="margin:6px 0 0 0;font-family:${FONTS.grot};font-size:15px;color:#FFFFFF;">${e(h.town)}</p>` : "";
      return (
        `<tr><td class="px" bgcolor="${p.content}" style="background-color:${p.content};padding:20px 20px 0 20px;border-radius:24px 24px 0 0;">` +
        box(
          `<tr><td bgcolor="${p.brand}" style="background-color:${p.brand};border-radius:18px;padding:28px 28px 30px 28px;">${mark}` +
            `<p style="margin:18px 0 0 0;font-family:${FONTS.grot};font-size:30px;line-height:1.1;font-weight:700;letter-spacing:-0.025em;color:#FFFFFF;">${e(h.hotelName)}</p>${town}</td></tr>`,
          ' width="100%"',
        ) +
        `</td></tr>`
      );
    },
    eyebrow: (text, negative) => {
      const bg = negative ? "#FEF2F2" : p.tint;
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 14px 0;"><tr><td bgcolor="${bg}" style="background-color:${bg};border-radius:999px;padding:6px 14px;font-family:${FONTS.grot};font-size:13px;font-weight:600;color:${negative ? p.bad : p.brand};">${e(text)}</td></tr></table>`;
    },
    title: ({ html }) =>
      `<h1 style="margin:0 0 14px 0;font-family:${FONTS.grot};font-size:34px;line-height:1.08;font-weight:700;letter-spacing:-0.025em;color:${p.ink};">${html}</h1>`,
    recap: {
      price: st({ fontFamily: FONTS.grot, fontSize: "16px", color: p.ink, fontWeight: "700" }) + TABULAR,
      total: st({ fontFamily: FONTS.grot, fontSize: "26px", color: p.brand, fontWeight: "700", letterSpacing: "-0.02em" }) + TABULAR,
      totalRule: `border-top:1px solid ${p.ink};`,
      wrap: (t) => box(`<tr><td style="border:1px solid ${p.rule};border-radius:18px;padding:8px 24px 20px 24px;">${t}</td></tr>`, ' width="100%"'),
    },
    message: (paras, sign) =>
      box(
        `<tr><td bgcolor="${p.tint}" style="background-color:${p.tint};border-radius:18px;padding:22px 24px;">${paras.map((x) => self.p(x)).join("")}${self.p(`— ${e(sign)}`, { color: p.soft, extra: "margin:0;" })}</td></tr>`,
        ' width="100%"',
      ),
    button: (label, url) =>
      box(
        `<tr><td bgcolor="${p.brand}" style="background-color:${p.brand};border-radius:12px;"><a href="${e(url)}" style="display:block;padding:15px 28px;font-family:${FONTS.grot};font-size:16px;font-weight:600;color:#FFFFFF;text-decoration:none;">${e(label)}</a></td></tr>`,
      ),
  }),
});
