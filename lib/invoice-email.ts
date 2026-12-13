import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookings } from "@/db/schema";
import { sendInvoiceEmail } from "@/lib/email";
import { loadDossierEmailContext } from "@/lib/queries/bookings";
import { invoiceAttachment, type InvoiceRow } from "@/lib/invoices";

/**
 * Envoie le PDF d'une facture au voyageur (adresse du snapshot, sinon celle du Dossier).
 * `"no-email"` : aucune adresse ; lève si l'envoi échoue (la facture reste émise).
 */
export async function emailInvoiceToGuest(tenantId: string, dossierId: string, invoice: InvoiceRow): Promise<"sent" | "no-email"> {
  const ids = (
    await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId), inArray(bookings.status, ["confirmed", "completed"])))
  ).map((r) => r.id);
  const ctx = await loadDossierEmailContext(ids.length ? ids : (await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.dossierId, dossierId))).map((r) => r.id), tenantId);
  const to = invoice.snapshot.buyer.email ?? ctx?.emailData.guestEmail;
  if (!ctx || !to?.trim()) return "no-email";
  await sendInvoiceEmail(
    { guestName: invoice.snapshot.buyer.guestName, guestEmail: to, hotelName: ctx.emailData.hotelName, config: ctx.emailData.config, tenantId },
    await invoiceAttachment(invoice),
  );
  return "sent";
}
