/**
 * Un « monde » email = la déclinaison d'un template du site (ADR à venir : un monde = une configuration).
 *
 * Un monde déclare :
 * - `hostColors` : ce que deviennent les couleurs de l'hôte, en DONNÉES (borne OKLCH, mélange) ;
 *   le test anti-dérive les compare aux CSS des templates du site ;
 * - `palette` : ses couleurs et polices fixes, plus les couleurs de l'hôte bornées ;
 * - `slots` : uniquement les briques qui diffèrent du monde de base.
 *
 * `build.ts` ne connaît aucun monde par son nom : un nouveau monde = un nouveau fichier.
 */
import type { TemplateName, TenantConfig } from "@/lib/tenant-context";
import { bound, mix, parseHex, type Bounds } from "@/lib/email/colors";
import { SITE_TEMPLATES } from "@/lib/site-templates";
import { FONTS, TABULAR, box, escapeHtml as e, st } from "@/lib/email/html";

export type HostColorRule = {
  from: "primaryColor" | "secondaryColor";
  /**
   * Variable CSS du template du site que cette règle reproduit (`--s-plate`…) : le test
   * anti-dérive compare la règle à sa définition dans `components/public/templates/<tpl>.css`.
   */
  siteVar: string;
  bounds: Bounds;
  /** Puis `color-mix(in srgb, couleur ratio, toward)`. */
  mixToward?: { color: string; ratio: number };
};

/** Ce dont le monde de base a besoin ; chaque monde y ajoute ses propres couleurs. */
export type BasePalette = {
  /** Fond extérieur (autour de la colonne de 600 px) et fond des zones sans carte. */
  page: string;
  /** Fond de la zone de contenu. */
  content: string;
  ink: string;
  soft: string;
  label: string;
  rule: string;
  /** Couleur des emails « négatifs » (annulation) : jamais un rouge codé ailleurs. */
  bad: string;
  bodyFont: string;
  bodySize: string;
};

/** Ce que l'en-tête d'un monde peut afficher (tout est facultatif sauf le nom). */
export type HeaderContext = {
  hotelName: string;
  town: string | null;
  initials: string;
  logoUrl: string | null;
  /** « Bons baisers de » + lieu (ville, sinon nom de l'établissement). */
  greeting: [string, string];
  /** Tampon facultatif (« Arrivée » / « 14 mai »), selon le type d'email. */
  stamp: { label: string; value: string } | null;
};

/** Zone d'un bloc : `hero` = titre et récap (bandeau de l'Affiche), `main` = le reste. */
export type Zone = "hero" | "main";

export type Cell = { bg: string; pad: string; extra?: string };

export type World = BasePalette & {
  key: TemplateName;
  name: string;
  /** Marge autour de la colonne. */
  outerPad: string;

  p(text: string, o?: { size?: string; color?: string; extra?: string }): string;
  strong(html: string): string;

  /** Lignes `<tr>` de l'en-tête (bande, plaque…). */
  headerRows(h: HeaderContext): string;
  /** Le titre et le récap ont-ils leur propre fond (bandeau de l'Affiche) ? Sinon une seule zone. */
  heroBand: boolean;
  /** Cellule qui porte un groupe de blocs de même zone. */
  contentCell(zone: Zone, first: boolean): Cell;
  /** Ligne `<tr>` du pied, autour du contenu commun. */
  footerRow(inner: string): string;
  footer: { font: string; soft: string; strong: string };

  eyebrow(text: string, negative: boolean): string;
  /** `two` : titre en deux temps (« À vendredi, » / « Claire. ») pour les mondes qui le stylent. */
  title(t: { html: string; two: [string, string] | null; negative: boolean }): string;
  leadColor: string;
  section(title: string, zone: Zone): string;

  recap: {
    label: string;
    value: string;
    room: string;
    price: string;
    opt: string;
    totalLabel: string;
    total: string;
    rule: string;
    totalRule: string;
    /** Ligne total sur fond plein (plaque émaillée…) ; sinon filet. */
    totalBg: string | null;
    roomNum(i: number): string;
    wrap(tableHtml: string): string;
  };
  facts: { label: string; value: string; rule: string };
  message(paragraphs: string[], sign: string): string;
  button(label: string, url: string): string;
};

export type WorldDef<P extends BasePalette = BasePalette> = {
  key: TemplateName;
  name: string;
  hostColors: Record<string, HostColorRule>;
  palette(host: Record<string, string>): P;
  slots?(p: P, self: World): WorldSlots;
};

/** Ce qu'un monde surcharge ; le récap se surcharge clé par clé. */
export type WorldSlots = Partial<Omit<World, "recap">> & { recap?: Partial<World["recap"]> };

/** Couleur de l'hôte bornée selon la règle ; couleur absente ou invalide → défaut du template (SITE_TEMPLATES). */
export function applyHostRule(rule: HostColorRule, config: Pick<TenantConfig, "primaryColor" | "secondaryColor">, key: TemplateName): string {
  const raw = config[rule.from];
  const defaults = SITE_TEMPLATES[key];
  const base = raw && parseHex(raw) ? raw : rule.from === "primaryColor" ? defaults.primary : defaults.secondary;
  const bounded = bound(base, rule.bounds);
  return rule.mixToward ? mix(bounded, rule.mixToward.color, rule.mixToward.ratio) : bounded;
}

function baseSlots(p: BasePalette, self: World): Omit<World, keyof BasePalette | "key" | "name"> {
  const rule = `border-bottom:1px solid ${p.rule};`;
  return {
    outerPad: "32px 0",
    p: (text, o = {}) =>
      `<p style="margin:0 0 14px 0;font-family:${p.bodyFont};font-size:${o.size ?? p.bodySize};line-height:1.55;color:${o.color ?? p.ink};${o.extra ?? ""}">${text}</p>`,
    strong: (html) => `<strong style="font-weight:700;">${html}</strong>`,

    headerRows: (h) =>
      `<tr><td class="px" style="padding:8px 40px 8px 40px;"><p style="margin:0;font-family:${FONTS.grot};font-size:26px;font-weight:700;color:${p.ink};text-align:center;">${e(h.hotelName)}</p></td></tr>`,
    heroBand: false,
    contentCell: () => ({ bg: p.content, pad: "36px 40px 40px 40px" }),
    footerRow: (inner) =>
      `<tr><td class="px" bgcolor="${p.page}" style="background-color:${p.page};padding:24px 40px 8px 40px;border-top:1px solid ${p.rule};">${inner}</td></tr>`,
    footer: { font: p.bodyFont, soft: p.soft, strong: p.ink },

    eyebrow: (text, negative) =>
      `<p style="margin:0 0 10px 0;font-family:${FONTS.grot};font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${negative ? p.bad : p.label};">${e(text)}</p>`,
    title: ({ html }) =>
      `<h1 style="margin:0 0 16px 0;font-family:${FONTS.grot};font-size:34px;line-height:1.1;font-weight:700;color:${p.ink};">${html}</h1>`,
    leadColor: p.soft,
    section: (title) => `<h2 style="margin:0 0 12px 0;font-family:${FONTS.grot};font-size:18px;font-weight:700;color:${p.ink};">${e(title)}</h2>`,

    recap: {
      label: st({ fontFamily: p.bodyFont, fontSize: "15px", color: p.soft }),
      value: st({ fontFamily: p.bodyFont, fontSize: "15px", color: p.ink, fontWeight: "600" }) + TABULAR,
      room: st({ fontFamily: p.bodyFont, fontSize: "16px", color: p.ink, fontWeight: "700" }),
      price: st({ fontFamily: p.bodyFont, fontSize: "16px", color: p.ink, fontWeight: "700" }) + TABULAR,
      opt: st({ fontFamily: p.bodyFont, fontSize: "14px", color: p.soft }) + TABULAR,
      totalLabel: st({ fontFamily: p.bodyFont, fontSize: "15px", color: p.ink, fontWeight: "700" }),
      total: st({ fontFamily: p.bodyFont, fontSize: "24px", color: p.ink, fontWeight: "700" }) + TABULAR,
      rule,
      totalRule: `border-top:2px solid ${p.ink};`,
      totalBg: null,
      roomNum: () => "",
      wrap: (t) => t,
    },
    // Par défaut le bloc pratique reprend les styles du récap (lus sur `self` : un monde qui
    // surcharge le récap n'a pas à répéter le bloc pratique).
    get facts() {
      return { label: self.recap.label, value: self.recap.value, rule: self.recap.rule };
    },
    message: (paras, sign) => paras.map((x) => self.p(x)).join("") + self.p(`— ${e(sign)}`, { color: p.soft, extra: "margin:0;" }),
    button: (label, url) =>
      box(
        `<tr><td bgcolor="${p.ink}" style="background-color:${p.ink};border-radius:6px;"><a href="${e(url)}" style="display:block;padding:14px 28px;font-family:${p.bodyFont};font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;">${e(label)}</a></td></tr>`,
      ),
  };
}

/** Un monde déclaré : ses règles de couleur (lues par le test anti-dérive) et son rendu pour un hôte. */
export type EmailWorld = Pick<WorldDef, "key" | "name" | "hostColors"> & { resolve(config: TenantConfig): World };

export function defineWorld<P extends BasePalette>(def: WorldDef<P>): EmailWorld {
  return { key: def.key, name: def.name, hostColors: def.hostColors, resolve: (config) => resolveWorld(def, config) };
}

/** Le monde prêt à rendre, couleurs de l'hôte bornées. */
function resolveWorld<P extends BasePalette>(def: WorldDef<P>, config: TenantConfig): World {
  const host = Object.fromEntries(Object.entries(def.hostColors).map(([k, r]) => [k, applyHostRule(r, config, def.key)]));
  const p = def.palette(host);
  const self = { key: def.key, name: def.name } as World;
  const base = baseSlots(p, self);
  const { recap, ...own } = def.slots?.(p, self) ?? {};
  // Propriétés copiées avec leurs accesseurs (le `facts` par défaut lit `self.recap`).
  for (const part of [p, base, own, { recap: { ...base.recap, ...recap } }]) {
    Object.defineProperties(self, Object.getOwnPropertyDescriptors(part));
  }
  return self;
}
