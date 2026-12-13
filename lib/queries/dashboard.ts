import { missingInvoicingFields } from "@/lib/invoicing";
import { isDemoSlug } from "@/lib/demo";
import { withoutAirbnbEchoes } from "@/lib/ical-conflicts";
import type { TenantConfig } from "@/lib/tenant-context";
import { and, eq, gt, gte, lt, lte, or, inArray, count, sum, asc, like, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookings, icalBlocks, icalSources, payments, rooms, tenants } from "@/db/schema";
import {
  todayStart,
  tomorrowStart,
  startOfMonth,
  endOfMonth,
} from "@/lib/date-windows";

// Bornes de dates (jour/semaine/mois) — toute l'arithmétique est en UTC pour
// rester alignée sur le stockage UTC-minuit des dates domaine (ADR-0005) et
// donc indépendante du `TZ` serveur. Voir `lib/date-windows.ts`.

// ─── Aujourd'hui ────────────────────────────────────────────────────────────

// Tous les séjours non annulés : un séjour « en attente » arrive et part comme les autres.
const LIVE = ["pending", "confirmed", "completed"] as const;

export async function getTodayMovements(tenantId: string) {
  const today = todayStart();
  const tomorrow = tomorrowStart();
  const withRoom = { room: { columns: { name: true } } } as const;

  const [arrivals, departures, staying] = await Promise.all([
    db.query.bookings.findMany({
      where: and(
        eq(bookings.tenantId, tenantId),
        gte(bookings.checkIn, today),
        lt(bookings.checkIn, tomorrow),
        inArray(bookings.status, [...LIVE]),
      ),
      with: withRoom,
      orderBy: [asc(bookings.guestName)],
    }),
    db.query.bookings.findMany({
      where: and(
        eq(bookings.tenantId, tenantId),
        gte(bookings.checkOut, today),
        lt(bookings.checkOut, tomorrow),
        inArray(bookings.status, [...LIVE]),
      ),
      with: withRoom,
      orderBy: [asc(bookings.guestName)],
    }),
    // Déjà là et encore là ce soir : avec les arrivées du jour, « qui dort ici ce soir ».
    db.query.bookings.findMany({
      where: and(
        eq(bookings.tenantId, tenantId),
        lt(bookings.checkIn, today),
        gte(bookings.checkOut, tomorrow),
        inArray(bookings.status, ["pending", "confirmed"]),
      ),
      with: withRoom,
      orderBy: [asc(bookings.checkOut), asc(bookings.guestName)],
    }),
  ]);

  return { arrivals, departures, staying };
}

// ─── 7 prochains jours (à partir de demain : aujourd'hui a son bloc) ─────────

export const WEEK_DAYS = 7;

/** Arrivées et départs de demain à J+7, pour un planning jour par jour. */
export async function getWeekMovements(tenantId: string) {
  const from = tomorrowStart();
  const to = new Date(from);
  to.setUTCDate(to.getUTCDate() + WEEK_DAYS);
  const inWeek = (col: typeof bookings.checkIn | typeof bookings.checkOut) => and(gte(col, from), lt(col, to));
  return db.query.bookings.findMany({
    where: and(
      eq(bookings.tenantId, tenantId),
      inArray(bookings.status, [...LIVE]),
      or(inWeek(bookings.checkIn), inWeek(bookings.checkOut)),
    ),
    with: { room: { columns: { name: true } } },
    orderBy: [asc(bookings.checkIn), asc(bookings.guestName)],
  });
}

// ─── À traiter : séjours non confirmés qui arrivent bientôt (ou sont déjà là) ─

/** En attente avec arrivée d'ici après-demain, y compris passée (webhook manqué, oubli). */
export async function getPendingSoon(tenantId: string) {
  const limit = tomorrowStart();
  limit.setUTCDate(limit.getUTCDate() + 2);
  return db.query.bookings.findMany({
    where: and(
      eq(bookings.tenantId, tenantId),
      eq(bookings.status, "pending"),
      lt(bookings.checkIn, limit),
    ),
    with: { room: { columns: { name: true } } },
    orderBy: [asc(bookings.checkIn)],
  });
}

// ─── Répartition par canal ──────────────────────────────────────────────────

export async function getBookingsByChannel(tenantId: string) {
  const monthStart = startOfMonth();
  const monthEnd = endOfMonth();

  const rows = await db
    .select({
      source: bookings.source,
      count: count(),
    })
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        gte(bookings.createdAt, monthStart),
        lte(bookings.createdAt, monthEnd),
        or(
          eq(bookings.status, "pending"),
          eq(bookings.status, "confirmed"),
          eq(bookings.status, "completed"),
        ),
      ),
    )
    .groupBy(bookings.source);

  return rows;
}

// ─── Taux d'occupation ──────────────────────────────────────────────────────

export async function getOccupancyRate(tenantId: string) {
  const today = todayStart();
  const tomorrow = tomorrowStart();

  // Nombre total de chambres actives
  const [totalResult] = await db
    .select({ total: count() })
    .from(rooms)
    .where(and(eq(rooms.tenantId, tenantId), eq(rooms.active, true)));

  const totalRooms = totalResult?.total ?? 0;

  if (totalRooms === 0) return { occupied: 0, total: 0, rate: 0 };

  // Chambres occupées aujourd'hui (booking confirmed/pending dont checkIn <= today < checkOut)
  const [occupiedResult] = await db
    .select({ occupied: count() })
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        lte(bookings.checkIn, today),
        gte(bookings.checkOut, tomorrow),
        or(eq(bookings.status, "confirmed"), eq(bookings.status, "pending")),
      ),
    );

  const occupied = occupiedResult?.occupied ?? 0;

  return {
    occupied,
    total: totalRooms,
    rate: Math.round((occupied / totalRooms) * 100),
  };
}

// ─── Chiffre d'affaires ─────────────────────────────────────────────────────

/** Montant des réservations confirmées ou terminées créées ce mois-ci (pas un encaissement). */
export async function getMonthRevenue(tenantId: string) {
  const [result] = await db
    .select({ revenue: sum(bookings.totalPrice) })
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        gte(bookings.createdAt, startOfMonth()),
        lte(bookings.createdAt, endOfMonth()),
        or(eq(bookings.status, "confirmed"), eq(bookings.status, "completed")),
      ),
    );

  return parseFloat(result?.revenue ?? "0");
}

// ─── Mise en route ──────────────────────────────────────────────────────────

/** Ce qu'un nouvel hôte a déjà fait : une chambre, un calendrier synchronisé, une réservation, ses documents légaux. */
export async function getSetupProgress(tenantId: string) {
  const [[r], [i], [b], [t], [paid]] = await Promise.all([
    db.select({ n: count() }).from(rooms).where(and(eq(rooms.tenantId, tenantId), eq(rooms.active, true))),
    db.select({ n: count() }).from(icalSources).where(and(eq(icalSources.tenantId, tenantId), eq(icalSources.active, true))),
    db.select({ n: count() }).from(bookings).where(eq(bookings.tenantId, tenantId)),
    db.select({ legalPublishedAt: tenants.legalPublishedAt, legalName: tenants.legalName, siret: tenants.siret, legalAddress: tenants.legalAddress, vatRegime: tenants.vatRegime, vatNumber: tenants.vatNumber, invoicingEnabled: tenants.invoicingEnabled, slug: tenants.slug, account: tenants.stripeAccountId, config: tenants.config }).from(tenants).where(eq(tenants.id, tenantId)),
    db.select({
      any: count(),
      thisMonth: sql<number>`count(*) filter (where ${payments.createdAt} >= ${startOfMonth().toISOString()})::int`,
      grossMonth: sql<string>`coalesce(sum(${payments.amount}) filter (where ${payments.createdAt} >= ${startOfMonth().toISOString()}), 0)`,
    }).from(payments).where(and(eq(payments.tenantId, tenantId), eq(payments.status, "paid"),
      like(payments.stripeSessionId, "cs\\_live\\_%"))),
  ]);
  // Documents légaux publiés (conditions d'annulation, CGV, mentions légales) : sans eux, litiges perdus.
  const progress = { rooms: r.n > 0, ical: i.n > 0, bookings: b.n > 0, legal: !!t?.legalPublishedAt };
  // Le site tourne dès qu'il y a une chambre et des dates réelles (import iCal ou réservation).
  // Infos de facturation à compléter (vide ou null = rien à réclamer : complètes, facturation coupée ou démo).
  const invoicingMissing = t && t.invoicingEnabled && !isDemoSlug(t.slug) ? missingInvoicingFields(t) : [];
  return {
    ...progress,
    invoicingMissing,
    hasPlanning: progress.rooms && (progress.ical || progress.bookings),
    demo: !!t && isDemoSlug(t.slug),
    hasAccount: !!t?.account,
    shared: !!(t?.config as TenantConfig | null)?.bookingLinkShared,
    firstPaid: paid.any > 0,
    paidThisMonth: paid.thisMonth,
    grossThisMonth: Number(paid.grossMonth),
  };
}

// ─── Tout en un ─────────────────────────────────────────────────────────────

/** Doubles réservations en cours : un bloc iCal à venir chevauche une réservation directe active (hors écho Airbnb de nos propres fermetures). */
export async function getIcalConflicts(tenantId: string) {
  return db
    .select({
      blockId: icalBlocks.id,
      roomId: icalBlocks.roomId,
      tenantId: icalBlocks.tenantId,
      start: icalBlocks.start,
      end: icalBlocks.end,
      sourceId: icalBlocks.sourceId,
      bookingId: bookings.id,
      guestName: bookings.guestName,
      checkIn: bookings.checkIn,
      checkOut: bookings.checkOut,
      roomName: rooms.name,
      sourceName: icalSources.name,
      summary: icalBlocks.summary,
    })
    .from(icalBlocks)
    .innerJoin(
      bookings,
      and(
        eq(bookings.roomId, icalBlocks.roomId),
        eq(bookings.tenantId, tenantId),
        inArray(bookings.status, ["pending", "confirmed"]),
        lt(bookings.checkIn, icalBlocks.end),
        gt(bookings.checkOut, icalBlocks.start),
      ),
    )
    .innerJoin(rooms, eq(rooms.id, icalBlocks.roomId))
    .innerJoin(icalSources, eq(icalSources.id, icalBlocks.sourceId))
    .where(and(eq(icalBlocks.tenantId, tenantId), gt(icalBlocks.end, new Date())))
    .orderBy(asc(bookings.checkIn))
    .then(withoutAirbnbEchoes);
}

export async function getDashboardData(tenantId: string) {
  const [today, week, pendingSoon, channels, occupancy, monthRevenue, setup, icalConflicts] = await Promise.all([
    getTodayMovements(tenantId),
    getWeekMovements(tenantId),
    getPendingSoon(tenantId),
    getBookingsByChannel(tenantId),
    getOccupancyRate(tenantId),
    getMonthRevenue(tenantId),
    getSetupProgress(tenantId),
    getIcalConflicts(tenantId),
  ]);

  return { today, week, pendingSoon, channels, occupancy, monthRevenue, setup, icalConflicts };
}
