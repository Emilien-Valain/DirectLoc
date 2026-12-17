/**
 * Univers de chaque template du site : feuille CSS (`components/public/templates/<tpl>.css`)
 * et couleurs par défaut quand l'hôte n'en a pas choisi. Seule source de ces défauts,
 * pour le site (PublicLayout) comme pour les emails (lib/email/world.ts). Pur.
 */
import type { TemplateName, TenantConfig } from "@/lib/tenant-context";

export const SITE_TEMPLATES = {
  classic: { tpl: "plaque", primary: "#1F3B7A", secondary: "#D8D3C6" },
  boutique: { tpl: "linge", primary: "#B23A3A", secondary: "#E2DED3" },
  affiche: { tpl: "affiche", primary: "#1F3B57", secondary: "#F2B33D" },
  standard: { tpl: "standard", primary: "#2A5C40", secondary: "#F4F1EC" },
  carnet: { tpl: "carnet", primary: "#2F6B47", secondary: "#F5F1E9" },
  guide: { tpl: "guide", primary: "#2F6B47", secondary: "#FBFAF7" },
  defilant: { tpl: "defilant", primary: "#2F6B47", secondary: "#F2F0E8" },
  postale: { tpl: "postale", primary: "#2F6B47", secondary: "#F6ECD9" },
} as const satisfies Record<TemplateName, { tpl: string; primary: string; secondary: string }>;

/** L'univers du template de l'hôte ; clé absente ou inconnue → Plaque. */
export function siteTemplate(config: Pick<TenantConfig, "template">) {
  return SITE_TEMPLATES[config.template ?? "classic"] ?? SITE_TEMPLATES.classic;
}
