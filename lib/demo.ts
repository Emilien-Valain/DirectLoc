import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { tenants } from "@/db/schema";

// Hôtel de démonstration public (site vitrine → « Essayer »). Désigné par l'env, jamais
// par un réglage en base, pour qu'aucun visiteur de l'admin démo ne puisse le désactiver.
export const DEMO_TENANT_SLUG = process.env.DEMO_TENANT_SLUG || null;

export async function isDemoTenant(tenantId: string): Promise<boolean> {
  if (!DEMO_TENANT_SLUG) return false;
  const [row] = await db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  return row?.slug === DEMO_TENANT_SLUG;
}

/** Même test sans requête quand le tenant (donc son slug) est déjà chargé. */
export function isDemoSlug(slug: string): boolean {
  return !!DEMO_TENANT_SLUG && slug === DEMO_TENANT_SLUG;
}

/** Compte admin de l'hôtel démo (seedé par lib/demo-seed.ts, connecté par /essayer). */
export function demoUserEmail(): string {
  return `demo@${process.env.DEMO_TENANT_DOMAIN || "demo.local"}`;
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
