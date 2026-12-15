import { NextRequest, NextResponse } from "next/server";
import { registerSearchConsoleSites } from "@/lib/google-search-console";
import { reportError } from "@/lib/error-reporting";

/**
 * GET /api/cron/search-console
 *
 * Inscrit dans Google Search Console chaque hôtel avec domaine pas encore inscrit,
 * et ajoute aux sites déjà inscrits les nouveaux GOOGLE_SEARCH_CONSOLE_OWNERS
 * (vérification META, ajout du site, envoi du sitemap). Idempotent. Usage Coolify : chaque jour.
 *   curl -s -H "Authorization: Bearer $CRON_SECRET" https://directloc.app/api/cron/search-console
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json({ sites: await registerSearchConsoleSites() });
  } catch (err) {
    console.error("[search-console cron]", err);
    reportError(err, "cron.search_console");
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
