/**
 * Registre des mondes email, indexé par la clé de template du site. Le typage exhaustif
 * (`Record<TemplateName, …>`) fait échouer `tsc` si un template du site n'a pas de monde email.
 */
import type { TemplateName, TenantConfig } from "@/lib/tenant-context";
import type { EmailWorld, World } from "@/lib/email/world";
import { plaque } from "@/lib/email/worlds/plaque";

// TODO(emails-voyageur 03) : un monde par template ; d'ici là, tous rendent la Plaque.
export const EMAIL_WORLDS: Record<TemplateName, EmailWorld> = {
  classic: plaque,
  boutique: plaque,
  affiche: plaque,
  standard: plaque,
  carnet: plaque,
  guide: plaque,
  defilant: plaque,
  postale: plaque,
};

/** Le monde du template de l'hôte, couleurs bornées ; clé inconnue → Plaque (comme le site). */
export function worldFor(config: TenantConfig): World {
  const world = (config.template && EMAIL_WORLDS[config.template]) || EMAIL_WORLDS.classic;
  return world.resolve(config);
}
