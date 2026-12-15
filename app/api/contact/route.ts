import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { tenants } from "@/db/schema";
import type { TenantConfig } from "@/lib/tenant-context";
import { isUuid } from "@/lib/validation";

/**
 * GET /api/contact : nom, téléphone et email publics de l'hôtel (déjà affichés sur son site).
 * Pour la page d'erreur (composant client) : réserver quand même par téléphone ou email.
 */
export async function GET(request: NextRequest) {
  const tenantId = request.headers.get("x-tenant-id");
  if (!tenantId || !isUuid(tenantId)) return new NextResponse("Not Found", { status: 404 });
  const [t] = await db
    .select({ name: tenants.name, config: tenants.config })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!t) return new NextResponse("Not Found", { status: 404 });
  const config = (t.config ?? {}) as TenantConfig;
  return NextResponse.json(
    { name: t.name, phone: config.phone ?? null, email: config.email ?? null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
