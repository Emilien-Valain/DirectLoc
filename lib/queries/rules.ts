import { and, asc, eq, or, gt, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { manualBlocks, bookingRules, pricingRules, icalBlocks, icalSources } from "@/db/schema";

// ── Manual Blocks ───────────────────────────────────────────────────────────

export async function getManualBlocksByTenant(tenantId: string) {
  return db
    .select({
      id: manualBlocks.id,
      tenantId: manualBlocks.tenantId,
      roomIds: manualBlocks.roomIds,
      startDate: manualBlocks.startDate,
      endDate: manualBlocks.endDate,
      recurring: manualBlocks.recurring,
      recurrenceType: manualBlocks.recurrenceType,
      recurrenceDays: manualBlocks.recurrenceDays,
      recurrenceUntil: manualBlocks.recurrenceUntil,
      createdAt: manualBlocks.createdAt,
    })
    .from(manualBlocks)
    .where(eq(manualBlocks.tenantId, tenantId))
    .orderBy(asc(manualBlocks.startDate));
}

export async function getManualBlocksForCalendar(
  tenantId: string,
  from: Date,
  to: Date,
) {
  return db
    .select()
    .from(manualBlocks)
    .where(
      and(
        eq(manualBlocks.tenantId, tenantId),
        // Inclure les récurrents (pas de filtre date pour eux)
        // et les ponctuels qui chevauchent la période
        or(
          eq(manualBlocks.recurring, true),
          and(lt(manualBlocks.startDate, to), gt(manualBlocks.endDate, from)),
        ),
      ),
    );
}

/** Séjours importés (Booking, Airbnb…) qui chevauchent `[from, to]`, avec le nom de leur source. */
export async function getIcalBlocksForCalendar(tenantId: string, from: Date, to: Date) {
  return db
    .select({
      id: icalBlocks.id,
      roomId: icalBlocks.roomId,
      summary: icalBlocks.summary,
      start: icalBlocks.start,
      end: icalBlocks.end,
      sourceName: icalSources.name,
    })
    .from(icalBlocks)
    .innerJoin(icalSources, eq(icalSources.id, icalBlocks.sourceId))
    .where(and(eq(icalBlocks.tenantId, tenantId), lt(icalBlocks.start, to), gt(icalBlocks.end, from)))
    .orderBy(asc(icalBlocks.start));
}

// ── Booking Rules ───────────────────────────────────────────────────────────

export async function getBookingRulesByTenant(tenantId: string) {
  return db
    .select({
      id: bookingRules.id,
      tenantId: bookingRules.tenantId,
      roomIds: bookingRules.roomIds,
      validFrom: bookingRules.validFrom,
      validTo: bookingRules.validTo,
      minStay: bookingRules.minStay,
      maxStay: bookingRules.maxStay,
      allowedCheckInDays: bookingRules.allowedCheckInDays,
      allowedCheckOutDays: bookingRules.allowedCheckOutDays,
      priority: bookingRules.priority,
      createdAt: bookingRules.createdAt,
    })
    .from(bookingRules)
    .where(eq(bookingRules.tenantId, tenantId))
    .orderBy(asc(bookingRules.createdAt));
}

export async function getBookingRulesByRoom(roomId: string, tenantId: string) {
  return db
    .select()
    .from(bookingRules)
    .where(
      and(
        eq(bookingRules.tenantId, tenantId),
        sql`${roomId}::uuid = ANY(${bookingRules.roomIds})`,
      ),
    )
    .orderBy(asc(bookingRules.createdAt));
}

// ── Pricing Rules ───────────────────────────────────────────────────────────

export async function getPricingRulesByTenant(tenantId: string) {
  return db
    .select()
    .from(pricingRules)
    .where(eq(pricingRules.tenantId, tenantId))
    .orderBy(asc(pricingRules.createdAt));
}

/** Règles visant explicitement cette chambre (seule ou avec d'autres). */
export async function getPricingRulesByRoom(roomId: string, tenantId: string) {
  return db
    .select()
    .from(pricingRules)
    .where(
      and(
        eq(pricingRules.tenantId, tenantId),
        sql`${roomId}::uuid = ANY(${pricingRules.roomIds})`,
      ),
    )
    .orderBy(asc(pricingRules.createdAt));
}
