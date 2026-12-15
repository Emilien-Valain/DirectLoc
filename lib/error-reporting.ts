import { PostHog } from "posthog-node";
import { scrubError, scrubPath, type ErrorSurface } from "@/lib/error-scrub";

/**
 * Error tracking PostHog côté serveur : chaque erreur devient une « issue » (regroupée, alertée sur Discord).
 * Production seulement (`.env.local` porte la vraie clé) ; ERROR_TRACKING=1 force l'envoi (tests, vers le
 * faux PostHog de POSTHOG_HOST). Sans distinct_id (le SDK envoie alors sans profil), sans géolocalisation,
 * message et stack nettoyés.
 * Les pannes attendues (plateforme iCal indisponible, lien cassé) n'y vont pas : `ical_sync_failed` les compte.
 */

let client: PostHog | null | undefined;

function getClient(): PostHog | null {
  if (client !== undefined) return client;
  const key = process.env.POSTHOG_KEY;
  const on = !!key && (process.env.NODE_ENV === "production" || process.env.ERROR_TRACKING === "1");
  client = on
    ? new PostHog(key, {
        host: process.env.POSTHOG_HOST ?? "https://eu.i.posthog.com",
        flushAt: 1,
        flushInterval: 0,
        disableGeoip: true,
        disableCompression: true,
      })
    : null;
  return client;
}

type Context = { tenantId?: string | null; path?: string; [key: string]: unknown };

function properties(where: string, ctx: Context, surface: ErrorSurface | "server") {
  const { tenantId, path, ...rest } = ctx;
  return {
    where,
    surface,
    tenant_id: tenantId ?? null,
    ...(path ? { path: scrubPath(path) } : {}),
    ...rest,
    environment: process.env.NODE_ENV,
  };
}

/**
 * Erreur serveur attrapée (et déjà journalisée) : envoyée sans attendre, ne lève jamais.
 * `where` : origine stable, ex. `stripe.webhook` (sert à filtrer les issues).
 */
export function reportError(err: unknown, where: string, ctx: Context = {}): void {
  try {
    getClient()?.captureException(scrubError(err), { properties: properties(where, ctx, "server") });
  } catch (e) {
    console.error("[error-tracking] envoi impossible", e);
  }
}

/** Même chose, en attendant l'envoi (onRequestError : la requête peut finir juste après). */
export async function reportErrorNow(err: unknown, where: string, ctx: Context = {}): Promise<void> {
  try {
    await getClient()?.captureExceptionImmediate(scrubError(err), { properties: properties(where, ctx, "server") });
  } catch (e) {
    console.error("[error-tracking] envoi impossible", e);
  }
}

/** Erreur remontée par un navigateur via /api/client-error (déjà validée et tronquée par la route). */
export function reportBrowserError(
  e: { name: string; message: string; stack?: string; kind: string; userAgent?: string },
  surface: ErrorSurface,
  ctx: Context,
): void {
  const err = new Error(e.message);
  err.name = e.name;
  err.stack = e.stack ?? `${e.name}: ${e.message}`;
  try {
    getClient()?.captureException(scrubError(err), {
      properties: { ...properties(`browser.${e.kind}`, ctx, surface), $raw_user_agent: e.userAgent },
    });
  } catch (x) {
    console.error("[error-tracking] envoi impossible", x);
  }
}
