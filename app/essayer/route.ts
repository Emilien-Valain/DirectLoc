import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { tenants } from "@/db/schema";
import { demoUserEmail, isDemoSlug, isPreviewSlug, previewUserEmail } from "@/lib/demo";
import { captureServer, partnerCode } from "@/lib/analytics";

// Domaine de l'hôtel démo : chaque visite ouvre sa propre session admin (2 h) puis va sur /admin.
// Le domaine vitrine redirige ici depuis proxy.ts ; tout autre tenant → 404.
export async function GET(request: Request) {
  const h = await headers();
  const tenantId = h.get("x-tenant-id");
  const [tenant] = tenantId
    ? await db.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, tenantId)).limit(1)
    : [];
  if (!tenantId || !tenant || !isDemoSlug(tenant.slug)) {
    return new Response("Not Found", { status: 404 });
  }

  const preview = isPreviewSlug(tenant.slug);
  const { headers: authHeaders } = await auth.api
    .demoSignIn({ body: { email: preview ? previewUserEmail(tenant.slug) : demoUserEmail() }, headers: h, returnHeaders: true })
    .catch(() => ({ headers: null })); // compte démo absent (seed pas encore passé)
  if (!authHeaders) return new Response("Not Found", { status: 404 });

  // Démo de prospect : aucun suivi des ouvertures (choix commercial).
  if (!preview) {
    const ref = partnerCode(new URL(request.url).searchParams.get("ref"));
    captureServer("demo_opened", { surface: "admin", tenant_id: tenantId, partner_code: ref });
  }

  const res = new Response(null, { status: 302, headers: { Location: "/admin", "Cache-Control": "no-store" } });
  for (const cookie of authHeaders.getSetCookie()) res.headers.append("Set-Cookie", cookie);
  return res;
}
