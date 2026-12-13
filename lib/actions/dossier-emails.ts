"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { requireSession } from "@/lib/session";
import { db } from "@/lib/db";
import { bookings } from "@/db/schema";
import { dismissBounce, resendBounce, resendConfirmation, type ResendResult } from "@/lib/email-bounces";

/** Fiche Dossier, accueil, fiches réservation : le refus a changé, tout ce qui l'affiche est revalidé. */
async function revalidateBounce(tenantId: string, dossierId: string) {
  revalidatePath("/admin");
  revalidatePath(`/admin/dossiers/${dossierId}`);
  const rows = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId)));
  for (const r of rows) revalidatePath(`/admin/reservations/${r.id}`);
}

/** Carte Voyageur : « Renvoyer la confirmation » au voyageur. */
export async function resendBookingConfirmation(dossierId: string): Promise<ResendResult> {
  const { tenantId } = await requireSession();
  const result = await resendConfirmation(tenantId, dossierId);
  if ("ok" in result) await revalidateBounce(tenantId, dossierId);
  return result;
}

/** Bandeau d'un email refusé : « Renvoyer {cet email} ». */
export async function resendBouncedEmail(bounceId: string): Promise<ResendResult> {
  const { tenantId } = await requireSession();
  const { dossierId, ...result } = await resendBounce(tenantId, bounceId);
  if ("ok" in result && dossierId) await revalidateBounce(tenantId, dossierId);
  return result;
}

/** Bandeau d'un email refusé : « Marquer comme traité ». */
export async function dismissBouncedEmail(bounceId: string): Promise<{ ok: true } | { error: string }> {
  const { tenantId } = await requireSession();
  const result = await dismissBounce(tenantId, bounceId);
  if ("error" in result) return result;
  await revalidateBounce(tenantId, result.dossierId);
  return { ok: true };
}
