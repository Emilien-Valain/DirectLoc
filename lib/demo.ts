import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { tenants } from "@/db/schema";

// Hôtel de démonstration public (site vitrine → « Essayer »). Désigné par l'env, jamais
// par un réglage en base, pour qu'aucun visiteur de l'admin démo ne puisse le désactiver.
export const DEMO_TENANT_SLUG = process.env.DEMO_TENANT_SLUG || null;

/**
 * Démos préparées pour un prospect (lib/preview.ts) : le slug réservé les marque comme démos,
 * donc tous les garde-fous de l'hôtel démo (emails, Stripe, uploads, réseau, indexation) s'appliquent.
 */
export const PREVIEW_SLUG_PREFIX = "apercu-";
export const PREVIEW_COOKIE = "dl_apercu";
export const PREVIEW_TOKEN = /^[a-f0-9]{48}$/;

export function isPreviewSlug(slug: string): boolean {
  return slug.startsWith(PREVIEW_SLUG_PREFIX);
}

export async function isDemoTenant(tenantId: string): Promise<boolean> {
  const [row] = await db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  return !!row && isDemoSlug(row.slug);
}

/** Même test sans requête quand le tenant (donc son slug) est déjà chargé. */
export function isDemoSlug(slug: string): boolean {
  return isPreviewSlug(slug) || (!!DEMO_TENANT_SLUG && slug === DEMO_TENANT_SLUG);
}

/** Compte admin de l'hôtel démo (seedé par lib/demo-seed.ts, connecté par /essayer). */
export function demoUserEmail(): string {
  return `demo@${process.env.DEMO_TENANT_DOMAIN || "demo.local"}`;
}

const PREVIEW_EMAIL_DOMAIN = "@apercu.invalid";

/** Compte admin d'une démo de prospect : un par démo, supprimé avec elle. */
export function previewUserEmail(slug: string): string {
  return slug + PREVIEW_EMAIL_DOMAIN;
}

/** Compte ouvert sans mot de passe à tout visiteur d'une démo. */
export function isDemoUserEmail(email: string | undefined): boolean {
  return !!email && (email === demoUserEmail() || email.endsWith(PREVIEW_EMAIL_DOMAIN));
}

const DEMO_FORBIDDEN_AUTH_PATHS = new Set([
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/update-user",
  "/update-session",
  "/change-password",
  "/set-password",
  "/change-email",
  "/delete-user",
  "/link-social",
  "/unlink-account",
]);

/** Routes Better Auth interdites au compte démo partagé (voir hook `before` de lib/auth.ts). */
export function isDemoForbiddenAuthPath(path: string | undefined): boolean {
  return !!path && DEMO_FORBIDDEN_AUTH_PATHS.has(path);
}
