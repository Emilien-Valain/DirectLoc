/** Petits outils de noms de lieu pour les templates publics et les emails (logique pure, testée en unitaire). */

import type { TenantConfig } from "@/lib/tenant-context";

/** Code postal trouvé dans une adresse (« 85590 »), sinon null. */
export function postcodeOf(address: string | null | undefined) {
  return (address ?? "").match(/\b(\d{5})\b/)?.[1] ?? null;
}

/** « Bons baisers des » + « Epesses » : la préposition suit l'article du lieu. */
export function greeting(place: string): [string, string] {
  const p = place.trim();
  const m = p.match(/^(les|le)\s+(.+)$/i);
  if (m) return [m[1].toLowerCase() === "les" ? "Bons baisers des" : "Bons baisers du", m[2]];
  if (/^[aeiouyhéèêàâîôû]/i.test(p)) return ["Bons baisers d’", p];
  return ["Bons baisers de", p];
}

/** Dernier segment de l'adresse (« 85590 Les Epesses ») : ligne de lieu honnête. */
export function placeLine(config: TenantConfig) {
  const parts = (config.address ?? "").split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
  return parts.at(-1) ?? null;
}

/** Commune seule (« Les Epesses ») : ville déclarée, sinon fin d'adresse sans code postal. */
export function townName(config: TenantConfig) {
  const town = config.city ?? placeLine(config)?.replace(/^\d{5}\s*/, "");
  return town?.trim() || null;
}

/** Initiales de la maison (monogramme / pastille) quand il n'y a pas de logo. */
export function initials(name: string) {
  const words = name
    .split(/[\s'’-]+/)
    .filter((w) => w.length > 2 || /^[A-ZÉ]/.test(w))
    .filter((w) => !/^(le|la|les|des|du|de|l)$/i.test(w));
  return (words.length ? words : [name])
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
}
