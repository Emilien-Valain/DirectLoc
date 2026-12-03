import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { rooms } from "@/db/schema";
import { blockedDates, coalesce } from "@/lib/holds";
import { isUuid } from "@/lib/validation";

/**
 * GET /api/ical/[roomId]
 *
 * Export iCal public (pas d'auth) — l'URL est le secret.
 * Airbnb/Booking pollent cette URL pour bloquer les dates occupées.
 *
 * Mirror exact de la disponibilité (ADR-0004) : ré-exporte TOUT ce qui rend la
 * chambre indisponible — bookings pending/confirmed + iCal blocks importés +
 * manual blocks — via le seam `blockedDates` (ADR-0007), recollé en intervalles.
 */

/** Horizon forward exporté, en jours (~24 mois). */
const HORIZON_DAYS = 730;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ roomId: string }> },
) {
  // Trace des pollers (Booking/Airbnb) : sans access log côté proxy, c'est la
  // seule preuve qu'un channel manager atteint bien l'export.
  console.log(
    `[iCal export] ${request.method} ${request.nextUrl.pathname} ua="${request.headers.get("user-agent") ?? ""}"`,
  );
  // Booking.com refuse les URLs iCal qui ne finissent pas par `.ics` → on
  // accepte `/api/ical/<uuid>.ics` (forme affichée dans l'admin) et `/api/ical/<uuid>`.
  const roomId = (await params).roomId.replace(/\.ics$/i, "");
  // Un id non-UUID ferait planter Postgres → 404 comme une chambre inconnue
  if (!isUuid(roomId)) {
    return new NextResponse("Not Found", { status: 404 });
  }

  // Vérifier que la chambre existe et est active
  const room = await db.query.rooms.findFirst({
    where: and(eq(rooms.id, roomId), eq(rooms.active, true)),
    columns: { id: true, name: true, tenantId: true },
  });

  if (!room) {
    return new NextResponse("Not Found", { status: 404 });
  }

  // Fenêtre forward [aujourd'hui, +HORIZON_DAYS[ en dates UTC
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + HORIZON_DAYS * 86_400_000);

  const held = await blockedDates(roomId, room.tenantId, { start, end });
  const intervals = coalesce(held);

  const now = new Date();
  const stamp = formatIcalDate(now);

  const events = intervals
    .map((iv) => {
      const uid = `hold-${formatIcalDateOnly(iv.start)}-${formatIcalDateOnly(iv.end)}@directloc`;
      return [
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${formatIcalDateOnly(iv.start)}`,
        `DTEND;VALUE=DATE:${formatIcalDateOnly(iv.end)}`,
        `SUMMARY:Indisponible`,
        `STATUS:CONFIRMED`,
        "END:VEVENT",
      ].join("\r\n");
    })
    .join("\r\n");

  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//DirectLoc//FR",
    `X-WR-CALNAME:${room.name}`,
    "METHOD:PUBLISH",
    "CALSCALE:GREGORIAN",
    events,
    "END:VCALENDAR",
  ]
    .filter((line) => line !== "")
    .join("\r\n") + "\r\n"; // RFC 5545 : chaque ligne finit par CRLF, la dernière aussi

  // Le poller Booking.com (Bookings::HTTP) rejette la réponse gzip/chunked que
  // Traefik (middleware compress) et Next produisaient, alors qu'il accepte un .ics
  // brut avec Content-Length. Content-Encoding: identity → Traefik ne compresse pas ;
  // no-transform → Next ne compresse pas. Pas de Content-Disposition: attachment.
  const body = new TextEncoder().encode(ics);
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Length": String(body.byteLength),
      "Content-Encoding": "identity",
      "Cache-Control": "no-cache, no-store, must-revalidate, no-transform",
    },
  });
}

/** Format: 20250715T140000Z */
function formatIcalDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Format: 20250715 (date-only, pour DTSTART;VALUE=DATE) */
function formatIcalDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}
