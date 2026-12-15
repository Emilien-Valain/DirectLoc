import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookings, disputes, dossiers, invoices, refunds } from "@/db/schema";
import { activeInvoiceOf, invoiceAttachment, nextInvoiceSeq, type InvoiceRow } from "@/lib/invoices";
import { creditableCents, creditGroups, creditNoteSnapshot } from "@/lib/credit-note";
import { formatInvoiceNumber } from "@/lib/invoice-snapshot";
import { sendCreditNoteEmail } from "@/lib/email";
import { loadDossierEmailContext } from "@/lib/queries/bookings";
import { isUuid } from "@/lib/validation";
import { reportError } from "@/lib/error-reporting";

/**
 * Avoirs (issue Facturation 05, ADR-0014). Un avoir corrige tout ou partie de la facture en vigueur
 * d'un Dossier, numéroté dans sa propre séquence (`A-AAAA-NNNN`), sous le même verrou du Dossier que
 * l'émission. Automatique quand un remboursement devient « effectué » ou qu'un litige est perdu après
 * l'émission (un seul avoir par mouvement : index uniques `refund_id` / `dispute_id`), manuel sinon.
 * L'avoir qui solde la facture la marque annulée (`cancelled_at`) : le Dossier peut être refacturé.
 */

export const CREDIT_REASON_MAX = 300;

export type CreditRefusal =
  | "not_found" // Dossier inconnu / autre tenant / id invalide
  | "no_invoice" // pas de facture en vigueur (jamais émise, déjà annulée, ou émise après le mouvement)
  | "invalid_amount" // ≤ 0 ou pas un nombre entier de centimes
  | "over_remaining" // au-delà de facturé − déjà crédité
  | "nothing_left"; // facture déjà entièrement créditée (mouvement automatique : rien à faire)

export type CreditResult =
  | { ok: true; creditNote: InvoiceRow; created: boolean }
  | { ok: false; reason: CreditRefusal; remainingCents?: number };

type CreditInput = {
  /** Centimes, ou « tout le restant » (annulation de la facture). */
  amount: number | "rest";
  reason: string;
  /** Mouvement automatique : un remboursement ou un litige perdu, et sa date. */
  refundId?: string;
  disputeId?: string;
  /** Le mouvement n'est crédité que si la facture lui est antérieure (sinon elle en tient déjà compte). */
  occurredAt?: Date;
  /** Automatique : plafonné au reste (un remboursement de trop-perçu ne crédite que ce qui reste). */
  clamp?: boolean;
};

const isUniqueViolation = (e: unknown) =>
  (e as { code?: string }).code === "23505" || (e as { cause?: { code?: string } }).cause?.code === "23505";

async function createCreditNote(tenantId: string, dossierId: string, input: CreditInput, now: Date): Promise<CreditResult> {
  if (!isUuid(tenantId) || !isUuid(dossierId)) return { ok: false, reason: "not_found" };
  const run = () =>
    db.transaction(async (tx): Promise<CreditResult> => {
      // Même verrou que `issueInvoice` : émission, avoirs et annulation d'un Dossier passent un par un.
      const [dossier] = await tx
        .select({ id: dossiers.id })
        .from(dossiers)
        .where(and(eq(dossiers.id, dossierId), eq(dossiers.tenantId, tenantId)))
        .for("update");
      if (!dossier) return { ok: false, reason: "not_found" };

      const link = input.refundId ? eq(invoices.refundId, input.refundId) : input.disputeId ? eq(invoices.disputeId, input.disputeId) : null;
      if (link) {
        const [already] = await tx.select().from(invoices).where(and(link, eq(invoices.tenantId, tenantId)));
        if (already) return { ok: true, creditNote: already, created: false };
      }

      const [invoice] = await tx.select().from(invoices).where(activeInvoiceOf(tenantId, dossierId));
      if (!invoice) return { ok: false, reason: "no_invoice" };
      if (input.occurredAt && new Date(input.occurredAt).getTime() <= new Date(invoice.issuedAt).getTime()) {
        return { ok: false, reason: "no_invoice" };
      }

      const previous = await tx
        .select({ snapshot: invoices.snapshot })
        .from(invoices)
        .where(and(eq(invoices.creditsInvoiceId, invoice.id), eq(invoices.tenantId, tenantId)))
        .orderBy(asc(invoices.seq));
      const credits = previous.map((p) => p.snapshot);
      const remaining = creditableCents(creditGroups(invoice.snapshot, credits));

      let amount = input.amount === "rest" ? remaining : input.amount;
      if (!Number.isInteger(amount) || amount <= 0) {
        return remaining === 0 ? { ok: false, reason: "nothing_left", remainingCents: 0 } : { ok: false, reason: "invalid_amount", remainingCents: remaining };
      }
      if (remaining === 0) return { ok: false, reason: "nothing_left", remainingCents: 0 };
      if (amount > remaining) {
        if (!input.clamp) return { ok: false, reason: "over_remaining", remainingCents: remaining };
        amount = remaining;
      }

      const snapshot = creditNoteSnapshot(invoice, credits, amount, input.reason);
      const seq = await nextInvoiceSeq(tx, tenantId, "credit_note", invoice.demo);
      const [creditNote] = await tx
        .insert(invoices)
        .values({
          tenantId,
          dossierId,
          kind: "credit_note",
          number: formatInvoiceNumber("credit_note", now, seq),
          seq,
          creditsInvoiceId: invoice.id,
          refundId: input.refundId ?? null,
          disputeId: input.disputeId ?? null,
          issuedAt: now,
          snapshot,
          demo: invoice.demo,
        })
        .returning();
      // Soldée : la facture n'est plus « en vigueur », le Dossier peut en recevoir une nouvelle.
      if (amount === remaining) await tx.update(invoices).set({ cancelledAt: now }).where(eq(invoices.id, invoice.id));
      return { ok: true, creditNote, created: true };
    });

  try {
    return await run();
  } catch (e) {
    // Filet : le verrou suffit, mais deux livraisons d'un même mouvement ne doivent jamais remonter en erreur.
    if (isUniqueViolation(e) && (input.refundId || input.disputeId)) {
      const [again] = await db
        .select()
        .from(invoices)
        .where(input.refundId ? eq(invoices.refundId, input.refundId) : eq(invoices.disputeId, input.disputeId!));
      if (again) return { ok: true, creditNote: again, created: false };
    }
    throw e;
  }
}

/** Avoir envoyé au voyageur (PDF joint) s'il a une adresse ; démo : jamais (`sendEmail`). Best-effort. */
export async function emailCreditNote(tenantId: string, creditNote: InvoiceRow): Promise<boolean> {
  const to = creditNote.snapshot.buyer.email?.trim();
  if (!to) return false;
  try {
    const ids = (
      await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.dossierId, creditNote.dossierId), eq(bookings.tenantId, tenantId)))
        .orderBy(asc(bookings.createdAt), asc(bookings.id))
    ).map((r) => r.id);
    const ctx = await loadDossierEmailContext(ids, tenantId);
    if (!ctx) return false;
    await sendCreditNoteEmail(
      {
        guestName: creditNote.snapshot.buyer.guestName,
        guestEmail: to,
        hotelName: ctx.emailData.hotelName,
        config: ctx.emailData.config,
        tenantId,
        invoiceNumber: creditNote.snapshot.creditsNumber ?? "",
      },
      await invoiceAttachment(creditNote),
    );
    return true;
  } catch (e) {
    console.error("[invoice] envoi de l'avoir échoué:", e);
    reportError(e, "facture.avoir_envoi");
    return false;
  }
}

async function created(tenantId: string, res: CreditResult): Promise<CreditResult> {
  if (res.ok && res.created) await emailCreditNote(tenantId, res.creditNote);
  return res;
}

const dayFr = (d: Date) =>
  new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });

/**
 * Remboursement « effectué » (app ou tableau de bord Stripe) sur un Dossier facturé avant lui →
 * avoir du montant remboursé, plafonné au reste. Idempotent : rejoué, il renvoie l'avoir existant.
 * Remboursement en cours, échoué, ou antérieur à la facture → rien (`no_invoice` / `not_found`).
 */
export async function creditRefund(tenantId: string, refundId: string, now: Date = new Date()): Promise<CreditResult> {
  if (!isUuid(tenantId) || !isUuid(refundId)) return { ok: false, reason: "not_found" };
  const [refund] = await db.select().from(refunds).where(and(eq(refunds.id, refundId), eq(refunds.tenantId, tenantId)));
  if (!refund || refund.status !== "succeeded") return { ok: false, reason: "not_found" };
  const reason = `Remboursement du ${dayFr(refund.createdAt)}${refund.reason ? ` : ${refund.reason}` : ""}`.slice(0, CREDIT_REASON_MAX);
  return created(
    tenantId,
    await createCreditNote(
      tenantId,
      refund.dossierId,
      { amount: Math.round(parseFloat(refund.amount) * 100), reason, refundId, occurredAt: refund.createdAt, clamp: true },
      now,
    ),
  );
}

/** Litige perdu après l'émission : la banque a repris l'argent, compté comme un remboursement → avoir. */
export async function creditLostDispute(tenantId: string, disputeId: string, now: Date = new Date()): Promise<CreditResult> {
  if (!isUuid(tenantId) || !isUuid(disputeId)) return { ok: false, reason: "not_found" };
  const [dispute] = await db.select().from(disputes).where(and(eq(disputes.id, disputeId), eq(disputes.tenantId, tenantId)));
  if (!dispute || dispute.status !== "lost") return { ok: false, reason: "not_found" };
  return created(
    tenantId,
    await createCreditNote(
      tenantId,
      dispute.dossierId,
      {
        amount: Math.round(parseFloat(dispute.amount) * 100),
        reason: "Litige perdu : paiement repris par la banque du client",
        disputeId,
        occurredAt: dispute.closedAt ?? dispute.updatedAt,
        clamp: true,
      },
      now,
    ),
  );
}

/** Mouvement automatique, sans jamais faire échouer l'appelant (le webhook suivant rattrapera). */
export async function creditRefundSafe(tenantId: string, refundId: string) {
  try {
    await creditRefund(tenantId, refundId);
  } catch (e) {
    console.error(`[invoice] avoir du remboursement ${refundId} en erreur:`, e);
    reportError(e, "facture.avoir_remboursement");
  }
}

/** Fiche Dossier : « Émettre un avoir » d'un montant libre (≤ facturé − déjà crédité), motif obligatoire. */
export async function issueManualCreditNote(
  tenantId: string,
  dossierId: string,
  amountCents: number,
  reason: string,
  now: Date = new Date(),
): Promise<CreditResult> {
  return created(tenantId, await createCreditNote(tenantId, dossierId, { amount: amountCents, reason: reason.trim().slice(0, CREDIT_REASON_MAX) }, now));
}

/** Fiche Dossier : « Annuler la facture » = avoir de tout le restant ; une nouvelle facture peut ensuite être émise. */
export async function cancelDossierInvoice(tenantId: string, dossierId: string, reason: string, now: Date = new Date()): Promise<CreditResult> {
  const why = reason.trim() ? `Annulation de la facture : ${reason.trim()}` : "Annulation de la facture";
  return created(tenantId, await createCreditNote(tenantId, dossierId, { amount: "rest", reason: why.slice(0, CREDIT_REASON_MAX) }, now));
}
