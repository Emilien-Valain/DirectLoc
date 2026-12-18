"use server";

import { and, asc, eq } from "drizzle-orm";
import { requireSession } from "@/lib/session";
import { db } from "@/lib/db";
import { rooms, tenants } from "@/db/schema";
import type { TenantConfig } from "@/lib/tenant-context";
import { renderGuestEmail } from "@/lib/email/build";
import type { DossierEmailData } from "@/lib/email/types";
import { asRoomInfo, roomInfoVariables } from "@/lib/room-info";
import { emailVariables } from "@/lib/email-template";

export type PreviewKind = "confirmation" | "reminder" | "thank_you";

/** Réservation d'exemple sur le premier logement actif de l'hôte. */
async function sample(tenantId: string) {
  const tenant = await db.query.tenants.findFirst({ where: eq(tenants.id, tenantId) });
  const room = await db.query.rooms.findFirst({
    where: and(eq(rooms.tenantId, tenantId), eq(rooms.active, true)),
    orderBy: asc(rooms.name),
  });
  const checkIn = new Date();
  checkIn.setUTCHours(0, 0, 0, 0);
  checkIn.setUTCDate(checkIn.getUTCDate() + 14);
  const checkOut = new Date(checkIn.getTime() + 2 * 86_400_000);
  const config = (tenant?.config ?? {}) as TenantConfig;
  const data: DossierEmailData = {
    guestName: "Camille Martin",
    guestFirstName: "Camille",
    guestEmail: "camille.martin@example.com",
    hotelName: tenant?.name ?? "",
    config,
    tenantId,
    siteDomain: tenant?.domain ?? null,
    checkIn,
    checkOut,
    nights: 2,
    totalPrice: "240.00",
    paidOnline: true,
    rooms: [{
      roomName: room?.name ?? "Logement d'exemple",
      totalPrice: "240.00",
      guestCount: Math.min(2, room?.capacity ?? 2),
      roomCapacity: room?.capacity,
      roomBeds: room?.beds ?? null,
      roomMessage: room?.emailMessage ?? null,
      roomInfo: roomInfoVariables(asRoomInfo(room?.info)),
    }],
  };
  return data;
}

/**
 * Aperçu de l'email fini, avec le message en cours de saisie (pas encore enregistré),
 * le vocabulaire et le monde de l'hôte, sur une réservation d'exemple.
 */
export async function previewGuestEmail(kind: PreviewKind, message: string): Promise<{ subject: string; html: string }> {
  const { tenantId } = await requireSession();
  const d = await sample(tenantId);
  const text = message.slice(0, 5000);
  const config = d.config ?? {};
  const { subject, html } =
    kind === "confirmation" ? renderGuestEmail("confirmation", { ...d, confirmationMessage: text })
    : kind === "reminder" ? renderGuestEmail("reminder", { ...d, config: { ...config, reminderMessage: text }, daysUntil: 2 })
    : renderGuestEmail("thank_you", { ...d, config: { ...config, postStayMessage: text } });
  return { subject, html };
}

/** Valeurs réelles des variables pour l'aide de l'admin (même réservation d'exemple que l'aperçu). */
export async function emailVariableExamples(): Promise<Record<string, string>> {
  const { tenantId } = await requireSession();
  const d = await sample(tenantId);
  const r = d.rooms[0];
  return emailVariables({
    guestName: d.guestName,
    guestFirstName: d.guestFirstName,
    roomName: r.roomName,
    checkIn: d.checkIn,
    checkOut: d.checkOut,
    nights: d.nights,
    guestCount: r.guestCount,
    roomCapacity: r.roomCapacity,
    roomBeds: r.roomBeds,
    hotelName: d.hotelName,
    roomInfo: r.roomInfo,
  });
}
