import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, clientRateKey } from "@/lib/rate-limit";
import { reportBrowserError } from "@/lib/error-reporting";
import { ERROR_SURFACES, isNoise, MAX_MESSAGE, MAX_STACK, type ErrorSurface } from "@/lib/error-scrub";
import { isUuid } from "@/lib/validation";

/**
 * POST /api/client-error : erreurs JavaScript des navigateurs (sites des hôtels, vitrine, admin),
 * relayées vers l'error tracking PostHog. Le navigateur du touriste ne parle qu'au domaine de l'hôtel.
 *
 * Toujours 204 (même refusé) : rien à apprendre pour un abuseur. Limites : 20 envois par IP
 * sur 10 min, corps de 16 Ko. Le tenant vient de l'hôte (x-tenant-id posé par le proxy), jamais du corps.
 */

const MAX_BODY = 16 * 1024;
const RULE = { name: "client-error", limit: 20, windowSec: 600 };
const KINDS = ["error", "unhandledrejection", "boundary"] as const;

const done = () => new NextResponse(null, { status: 204 });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);

export async function POST(request: NextRequest) {
  if (Number(request.headers.get("content-length")) > MAX_BODY) return done();
  if (checkRateLimit(RULE, clientRateKey(request.headers)).limited) return done();

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return done();
  }
  if (raw.length > MAX_BODY) return done();

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return done();
    body = parsed;
  } catch {
    return done();
  }

  const message = str(body.message, MAX_MESSAGE);
  const kind = KINDS.find((k) => k === body.kind);
  if (!message || !kind) return done();
  const filename = str(body.filename, 500);
  if (isNoise({ message, filename, origin: request.nextUrl.origin })) return done();

  const tenantHeader = request.headers.get("x-tenant-id");
  const tenantId = tenantHeader && isUuid(tenantHeader) ? tenantHeader : null;
  const path = str(body.path, 500) ?? "/";
  // Surface déduite côté serveur : un hôtel = site public ou admin ; sans hôtel = vitrine.
  const surface: ErrorSurface = !tenantId ? "vitrine" : path.startsWith("/admin") ? "admin" : "tenant_site";
  if (!ERROR_SURFACES.includes(surface)) return done();

  reportBrowserError(
    {
      name: str(body.name, 100) || "Error",
      message,
      stack: str(body.stack, MAX_STACK),
      kind,
      userAgent: request.headers.get("user-agent")?.slice(0, 300),
    },
    surface,
    { tenantId, path, ...(str(body.digest, 100) ? { digest: str(body.digest, 100) } : {}) },
  );
  return done();
}
