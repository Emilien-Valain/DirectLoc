import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  bookingLines,
  bookings,
  disputes,
  dossiers,
  invoiceCounters,
  invoices,
  payments,
  refunds,
  rooms,
  tenants,
} from "@/db/schema";
import { isDemoTenant } from "@/lib/demo";
import { lostDisputeTotal } from "@/lib/disputes";
import { DEFAULT_VAT_RATE, missingInvoicingFields } from "@/lib/invoicing";
import {
  formatInvoiceNumber,
  invoiceTotals,
  type InvoiceKind,
  type InvoiceSnapshot,
  type SnapshotLine,
} from "@/lib/invoice-snapshot";
import { dossierMoney } from "@/lib/queries/dossiers";
import { refundedTotal } from "@/lib/refunds";
import { isUuid } from "@/lib/validation";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { discountLines, preIssueDiscountCents } from "@/lib/credit-note";

/**
 * Factures (ADR-0014) : émission d'une facture par Dossier, instantané figé, numérotation
 * sans trou par (tenant, kind, demo). Le PDF se rend depuis l'instantané seul (lib/invoice-pdf.ts).
 */

export type InvoiceRow = typeof invoices.$inferSelect;

/** Sources de réservations directes ; toute autre (OTA) ne se facture pas ici. */
const DIRECT_SOURCES = new Set(["direct", "manual"]);

export type IssueRefusal =
  | "not_found" // Dossier inconnu, d'un autre tenant, ou id invalide
  | "disabled" // l'hôte facture avec son propre logiciel
  | "incomplete" // infos vendeur manquantes (`missing`)
  | "ota" // réservation Airbnb / Booking : elles facturent elles-mêmes
  | "no_room" // aucune chambre confirmée ou terminée
  | "refunded"; // tout a été remboursé avant l'émission : montant net 0 €, rien à facturer

export type IssueResult =
  | { ok: true; invoice: InvoiceRow; created: boolean }
  | { ok: false; reason: IssueRefusal; missing?: string[] };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Rang suivant de la séquence (tenant, kind, demo), dans la transaction de l'appelant : l'UPSERT
 * verrouille la ligne compteur jusqu'au commit (un émetteur concurrent attend), et un rollback
 * rend le rang. Jamais de `max()+1`. Sert aussi aux avoirs (issue 05).
 */
export async function nextInvoiceSeq(tx: Tx, tenantId: string, kind: InvoiceKind, demo: boolean): Promise<number> {
  const [row] = await tx
    .insert(invoiceCounters)
    .values({ tenantId, kind, demo, last: 1 })
    .onConflictDoUpdate({
      target: [invoiceCounters.tenantId, invoiceCounters.kind, invoiceCounters.demo],
      set: { last: sql`${invoiceCounters.last} + 1` },
    })
    .returning({ last: invoiceCounters.last });
  return row.last;
}

const iso = (d: Date) => new Date(d).toISOString().slice(0, 10);
const toCents = (v: string | number) => Math.round(Number(v) * 100);

type Conn = Tx | typeof db;
type DossierBooking = typeof bookings.$inferSelect;

/**
 * L'argent du Dossier à l'instant de l'émission : `dossierMoney` (même lecture que la fiche :
 * remboursements non échoués + litiges perdus) et la remise à porter sur la facture, c.-à-d. la part
 * des mouvements antérieurs à `now` qui n'est pas le retour d'une chambre annulée ou d'un
 * trop-perçu (`preIssueDiscountCents`). Les mouvements postérieurs donnent des avoirs (même borne
 * que `lib/credit-notes.ts` : remboursement `created_at`, litige `closed_at`).
 */
async function dossierBillingMoney(conn: Conn, tenantId: string, dossierId: string, all: DossierBooking[], now: Date) {
  const [payment] = await conn
    .select()
    .from(payments)
    .where(and(eq(payments.dossierId, dossierId), eq(payments.tenantId, tenantId)))
    .orderBy(desc(payments.createdAt))
    .limit(1);
  const refundRows = await conn
    .select({ amount: refunds.amount, status: refunds.status, bookingId: refunds.bookingId, createdAt: refunds.createdAt })
    .from(refunds)
    .where(and(eq(refunds.dossierId, dossierId), eq(refunds.tenantId, tenantId)));
  const disputeRows = await conn
    .select({ amount: disputes.amount, status: disputes.status, closedAt: disputes.closedAt, updatedAt: disputes.updatedAt })
    .from(disputes)
    .where(and(eq(disputes.dossierId, dossierId), eq(disputes.tenantId, tenantId)));
  const money = dossierMoney(all, payment, refundedTotal(refundRows) + lostDisputeTotal(disputeRows));
  const before = (d: Date | null) => !!d && new Date(d).getTime() <= now.getTime();
  const discountCents = preIssueDiscountCents({
    paidOnlineCents: toCents(money.paidOnline),
    dueCents: toCents(money.due),
    cancelledRooms: all.filter((b) => b.status === "cancelled").map((b) => ({ id: b.id, totalCents: toCents(b.totalPrice) })),
    movements: [
      ...refundRows
        .filter((r) => r.status !== "failed" && before(r.createdAt))
        .map((r) => ({ cents: toCents(r.amount), bookingId: r.bookingId })),
      ...disputeRows
        .filter((d) => d.status === "lost" && before(d.closedAt ?? d.updatedAt))
        .map((d) => ({ cents: toCents(d.amount), bookingId: null })),
    ],
  });
  return { payment, money, discountCents };
}

/**
 * Émet la facture du Dossier, ou renvoie celle déjà émise (idempotent : deux appels simultanés
 * — cron et « Émettre maintenant » — donnent une seule facture). Refuse sans rien écrire :
 * Dossier introuvable pour ce tenant, facturation désactivée, infos vendeur incomplètes,
 * réservation OTA, aucune chambre confirmée ou terminée. La facture ne reprend que les chambres
 * confirmées ou terminées ; « Acquittée » seulement si tout est réglé.
 */
export async function issueInvoice(tenantId: string, dossierId: string, now: Date = new Date()): Promise<IssueResult> {
  if (!isUuid(tenantId) || !isUuid(dossierId)) return { ok: false, reason: "not_found" };
  const demo = await isDemoTenant(tenantId);

  const run = () =>
    db.transaction(async (tx): Promise<IssueResult> => {
      // Verrou du Dossier : deux émissions simultanées passent l'une après l'autre.
      const [dossier] = await tx
        .select()
        .from(dossiers)
        .where(and(eq(dossiers.id, dossierId), eq(dossiers.tenantId, tenantId)))
        .for("update");
      if (!dossier) return { ok: false, reason: "not_found" };

      const [existing] = await tx
        .select()
        .from(invoices)
        .where(activeInvoiceOf(tenantId, dossierId));
      if (existing) return { ok: true, invoice: existing, created: false };

      const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, tenantId));
      if (!tenant) return { ok: false, reason: "not_found" };
      if (!tenant.invoicingEnabled) return { ok: false, reason: "disabled" };
      const missing = missingInvoicingFields(tenant);
      if (missing.length > 0 || !tenant.vatRegime) return { ok: false, reason: "incomplete", missing };

      const all = await tx
        .select({ booking: bookings, roomName: rooms.name })
        .from(bookings)
        .innerJoin(rooms, eq(rooms.id, bookings.roomId))
        .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId)))
        .orderBy(asc(bookings.createdAt), asc(bookings.id));
      if (all.some((r) => !DIRECT_SOURCES.has(r.booking.source))) return { ok: false, reason: "ota" };
      const billed = all.filter((r) => r.booking.status === "confirmed" || r.booking.status === "completed");
      if (billed.length === 0) return { ok: false, reason: "no_room" };

      const nights = Math.max(
        0,
        Math.round((new Date(dossier.checkOut).getTime() - new Date(dossier.checkIn).getTime()) / 86_400_000),
      );
      const accommodationRate = Number(tenant.accommodationVatRate);
      const roomSections: InvoiceSnapshot["rooms"] = [];
      for (const { booking, roomName } of billed) {
        const lines = await tx
          .select()
          .from(bookingLines)
          .where(eq(bookingLines.bookingId, booking.id))
          .orderBy(asc(bookingLines.createdAt), asc(bookingLines.label));
        const extraCents = lines.reduce((n, l) => n + toCents(l.total), 0);
        const accommodationCents = toCents(booking.totalPrice) - extraCents;
        const section: SnapshotLine[] = [
          {
            kind: "accommodation",
            label: `Hébergement · ${roomName}`,
            quantity: Math.max(1, nights),
            unitPriceCents: Math.round(accommodationCents / Math.max(1, nights)),
            totalCents: accommodationCents,
            vatRate: accommodationRate,
          },
          ...lines.map(
            (l): SnapshotLine => ({
              kind: l.kind,
              label: l.label,
              quantity: l.quantity,
              unitPriceCents: toCents(l.unitPrice),
              totalCents: toCents(l.total),
              vatRate: l.kind === "tax" ? null : l.vatRate === null ? DEFAULT_VAT_RATE : Number(l.vatRate),
              ...(l.exempt ? { exempt: true } : {}),
            }),
          ),
        ];
        roomSections.push({ name: roomName, guestCount: booking.guestCount, lines: section });
      }

      // « Acquittée » : même lecture de l'argent que la fiche Dossier (remboursements, litiges perdus).
      const { payment, money, discountCents } = await dossierBillingMoney(tx, tenantId, dossierId, all.map((r) => r.booking), now);
      // Remboursé avant l'émission sur ce qui reste facturé (geste commercial) : remise négative
      // ventilée par taux, dans une section à part (ADR-0014). Tout remboursé → pas de facture.
      const discount = discountLines(roomSections.flatMap((r) => r.lines), tenant.vatRegime, discountCents);
      if (discount.length > 0) roomSections.push({ name: "Remise", guestCount: 0, lines: discount });
      const totals = invoiceTotals(roomSections.flatMap((r) => r.lines), tenant.vatRegime);
      if (totals.totalCents <= 0 && discount.length > 0) return { ok: false, reason: "refunded" };
      let paidAt: string | null = null;
      if (totals.totalCents > 0 && money.settled) {
        const dates = billed.map((r) => r.booking.paidAt).filter((d): d is Date => !!d);
        paidAt = new Date(Math.max(...dates.map((d) => new Date(d).getTime()))).toISOString();
      } else if (totals.totalCents > 0 && money.paidOnline > 0 && money.balance === 0 && payment?.createdAt) {
        paidAt = new Date(payment.createdAt).toISOString();
      }

      const config = (tenant.config ?? {}) as Record<string, unknown>;
      const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
      const company = dossier.billingCompany?.trim() || null;
      const snapshot: InvoiceSnapshot = {
        version: 1,
        seller: {
          name: tenant.legalName!.trim(),
          tradeName: tenant.name,
          legalForm: str(tenant.legalForm),
          siret: tenant.siret!.trim(),
          address: tenant.legalAddress!.trim(),
          vatRegime: tenant.vatRegime,
          vatNumber: tenant.vatRegime === "assujetti" ? str(tenant.vatNumber) : null,
          email: str(config.email),
          phone: str(config.phone),
        },
        buyer: {
          name: company ?? dossier.guestName,
          company: !!company,
          guestName: dossier.guestName,
          address: company ? str(dossier.billingAddress) : str(dossier.guestAddress),
          vatNumber: company ? str(dossier.billingVatNumber) : null,
          email: str(dossier.guestEmail),
          country: str(dossier.guestCountry),
        },
        stay: { checkIn: iso(dossier.checkIn), checkOut: iso(dossier.checkOut), nights },
        dossierRef: dossierId.slice(0, 8).toUpperCase(),
        rooms: roomSections,
        totals,
        paidAt,
      };

      const seq = await nextInvoiceSeq(tx, tenantId, "invoice", demo);
      const [invoice] = await tx
        .insert(invoices)
        .values({
          tenantId,
          dossierId,
          kind: "invoice",
          number: formatInvoiceNumber("invoice", now, seq),
          seq,
          issuedAt: now,
          snapshot,
          demo,
        })
        .returning();
      return { ok: true, invoice, created: true };
    });

  try {
    return await run();
  } catch (e) {
    // Filet : le verrou du Dossier suffit, mais une violation d'unicité ne doit jamais remonter.
    if ((e as { code?: string; cause?: { code?: string } }).code === "23505" || (e as { cause?: { code?: string } }).cause?.code === "23505") {
      const again = await getDossierInvoice(tenantId, dossierId);
      if (again) return { ok: true, invoice: again, created: false };
    }
    throw e;
  }
}

/** Facture en vigueur d'un Dossier : la seule non annulée par avoir (index unique partiel). */
export const activeInvoiceOf = (tenantId: string, dossierId: string) =>
  and(eq(invoices.dossierId, dossierId), eq(invoices.tenantId, tenantId), eq(invoices.kind, "invoice"), isNull(invoices.cancelledAt));

/** Facture en vigueur (pas avoir, pas annulée) du Dossier, ou `undefined`. */
export async function getDossierInvoice(tenantId: string, dossierId: string): Promise<InvoiceRow | undefined> {
  if (!isUuid(dossierId)) return undefined;
  const [row] = await db.select().from(invoices).where(activeInvoiceOf(tenantId, dossierId));
  return row;
}

/** Factures (annulées comprises) et avoirs du Dossier, dans l'ordre d'émission. */
export async function getDossierInvoices(tenantId: string, dossierId: string): Promise<InvoiceRow[]> {
  if (!isUuid(dossierId)) return [];
  return db
    .select()
    .from(invoices)
    .where(and(eq(invoices.dossierId, dossierId), eq(invoices.tenantId, tenantId)))
    .orderBy(asc(invoices.issuedAt), asc(invoices.kind), asc(invoices.seq));
}

/** Facture ou avoir du tenant ; `undefined` si l'id est invalide, inconnu ou d'un autre tenant (→ 404). */
export async function getInvoice(tenantId: string, id: string): Promise<InvoiceRow | undefined> {
  if (!isUuid(id)) return undefined;
  const [row] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, id), eq(invoices.tenantId, tenantId)));
  return row;
}

/** Pièce jointe d'email d'une facture : PDF rendu depuis l'instantané (numéro, nom de fichier, octets). */
export async function invoiceAttachment(invoice: InvoiceRow): Promise<{ number: string; filename: string; bytes: Uint8Array }> {
  const { bytes, filename } = await renderInvoicePdf({
    kind: invoice.kind,
    number: invoice.number,
    issuedAt: invoice.issuedAt,
    demo: invoice.demo,
    snapshot: invoice.snapshot,
  });
  return { number: invoice.number, filename, bytes };
}

/**
 * Peut-on émettre maintenant ? Lecture seule, mêmes refus que `issueInvoice` (qui reste le seul
 * à écrire). Une facture déjà émise est « émettable » : l'appelant l'a déjà.
 */
export async function invoiceEligibility(
  tenantId: string,
  dossierId: string,
): Promise<{ ok: true } | { ok: false; reason: Exclude<IssueRefusal, "not_found">; missing?: string[] }> {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId));
  if (!tenant) return { ok: false, reason: "disabled" };
  if (!tenant.invoicingEnabled) return { ok: false, reason: "disabled" };
  const missing = missingInvoicingFields(tenant);
  if (missing.length > 0) return { ok: false, reason: "incomplete", missing };
  const rows = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId)));
  if (rows.some((r) => !DIRECT_SOURCES.has(r.source))) return { ok: false, reason: "ota" };
  const billed = rows.filter((r) => r.status === "confirmed" || r.status === "completed");
  if (billed.length === 0) return { ok: false, reason: "no_room" };
  // Même règle que `issueInvoice` : le total facturable (lignes comprises) moins la remise.
  const { discountCents } = await dossierBillingMoney(db, tenantId, dossierId, rows, new Date());
  if (discountCents > 0 && billed.reduce((n, b) => n + toCents(b.totalPrice), 0) - discountCents <= 0) return { ok: false, reason: "refunded" };
  return { ok: true };
}
