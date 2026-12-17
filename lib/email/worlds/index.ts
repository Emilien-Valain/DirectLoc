/**
 * Registre des mondes email, indexé par la clé de template du site. Le typage exhaustif
 * (`Record<TemplateName, …>`) fait échouer `tsc` si un template du site n'a pas de monde email.
 */
import type { TemplateName, TenantConfig } from "@/lib/tenant-context";
import type { EmailWorld, World } from "@/lib/email/world";
import { affiche } from "@/lib/email/worlds/affiche";
import { carnet } from "@/lib/email/worlds/carnet";
import { defilant } from "@/lib/email/worlds/defilant";
import { guide } from "@/lib/email/worlds/guide";
import { linge } from "@/lib/email/worlds/linge";
import { plaque } from "@/lib/email/worlds/plaque";
import { postale } from "@/lib/email/worlds/postale";
import { standard } from "@/lib/email/worlds/standard";

export const EMAIL_WORLDS: Record<TemplateName, EmailWorld> = {
  classic: plaque,
  boutique: linge,
  affiche,
  standard,
  carnet,
  guide,
  defilant,
  postale,
};

/** Le monde du template de l'hôte, couleurs bornées ; clé inconnue → Plaque (comme le site). */
export function worldFor(config: TenantConfig): World {
  const world = (config.template && EMAIL_WORLDS[config.template]) || EMAIL_WORLDS.classic;
  return world.resolve(config);
}
