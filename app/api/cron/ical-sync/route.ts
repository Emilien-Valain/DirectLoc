import { NextRequest, NextResponse } from "next/server";
import { syncIcalSources } from "@/lib/ical-sync";
import { reportError } from "@/lib/error-reporting";

/**
 * GET /api/cron/ical-sync
 *
 * Déclenche la synchronisation de toutes les sources iCal actives.
 * Protégé par un secret partagé (CRON_SECRET) pour éviter les appels non autorisés.
 *
 * Usage Coolify : ajouter un cron job qui appelle cette URL toutes les 15 min :
 *   curl -s -H "Authorization: Bearer $CRON_SECRET" https://domaine/api/cron/ical-sync
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;

  if (!secret) {
    console.error("[iCal cron] CRON_SECRET non configuré — endpoint désactivé");
    return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 500 });
  }

  const auth = request.headers.get("authorization");
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const results = await syncIcalSources();
    return NextResponse.json(results);
  } catch (err) {
    console.error("[iCal cron] Erreur:", err);
    reportError(err, "cron.ical_sync");
    return NextResponse.json(
      { error: "Sync failed" },
      { status: 500 },
    );
  }
}
