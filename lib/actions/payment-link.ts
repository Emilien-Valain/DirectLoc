"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { requireSession } from "@/lib/session";
import { db } from "@/lib/db";
import { bookings } from "@/db/schema";
import { isUuid } from "@/lib/validation";
import { sharePaymentLink, type PaymentLinkResult } from "@/lib/payment-link";

/** Fiche Dossier et fiche réservation : l'état du lien a changé (badge, date d'envoi). */
async function revalidateDossier(tenantId: string, dossierId: string) {
  revalidatePath("/admin/reservations");
  revalidatePath(`/admin/dossiers/${dossierId}`);
  const rows = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId)));
  for (const r of rows) revalidatePath(`/admin/reservations/${r.id}`);
}

/**
 * « Envoyer / Renvoyer le lien » (`email`) ou « Copier le lien » : le Dossier doit être à ce tenant
 * (sinon « introuvable », jamais les données d'un autre).
 */
export async function sharePaymentLinkAction(
  dossierId: string,
  opts: { email: boolean; surface: "dossier" | "booking" },
): Promise<PaymentLinkResult> {
  const { tenantId } = await requireSession();
  if (!isUuid(dossierId)) return { error: "Dossier introuvable." };
  const result = await sharePaymentLink(tenantId, dossierId, { email: opts.email, surface: opts.surface });
  if ("ok" in result) await revalidateDossier(tenantId, dossierId);
  return result;
}
