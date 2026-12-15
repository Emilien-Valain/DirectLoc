"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { requireSession } from "@/lib/session";
import { db } from "@/lib/db";
import { icalBlocks, icalSources, rooms } from "@/db/schema";
import { icalSourceSchema, isUuid, safeParseFormData, type FormResult } from "@/lib/validation";
import { isDemoTenant } from "@/lib/demo";

export async function addIcalSource(formData: FormData): Promise<FormResult> {
  const { tenantId } = await requireSession();
  if (await isDemoTenant(tenantId)) return { error: "Désactivé en démo", fieldErrors: {} };

  const parsed = safeParseFormData(icalSourceSchema, formData);
  if ("error" in parsed) return parsed;
  const { roomId, name, url } = parsed.data;

  // Vérifier que la chambre appartient au tenant
  const [room] = await db
    .select({ id: rooms.id })
    .from(rooms)
    .where(and(eq(rooms.id, roomId), eq(rooms.tenantId, tenantId)))
    .limit(1);

  if (!room) {
    throw new Error("Chambre introuvable");
  }

  await db.insert(icalSources).values({
    tenantId,
    roomId,
    name,
    url,
  });

  revalidatePath("/admin/parametres");
}

export async function deleteIcalSource(formData: FormData) {
  const { tenantId } = await requireSession();

  const sourceId = formData.get("sourceId");
  if (typeof sourceId !== "string" || !isUuid(sourceId)) return;

  // Les blocs importés référencent la source (FK sans cascade) : on les retire avec elle.
  await db.transaction(async (tx) => {
    await tx
      .delete(icalBlocks)
      .where(and(eq(icalBlocks.sourceId, sourceId), eq(icalBlocks.tenantId, tenantId)));
    await tx
      .delete(icalSources)
      .where(and(eq(icalSources.id, sourceId), eq(icalSources.tenantId, tenantId)));
  });

  revalidatePath("/admin/parametres");
  revalidatePath("/admin/calendrier");
}

export async function toggleIcalSource(formData: FormData) {
  const { tenantId } = await requireSession();

  const sourceId = formData.get("sourceId");
  const active = formData.get("active") === "true";
  if (typeof sourceId !== "string" || !isUuid(sourceId)) return;

  await db
    .update(icalSources)
    // Réactivée : nouvelle vie, une panne qui dure encore sera signalée au prochain passage du cron.
    .set(active ? { active, alertedAt: null, failureCount: 0, lastError: null } : { active })
    .where(and(eq(icalSources.id, sourceId), eq(icalSources.tenantId, tenantId)));

  revalidatePath("/admin/parametres");
}


/** Masque le rappel « Synchronisez Airbnb/Booking » du dashboard sur cet appareil (même modèle que le repli du menu). */
export async function dismissIcalNudge() {
  await requireSession();
  (await cookies()).set("admin-ical-nudge", "dismissed", {
    path: "/admin",
    maxAge: 31536000,
    sameSite: "lax",
  });
  revalidatePath("/admin");
}
