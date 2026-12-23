import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { and, eq, gt, inArray } from "drizzle-orm";
import { PREVIEW_COOKIE, PREVIEW_SLUG_PREFIX, PREVIEW_TOKEN } from "@/lib/demo";
import { apexHost } from "@/lib/tenant-host";
import { tenants, userTenants } from "@/db/schema";
import { checkRateLimit, clientRateKey, type RateLimitRule } from "@/lib/rate-limit";

// ── Rate limiting rules ───────────────────────────────────────────────────────

// Pas de règle "login" : le matcher exclut /api/auth, et Better Auth limite
// déjà /sign-in* lui-même en production (3 req / 10 s par IP).
const RATE_RULES: Record<string, RateLimitRule> = {
  api: { name: "api-public", limit: 60, windowSec: 60 },
  // /essayer crée une session en base à chaque visite.
  essayer: { name: "essayer", limit: 20, windowSec: 60 },
  // /p/<jeton> : ouverture d'une démo de prospect.
  apercu: { name: "apercu", limit: 30, windowSec: 60 },
  // /voisin/<slug> écrit un Renvoi en base à chaque clic.
  voisin: { name: "voisin", limit: 20, windowSec: 60 },
  // /reserver/chambres : ~3 requêtes SQL par chambre ; généreux pour un humain qui change de dates.
  search: { name: "search", limit: 60, windowSec: 60 },
  // /payer/<token> : chaque « Payer » ouvre une Checkout Stripe.
  payer: { name: "payer", limit: 20, windowSec: 60 },
};

// ── Cache in-memory tenant (5 min) ──────────────────────────────────────────

type CachedTenant = {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  config: unknown;
  createdAt: Date | null;
  expiresAt: number;
};

const tenantCache = new Map<string, CachedTenant>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

async function resolveTenant(host: string): Promise<CachedTenant | null> {
  const now = Date.now();

  const cached = tenantCache.get(host);
  if (cached && cached.expiresAt > now) {
    return cached;
  }

  let tenant: Omit<CachedTenant, "expiresAt"> | undefined;

  if (host === "localhost" || host.endsWith(".localhost")) {
    // En dev local : lookup par slug
    // - localhost seul → PUBLIC_TENANT_SLUG dans .env.local
    // - <slug>.localhost → slug extrait du sous-domaine
    const slug = host === "localhost"
      ? process.env.PUBLIC_TENANT_SLUG
      : host.replace(/\.localhost$/, "");

    if (!slug) return null;

    const [row] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, slug))
      .limit(1);

    tenant = row ?? undefined;
  } else {
    // En production : lookup par domain ; `www.<domaine>` sert le même tenant.
    // Le host brut reste candidat au cas où le domaine serait stocké avec `www.`.
    const [row] = await db
      .select()
      .from(tenants)
      .where(inArray(tenants.domain, [host, apexHost(host)]))
      .limit(1);

    tenant = row ?? undefined;
  }

  if (!tenant) {
    return null;
  }

  const cached2: CachedTenant = { ...tenant, expiresAt: now + CACHE_TTL_MS };
  tenantCache.set(host, cached2);
  return cached2;
}

// MARKETING_HOST : directloc.app en prod, directloc.localhost en dev.
function isMarketingHost(host: string): boolean {
  const marketing = process.env.MARKETING_HOST;
  return !!marketing && (host === marketing || host === `www.${marketing}`);
}

// Origine de l'hôtel démo vue depuis la vitrine : DEMO_TENANT_DOMAIN en prod,
// <slug>.localhost:<port> en dev/test (même logique de résolution que resolveTenant).
function demoOrigin(request: NextRequest, hostHeader: string): string | null {
  const slug = process.env.DEMO_TENANT_SLUG;
  if (!slug) return null;
  const [host, port] = hostHeader.split(":");
  if (host.endsWith(".localhost")) {
    return `${request.nextUrl.protocol}//${slug}.localhost${port ? `:${port}` : ""}`;
  }
  const domain = process.env.DEMO_TENANT_DOMAIN;
  return domain ? `https://${domain}` : null;
}

// Démos de prospects : un seul domaine pour toutes, le jeton du lien désigne la démo.
const PREVIEW_HEADERS = {
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "same-origin",
  "Cache-Control": "private, no-store",
};

function previewGone() {
  return new NextResponse(
    '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Démonstration indisponible</title>' +
      '<body style="font:18px/1.6 Georgia,serif;max-width:34em;margin:15vh auto;padding:0 24px;color:#1c3a2c"><h1>Cette démonstration n’est pas disponible</h1>' +
      "<p>Elle a expiré ou a été supprimée. Si vous avez reçu un lien par email, ouvrez-le à nouveau depuis le message.</p>" +
      '<p><a style="color:inherit" href="https://directloc.app">Découvrir DirectLoc</a></p></body></html>',
    { status: 404, headers: { ...PREVIEW_HEADERS, "Content-Type": "text/html; charset=utf-8" } },
  );
}

/** Pas de cache : une démo supprimée disparaît tout de suite. */
async function resolvePreview(token: string | undefined) {
  if (!token || !PREVIEW_TOKEN.test(token)) return null;
  const [row] = await db
    .select()
    .from(tenants)
    .where(and(eq(tenants.slug, PREVIEW_SLUG_PREFIX + token), gt(tenants.demoExpiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ── Rate limiting ───────────────────────────────────────────────────────
  const ip = clientRateKey(request.headers);

  // Pas de limite sur les webhooks : la signature Stripe rejette déjà les faux appels,
  // et un 429 retarderait les confirmations (Stripe réessaie avec backoff).
  let rateRule: RateLimitRule | null = null;
  if (
    pathname.startsWith("/api/") &&
    !pathname.startsWith("/api/admin/") &&
    !pathname.startsWith("/api/cron/") &&
    !pathname.startsWith("/api/webhooks/")
  ) {
    rateRule = RATE_RULES.api;
  } else if (pathname === "/essayer") {
    rateRule = RATE_RULES.essayer;
  } else if (pathname.startsWith("/p/")) {
    rateRule = RATE_RULES.apercu;
  } else if (pathname.startsWith("/voisin/")) {
    rateRule = RATE_RULES.voisin;
  } else if (pathname === "/reserver/chambres") {
    rateRule = RATE_RULES.search;
  } else if (pathname.startsWith("/payer/")) {
    rateRule = RATE_RULES.payer;
  }

  if (rateRule) {
    const result = checkRateLimit(rateRule, ip);
    if (result.limited) {
      return new NextResponse("Too Many Requests", {
        status: 429,
        headers: { "Retry-After": String(result.retryAfter) },
      });
    }
  }

  // ── Routes auth et API sans tenant d'hôte → passe-plat ─────────────────
  // Les autres API publiques (availability, pricing, rules, rooms/available)
  // passent par la résolution : x-tenant-id vient TOUJOURS de l'hôte, jamais du client.
  const isAuthPage = pathname.startsWith("/login") || pathname.startsWith("/forgot-password") || pathname.startsWith("/reset-password");
  const isHostlessApi = ["/api/webhooks/", "/api/cron/", "/api/health", "/api/ical/", "/api/uploads/"]
    .some((p) => pathname.startsWith(p));
  if (isAuthPage || isHostlessApi) {
    return NextResponse.next();
  }

  // ── Résolution tenant (nécessaire pour toutes les routes) ────────────────
  // x-forwarded-host d'abord : le rendu d'un redirect() de server action est un
  // fetch interne vers __NEXT_PRIVATE_ORIGIN (Host = localhost), qui ne garde le
  // domaine du tenant que dans x-forwarded-host (même ordre que Next lui-même).
  const hostHeader =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    request.headers.get("host") ??
    "";
  const host = hostHeader.split(":")[0];

  // ── Site vitrine (directloc.app) : servi par réécriture vers app/vitrine ──
  // Les chemins /vitrine ne sont jamais accessibles directement depuis un domaine client.
  if (isMarketingHost(host)) {
    // Le webhook Stripe et le health check sont enregistrés sur le domaine plateforme.
    // robots.txt / sitemap.xml / indexnow.txt : routes de app/, pas de réécriture vers /vitrine.
    if (pathname.startsWith("/api/webhooks/") || pathname === "/api/health" || pathname === "/robots.txt" || pathname === "/sitemap.xml" || pathname === "/indexnow.txt") {
      return NextResponse.next();
    }
    // Erreurs navigateur de la vitrine : sans tenant, et un x-tenant-id envoyé par le client est retiré.
    if (pathname === "/api/client-error") {
      const stripped = new Headers(request.headers);
      stripped.delete("x-tenant-id");
      return NextResponse.next({ request: { headers: stripped } });
    }
    if (pathname.startsWith("/admin") || pathname.startsWith("/api/")) {
      return new NextResponse("Not Found", { status: 404 });
    }
    // /essayer → admin démo connecté ; /site-demo → site de réservation de l'hôtel démo.
    if (pathname === "/essayer" || pathname === "/site-demo") {
      const demo = demoOrigin(request, hostHeader);
      // Les liens de la vitrine sont nus : le ?ref= partenaire est repris de la page d'origine.
      let ref: string | null = null;
      try { ref = new URL(request.headers.get("referer") ?? "").searchParams.get("ref"); } catch {}
      const query = pathname === "/essayer" && ref ? `?ref=${encodeURIComponent(ref)}` : "";
      return demo
        ? NextResponse.redirect(`${demo}${pathname === "/essayer" ? `/essayer${query}` : "/"}`, 302)
        : new NextResponse("Not Found", { status: 404 });
    }
    return NextResponse.rewrite(new URL(`/vitrine${pathname === "/" ? "" : pathname}`, request.url));
  }
  if (pathname === "/vitrine" || pathname.startsWith("/vitrine/")) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const isPreview = !!process.env.PREVIEW_HOST && host === process.env.PREVIEW_HOST;
  // Derrière Traefik, la requête interne est en http : le protocole public vient de l'en-tête.
  const previewOrigin = `${request.headers.get("x-forwarded-proto")?.split(",")[0] ?? request.nextUrl.protocol.replace(":", "")}://${hostHeader}`;
  if (isPreview && pathname.startsWith("/p/")) {
    const token = pathname.slice(3);
    if (!(await resolvePreview(token))) return previewGone();
    const res = new NextResponse(null, { status: 302, headers: { ...PREVIEW_HEADERS, Location: `${previewOrigin}/` } });
    res.cookies.set(PREVIEW_COOKIE, token, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 86400,
    });
    return res;
  }

  const tenant = isPreview
    ? await resolvePreview(request.cookies.get(PREVIEW_COOKIE)?.value)
    : await resolveTenant(host);

  if (!tenant) {
    if (isPreview) return previewGone();
    return new NextResponse("Not Found", { status: 404 });
  }

  // ── Protection des routes /admin et /api/admin ───────────────────────────
  const isAdminRoute = pathname.startsWith("/admin") || pathname.startsWith("/api/admin/");
  if (isAdminRoute) {
    const isApiRoute = pathname.startsWith("/api/");
    const session = await auth.api.getSession({ headers: request.headers });

    if (!session) {
      if (isApiRoute) return new NextResponse("Unauthorized", { status: 401 });
      if (isPreview) return NextResponse.redirect(`${previewOrigin}/essayer`);
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }

    // Vérifier que l'utilisateur a accès au tenant courant (many-to-many)
    const membership = await db.query.userTenants.findFirst({
      where: and(
        eq(userTenants.userId, session.user.id),
        eq(userTenants.tenantId, tenant.id),
      ),
    });
    if (!membership) {
      if (isApiRoute) return new NextResponse("Forbidden", { status: 403 });
      // Session restée sur une autre démo : on ouvre celle-ci.
      if (isPreview) return NextResponse.redirect(`${previewOrigin}/essayer`);
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  // ── Injecter x-tenant-id dans les headers de la requête ─────────────────
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-tenant-id", tenant.id);

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
    ...(isPreview ? { headers: PREVIEW_HEADERS } : {}),
  });
}

export const config = {
  matcher: [
    // Exclut les fichiers statiques et les routes auth. /demo/ (photos de l'hôtel démo dans public/) :
    // /_next/image les récupère par une requête interne sans Host, qui ne résoudrait aucun tenant.
    // /brand/ (logo et icônes DirectLoc dans public/) : sinon la vitrine les réécrit en /vitrine/brand → 404.
    "/((?!api/auth|_next/static|_next/image|favicon.ico|demo/|brand/).*)",
  ],
};
