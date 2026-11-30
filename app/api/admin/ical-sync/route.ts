import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { syncIcalSources } from "@/lib/ical-sync";
import { isDemoTenant } from "@/lib/demo";

/**
 * POST /api/admin/ical-sync
 *
 * Déclenche la sync iCal pour le tenant courant (authentifié).
 */
export async function POST() {
  const { tenantId } = await requireSession();
  if (await isDemoTenant(tenantId)) {
    return NextResponse.json({ error: "Désactivé en démo" }, { status: 403 });
  }

  try {
    const results = await syncIcalSources(tenantId);
    return NextResponse.json(results);
  } catch (err) {
    console.error("[iCal manual sync] Erreur:", err);
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
