/**
 * Couleurs des emails : la couleur de l'hôte bornée comme sur le site
 * (`oklch(from c min(l, X) min(c, Y) h)`), calculée ici en hex car les clients
 * mail ne lisent ni `oklch()` ni les variables CSS. Pur, testé en unitaire.
 */

type Rgb = [number, number, number];

const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLin = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** `#1F3B7A` → [0..1]³ ; `null` si ce n'est pas un hex à 6 chiffres. */
export function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255) as Rgb;
}

function toHex(rgb: Rgb): string {
  return "#" + rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * 255))).toString(16).padStart(2, "0").toUpperCase()).join("");
}

function toOklch([r, g, b]: Rgb): [number, number, number] {
  const [lr, lg, lb] = [toLin(r), toLin(g), toLin(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

function oklchToLin(L: number, C: number, H: number): Rgb {
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** Hors gamut sRGB : on réduit la chroma, comme le navigateur (à peu près). */
function oklchToHex(L: number, C: number, H: number): string {
  let lin = oklchToLin(L, C, H);
  for (let i = 0; i < 60 && !lin.every((c) => c >= -1e-4 && c <= 1 + 1e-4); i++) {
    C *= 0.95;
    lin = oklchToLin(L, C, H);
  }
  return toHex(lin.map((c) => fromLin(Math.max(0, Math.min(1, c)))) as Rgb);
}

export type Bounds = { lMax?: number; lMin?: number; cMax?: number; lDelta?: number };

/** La couleur bornée en luminosité / chroma (puis décalée de `lDelta`), en hex. */
export function bound(hex: string, { lMax, lMin, cMax, lDelta = 0 }: Bounds): string {
  const rgb = parseHex(hex);
  if (!rgb) throw new Error(`Couleur invalide : ${hex}`);
  let [L, C] = toOklch(rgb);
  const H = toOklch(rgb)[2];
  if (lMax !== undefined) L = Math.min(L, lMax);
  if (lMin !== undefined) L = Math.max(L, lMin);
  if (cMax !== undefined) C = Math.min(C, cMax);
  return oklchToHex(L + lDelta, C, H);
}

/** `color-mix(in srgb, a t, b)`. */
export function mix(a: string, b: string, t: number): string {
  const [ra, rb] = [parseHex(a), parseHex(b)];
  if (!ra || !rb) throw new Error(`Couleur invalide : ${a} / ${b}`);
  return toHex(ra.map((x, i) => x * t + rb[i] * (1 - t)) as Rgb);
}

function luminance(hex: string): number {
  const [r, g, b] = (parseHex(hex) ?? [0, 0, 0]).map(toLin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG entre deux couleurs (1 à 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
