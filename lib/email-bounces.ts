import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookings, dossiers, emailBounces, invoices, payments, refunds } from "@/db/schema";
import { isUuid } from "@/lib/validation";
import {
  sendBookingCancellation,
  sendBookingConfirmation,
  sendCheckInReminder,
  sendDossierModification,
  sendPartialCancellation,
  sendPostStayThankYou,
} from "@/lib/email";
import { loadDossierEmailContext } from "@/lib/queries/bookings";
import { getDossierInvoice, invoiceAttachment } from "@/lib/invoices";
import { emailInvoiceToGuest } from "@/lib/invoice-email";
import { emailCreditNote } from "@/lib/credit-notes";
import { notifyGuestRefund } from "@/lib/refunds";
import { sharePaymentLink } from "@/lib/payment-link";
import { bounceIsActionable, documentNumberOf, isBounceKind, type BounceKind } from "@/lib/email-kinds";
import { reportError } from "@/lib/error-reporting";

/**
 * Emails refusés par la messagerie du voyageur (table `email_bounces`) : enregistrement par le
 * webhook Resend, lecture pour la fiche Dossier et l'accueil, renvoi par type d'email, « traité ».
 * Toujours filtré par tenant : un id d'un autre hôtel = introuvable.
 */

export type ResendResult = { ok: true; email: string } | { error: string };

const SEND_FAILED = "L'email n'a pas pu partir. Réessayez dans un instant.";
const NOT_FOUND = "Email refusé introuvable.";

/** Refus d'un email : une ligne par (Dossier, type) ; un nouveau refus du même email la met à jour. */
export async function recordBounce(
  tenantId: string,
  dossierId: string,
  bounce: { kind: BounceKind; subject: string; reason: string; transient: boolean },
) {
  const values = {
    subject: bounce.subject,
    reason: bounce.reason || null,
    transient: bounce.transient,
    bouncedAt: new Date(),
  };
  await db
    .insert(emailBounces)
    .values({ tenantId, dossierId, kind: bounce.kind, ...values })
    .onConflictDoUpdate({ target: [emailBounces.dossierId, emailBounces.kind], set: values });
}

export type DossierBounce = {
  id: string;
  kind: BounceKind;
  subject: string;
  reason: string | null;
  transient: boolean;
  bouncedAt: Date;
};

const asBounce = (r: typeof emailBounces.$inferSelect): DossierBounce => ({
  id: r.id,
  kind: isBounceKind(r.kind) ? r.kind : "other",
  subject: r.subject,
  reason: r.reason,
  transient: r.transient,
  bouncedAt: r.bouncedAt,
});

/** Refus en cours d'un Dossier (fiche Dossier, fiche réservation), le plus récent d'abord. */
export async function getDossierBounces(tenantId: string, dossierId: string): Promise<DossierBounce[]> {
  if (!isUuid(dossierId)) return [];
  const rows = await db
    .select()
    .from(emailBounces)
    .where(and(eq(emailBounces.dossierId, dossierId), eq(emailBounces.tenantId, tenantId)))
    .orderBy(desc(emailBounces.bouncedAt));
  return rows.map(asBounce);
}

/** Le Dossier a-t-il encore une chambre active (en attente ou confirmée) ? */
async function hasActiveRoom(tenantId: string, dossierId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId), inArray(bookings.status, ["pending", "confirmed"])))
    .limit(1);
  return !!row;
}

/** Ce refus mérite-t-il l'alerte (email + accueil) ? Règles : `bounceIsActionable`. */
export async function isBounceActionable(tenantId: string, dossierId: string, kind: BounceKind, now = new Date()): Promise<boolean> {
  const [d] = await db
    .select({ checkOut: dossiers.checkOut })
    .from(dossiers)
    .where(and(eq(dossiers.id, dossierId), eq(dossiers.tenantId, tenantId)));
  if (!d) return false;
  return bounceIsActionable(kind, { checkOut: d.checkOut, hasActive: await hasActiveRoom(tenantId, dossierId) }, now);
}

export type DashboardBounce = DossierBounce & {
  dossierId: string;
  guestName: string;
  guestEmail: string;
  guestPhone: string | null;
  checkIn: Date;
  checkOut: Date;
};

/** Accueil : refus qui méritent l'attention, l'arrivée la plus proche d'abord. */
export async function getActionableBounces(tenantId: string, now = new Date()): Promise<DashboardBounce[]> {
  const rows = await db
    .select({
      bounce: emailBounces,
      guestName: dossiers.guestName,
      guestEmail: dossiers.guestEmail,
      guestPhone: dossiers.guestPhone,
      checkIn: dossiers.checkIn,
      checkOut: dossiers.checkOut,
    })
    .from(emailBounces)
    .innerJoin(dossiers, and(eq(dossiers.id, emailBounces.dossierId), eq(dossiers.tenantId, emailBounces.tenantId)))
    .where(eq(emailBounces.tenantId, tenantId));
  if (rows.length === 0) return [];
  const active = new Set(
    (
      await db
        .selectDistinct({ dossierId: bookings.dossierId })
        .from(bookings)
        .where(
          and(
            eq(bookings.tenantId, tenantId),
            inArray(
              bookings.dossierId,
              rows.map((r) => r.bounce.dossierId),
            ),
            inArray(bookings.status, ["pending", "confirmed"]),
          ),
        )
    ).map((r) => r.dossierId),
  );
  return rows
    .map((r) => ({
      ...asBounce(r.bounce),
      dossierId: r.bounce.dossierId,
      guestName: r.guestName,
      guestEmail: r.guestEmail,
      guestPhone: r.guestPhone,
      checkIn: r.checkIn,
      checkOut: r.checkOut,
    }))
    .filter((b) => bounceIsActionable(b.kind, { checkOut: b.checkOut, hasActive: active.has(b.dossierId) }, now))
    .sort((a, b) => a.checkIn.getTime() - b.checkIn.getTime() || b.bouncedAt.getTime() - a.bouncedAt.getTime());
}

async function deleteBounces(tenantId: string, dossierId: string, kinds: BounceKind[]) {
  await db
    .delete(emailBounces)
    .where(and(eq(emailBounces.tenantId, tenantId), eq(emailBounces.dossierId, dossierId), inArray(emailBounces.kind, kinds)));
}

/** « Marquer comme traité » : le refus disparaît (pas d'historique). */
export async function dismissBounce(tenantId: string, bounceId: string): Promise<{ ok: true; dossierId: string } | { error: string }> {
  if (!isUuid(bounceId)) return { error: NOT_FOUND };
  const [gone] = await db
    .delete(emailBounces)
    .where(and(eq(emailBounces.id, bounceId), eq(emailBounces.tenantId, tenantId)))
    .returning({ dossierId: emailBounces.dossierId });
  return gone ? { ok: true, dossierId: gone.dossierId } : { error: NOT_FOUND };
}

const idsWithStatus = async (tenantId: string, dossierId: string, statuses: ("pending" | "confirmed" | "completed" | "cancelled")[]) =>
  (
    await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId), inArray(bookings.status, statuses)))
      .orderBy(asc(bookings.createdAt), asc(bookings.id))
  ).map((b) => b.id);

/** Aujourd'hui à Paris, à minuit UTC (même convention que les dates de séjour, ADR-0005). */
function parisToday(now: Date): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(now);
  return new Date(`${day}T00:00:00Z`);
}

/**
 * Envoie à nouveau un email du type donné, refabriqué depuis l'état ACTUEL du Dossier.
 * Renvoie l'adresse du voyageur, ou un message d'erreur pour l'hôte. Ne touche pas aux refus.
 */
async function sendKind(tenantId: string, dossierId: string, kind: BounceKind, subject: string, now: Date): Promise<ResendResult> {
  switch (kind) {
    case "confirmation":
    case "other": {
      const ctx = await loadDossierEmailContext(await idsWithStatus(tenantId, dossierId, ["confirmed"]), tenantId);
      if (!ctx) return { error: "Aucune chambre confirmée dans ce Dossier : rien à confirmer." };
      await sendBookingConfirmation({ ...ctx.emailData, confirmationMessage: ctx.emailData.config.confirmationMessage });
      return { ok: true, email: ctx.emailData.guestEmail };
    }
    case "modification": {
      const ctx = await loadDossierEmailContext(await idsWithStatus(tenantId, dossierId, ["pending", "confirmed"]), tenantId);
      if (!ctx) return { error: "Plus aucune chambre réservée dans ce Dossier : rien à récapituler." };
      await sendDossierModification(ctx.emailData);
      return { ok: true, email: ctx.emailData.guestEmail };
    }
    case "cancellation":
    case "partial_cancellation": {
      const cancelled = await loadDossierEmailContext(await idsWithStatus(tenantId, dossierId, ["cancelled"]), tenantId);
      if (!cancelled) return { error: "Aucune chambre annulée dans ce Dossier." };
      const { rooms, ...stay } = cancelled.emailData;
      const kept = await loadDossierEmailContext(await idsWithStatus(tenantId, dossierId, ["pending", "confirmed"]), tenantId);
      if (kept) {
        await sendPartialCancellation({
          ...stay,
          cancelledRooms: rooms.map((r) => ({ name: r.roomName, total: r.totalPrice })),
          keptRooms: kept.emailData.rooms.map((r) => ({ name: r.roomName, total: r.totalPrice })),
          newTotal: kept.emailData.totalPrice,
        });
      } else {
        // Paiement en ligne jamais abouti = annulation automatique (« paiement non finalisé »).
        const [payment] = await db
          .select({ status: payments.status })
          .from(payments)
          .where(and(eq(payments.dossierId, dossierId), eq(payments.tenantId, tenantId)))
          .orderBy(desc(payments.createdAt))
          .limit(1);
        const reason = payment && payment.status !== "paid" ? "payment_expired" : "admin";
        await sendBookingCancellation({ ...stay, roomNames: rooms.map((r) => r.roomName), reason });
      }
      return { ok: true, email: stay.guestEmail };
    }
    case "refund": {
      const [last] = await db
        .select({ amount: refunds.amount, status: refunds.status })
        .from(refunds)
        .where(and(eq(refunds.dossierId, dossierId), eq(refunds.tenantId, tenantId)))
        .orderBy(desc(refunds.createdAt))
        .limit(1);
      if (!last || last.status === "failed") return { error: "Aucun remboursement effectué pour ce Dossier." };
      if (!(await notifyGuestRefund(tenantId, dossierId, Number(last.amount)))) return { error: SEND_FAILED };
      return { ok: true, email: await guestEmailOf(tenantId, dossierId) };
    }
    case "payment_link": {
      // Lien refabriqué depuis l'état actuel : refusé s'il n'y a plus rien à payer en ligne.
      const res = await sharePaymentLink(tenantId, dossierId, { email: true, surface: "dossier" });
      if ("error" in res) return { error: res.error };
      if (!res.emailed) return { error: SEND_FAILED };
      return { ok: true, email: await guestEmailOf(tenantId, dossierId) };
    }
    case "reminder": {
      const ctx = await loadDossierEmailContext(await idsWithStatus(tenantId, dossierId, ["confirmed"]), tenantId);
      if (!ctx) return { error: "Aucune chambre confirmée dans ce Dossier : pas de rappel à envoyer." };
      const daysUntil = Math.round((ctx.emailData.checkIn.getTime() - parisToday(now).getTime()) / 86_400_000);
      if (daysUntil < 1) return { error: "Le séjour a commencé : le rappel n'a plus de sens. Renvoyez plutôt la confirmation depuis la carte Voyageur." };
      await sendCheckInReminder({ ...ctx.emailData, daysUntil });
      return { ok: true, email: ctx.emailData.guestEmail };
    }
    case "thank_you": {
      const ctx = await loadDossierEmailContext(await idsWithStatus(tenantId, dossierId, ["confirmed", "completed"]), tenantId);
      if (!ctx) return { error: "Aucun séjour effectué dans ce Dossier." };
      const invoice = await getDossierInvoice(tenantId, dossierId);
      await sendPostStayThankYou(ctx.emailData, invoice ? await invoiceAttachment(invoice) : undefined);
      return { ok: true, email: ctx.emailData.guestEmail };
    }
    case "invoice": {
      const number = documentNumberOf(subject);
      const [byNumber] = number
        ? await db
            .select()
            .from(invoices)
            .where(and(eq(invoices.tenantId, tenantId), eq(invoices.dossierId, dossierId), eq(invoices.kind, "invoice"), eq(invoices.number, number)))
        : [];
      const invoice = byNumber ?? (await getDossierInvoice(tenantId, dossierId));
      if (!invoice) return { error: "Aucune facture émise pour ce Dossier." };
      if ((await emailInvoiceToGuest(tenantId, dossierId, invoice)) === "no-email")
        return { error: "Le voyageur n'a pas d'adresse email : téléchargez la facture pour la lui transmettre." };
      return { ok: true, email: invoice.snapshot.buyer.email ?? (await guestEmailOf(tenantId, dossierId)) };
    }
    case "credit_note": {
      const number = documentNumberOf(subject);
      const where = [eq(invoices.tenantId, tenantId), eq(invoices.dossierId, dossierId), eq(invoices.kind, "credit_note")];
      const [creditNote] = await db
        .select()
        .from(invoices)
        .where(and(...where, ...(number ? [eq(invoices.number, number)] : [])))
        .orderBy(desc(invoices.issuedAt))
        .limit(1);
      if (!creditNote) return { error: "Aucun avoir émis pour ce Dossier." };
      if (!creditNote.snapshot.buyer.email?.trim()) return { error: "L'avoir n'a pas d'adresse email : téléchargez-le pour le transmettre." };
      if (!(await emailCreditNote(tenantId, creditNote))) return { error: SEND_FAILED };
      return { ok: true, email: creditNote.snapshot.buyer.email };
    }
  }
}

async function guestEmailOf(tenantId: string, dossierId: string): Promise<string> {
  const [d] = await db
    .select({ email: dossiers.guestEmail })
    .from(dossiers)
    .where(and(eq(dossiers.id, dossierId), eq(dossiers.tenantId, tenantId)));
  return d?.email ?? "";
}

async function sendSafely(tenantId: string, dossierId: string, kind: BounceKind, subject: string, now: Date): Promise<ResendResult> {
  try {
    return await sendKind(tenantId, dossierId, kind, subject, now);
  } catch (e) {
    console.error(`[email-bounces] renvoi ${kind} échoué:`, e);
    reportError(e, "email.renvoi");
    return { error: SEND_FAILED };
  }
}

/**
 * « Renvoyer {cet email} » depuis un refus : même type d'email, état actuel du Dossier. Réussi →
 * le refus disparaît (un nouveau refus le recréera). Échec → il reste, avec le message d'erreur.
 */
export async function resendBounce(tenantId: string, bounceId: string, now = new Date()): Promise<ResendResult & { dossierId?: string }> {
  if (!isUuid(bounceId)) return { error: NOT_FOUND };
  const [bounce] = await db
    .select()
    .from(emailBounces)
    .where(and(eq(emailBounces.id, bounceId), eq(emailBounces.tenantId, tenantId)));
  if (!bounce) return { error: NOT_FOUND };
  const kind = isBounceKind(bounce.kind) ? bounce.kind : "other";
  const result = await sendSafely(tenantId, bounce.dossierId, kind, bounce.subject, now);
  if ("ok" in result) await db.delete(emailBounces).where(eq(emailBounces.id, bounce.id));
  return { ...result, dossierId: bounce.dossierId };
}

/**
 * « Renvoyer la confirmation » (carte Voyageur) : réussi → les refus de la confirmation (et des
 * emails non reconnus, pour lesquels on propose la confirmation) disparaissent.
 */
export async function resendConfirmation(tenantId: string, dossierId: string, now = new Date()): Promise<ResendResult> {
  if (!isUuid(dossierId)) return { error: "Dossier introuvable." };
  const result = await sendSafely(tenantId, dossierId, "confirmation", "", now);
  if ("ok" in result) await deleteBounces(tenantId, dossierId, ["confirmation", "other"]);
  return result;
}
