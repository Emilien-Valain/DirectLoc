"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { bookings, tenants } from "@/db/schema";
import { eq } from "drizzle-orm";
import { cap, g, vocabulary, type Unit } from "@/lib/vocabulary";
import { companyBillingColumns } from "@/lib/invoicing";
import { fullName } from "@/lib/guest-name";
import {
  BookingRulesError,
  CapacityError,
  ExtraUnavailableError,
  RoomUnavailableError,
  saveLines,
  type Admission,
} from "@/lib/booking-intake";
import { admitRoomsInTx, createDossier, RoomRefused } from "@/lib/dossiers";
import { acceptedTermsFor } from "@/lib/legal-settings";
import { syncBeforeSale } from "@/lib/ical-sync";
import { loadRoomCandidates, type LoadedCandidate } from "@/lib/room-combination-candidates";
import { ruleReasons, suggestCombination, validateCombination } from "@/lib/room-combination";
import { combinationErrorMessage, noCombinationMessage } from "@/lib/dossier-messages";
import { grandTotal } from "@/lib/extras";
import { MAX_STRIPE_LINE_ITEMS, MIN_STRIPE_AMOUNT, roomLineItems, startDossierCheckout } from "@/lib/checkout-lines";
import { resolveVia } from "@/lib/network";
import { formatShare, parseShare } from "@/lib/network-geo";
import { checkRateLimit, clientRateKey } from "@/lib/rate-limit";
import { dossierPublicSchema, safeParseFormData } from "@/lib/validation";

/** Une chambre et sa répartition, telle que le formulaire l'affiche. */
export type PlannedRoom = { roomId: string; adults: number; minors: number };

export type DossierBookingState = {
  error: string;
  fieldErrors?: Record<string, string>;
  /** Valeurs saisies, pour ne pas vider le formulaire après une erreur. */
  values: Record<string, string>;
  /** Chambres prises entre-temps (ou refusées) : le formulaire les retire. */
  gone?: string[];
  /** Nouvelle combinaison proposée quand une chambre n'est plus libre. */
  suggestion?: PlannedRoom[];
} | null;

/**
 * Server action publique : réserver plusieurs chambres en une fois (Dossier, ADR-0012).
 * Le serveur recalcule tout (répartition, prix, options, frais, taxe) : seuls les choix
 * (chambres, personnes, options) viennent du formulaire, jamais un montant.
 *
 * Admission tout ou rien : chaque chambre passe le gate (ADR-0008) dans UNE transaction ;
 * une seule refusée → rien n'est créé et une nouvelle combinaison est proposée.
 * Puis un seul Stripe Checkout (line items par chambre et par option).
 */
export async function createDossierPublic(
  _prev: DossierBookingState,
  formData: FormData,
): Promise<DossierBookingState> {
  const headersList = await headers();
  const tenantId = headersList.get("x-tenant-id");
  if (!tenantId) throw new Error("Tenant non trouvé");

  const values: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") values[k] = v;

  const parsed = safeParseFormData(dossierPublicSchema, formData);
  if ("error" in parsed) return { ...parsed, values };

  // Même budget que le formulaire d'une chambre : un bot ne double pas sa mise.
  const ip = clientRateKey(headersList);
  if (checkRateLimit({ name: "booking-public", limit: 5, windowSec: 600 }, ip).limited) {
    return { error: "Trop de tentatives, réessayez dans quelques minutes.", values };
  }

  const { data } = parsed;
  const { adults, minors, plan } = data;
  const checkIn = new Date(data.checkIn + "T00:00:00.000Z");
  const checkOut = new Date(data.checkOut + "T00:00:00.000Z");
  const guest = {
    guestName: fullName(data.guestFirstName, data.guestLastName),
    guestFirstName: data.guestFirstName,
    guestLastName: data.guestLastName,
    guestEmail: data.guestEmail,
    guestPhone: data.guestPhone,
    guestAddress: data.guestAddress,
    guestCountry: data.guestCountry,
  };

  const billing = companyBillingColumns(data);

  // Renvoi d'un Voisin : `via` falsifié, inconnu ou hors réseau est ignoré (réservation normale).
  const referredByTenantId = await resolveVia(formData.get("via"), tenantId);
  // Partage de groupe : revalidé ici, la page de confirmation le revérifie encore.
  const shareParsed = parseShare(formData.get("share"));
  const shareQuery = shareParsed ? `&share=${encodeURIComponent(formatShare(shareParsed))}` : "";

  // Calendriers Airbnb/Booking relus juste avant (hors transaction) : les chambres prises ailleurs sortent des candidates.
  await syncBeforeSale(tenantId, plan.map((p) => p.roomId));

  // 1. La combinaison (chambres libres du tenant, capacités, un adulte par chambre, totaux).
  const candidates = await loadRoomCandidates(tenantId, checkIn, checkOut);
  const host = await db.query.tenants.findFirst({ where: eq(tenants.id, tenantId), columns: { config: true } });
  const { unit } = vocabulary(host?.config, candidates.map((c) => c.name));
  const nameOf = (id: string) => candidates.find((c) => c.id === id)?.name ?? `${cap(g(unit, "un", "une"))} ${unit.one}`;
  const check = validateCombination(candidates, plan, adults, minors);
  if (!check.ok) {
    const gone = check.errors.flatMap((e) =>
      e.code === "unknown_room" || e.code === "room_excluded" ? [e.roomId] : [],
    );
    if (gone.length > 0) return goneState(unit, gone, candidates, adults, minors, values);
    return {
      error: [...new Set(check.errors.map((e) => combinationErrorMessage(e, nameOf, unit)))].join(" "),
      values,
    };
  }

  // 2. Admission de chaque chambre + création, dans une seule transaction (tout ou rien).
  type Admitted = { plan: (typeof plan)[number]; admission: Admission };
  let created: { dossierId: string; admitted: Admitted[]; total: number } | null;
  try {
    created = await db.transaction(async (tx) => {
      const byRoom = await admitRoomsInTx(
        tx,
        plan,
        (r) => ({
          roomId: r.roomId,
          tenantId,
          checkIn,
          checkOut,
          guestCount: r.guests,
          childCount: r.minors,
          extraIds: r.extraIds,
          extraQuantities: r.extraQuantities,
        }),
        { enforceRules: true },
      );
      const admitted = plan.map((p) => ({ plan: p, admission: byRoom.get(p.roomId)! }));
      const total = grandTotal(0, admitted.map((a) => ({ total: a.admission.total })));
      // Stripe refuse tout paiement sous 0,50 € : ne rien réserver plutôt que des pending orphelins.
      if (total < MIN_STRIPE_AMOUNT) return null;

      // En payant, le voyageur accepte les conditions publiées : leur texte exact est gardé sur le Dossier.
      const terms = await acceptedTermsFor(tx, tenantId);
      const dossierId = await createDossier(tx, { tenantId, checkIn, checkOut, ...guest, ...billing, ...terms, referredByTenantId });
      for (const { plan: p, admission } of admitted) {
        const [row] = await tx
          .insert(bookings)
          .values({
            tenantId,
            dossierId,
            roomId: p.roomId,
            checkIn,
            checkOut,
            totalPrice: admission.total.toFixed(2),
            status: "pending",
            ...guest,
            guestCount: p.guests,
            childCount: p.minors,
            source: "direct",
          })
          .returning({ id: bookings.id });
        await saveLines(tx, row.id, admission.lines);
      }
      return { dossierId, admitted, total };
    });
  } catch (e) {
    if (!(e instanceof RoomRefused)) throw e;
    const reason = e.reason;
    if (reason instanceof ExtraUnavailableError) return { error: reason.message, values };
    if (
      reason instanceof RoomUnavailableError ||
      reason instanceof BookingRulesError ||
      reason instanceof CapacityError ||
      (reason instanceof Error && reason.message === "Chambre introuvable")
    ) {
      // Chambre prise entre la validation et l'admission : rien n'a été créé (rollback).
      const fresh = await loadRoomCandidates(tenantId, checkIn, checkOut);
      return goneState(unit, [e.roomId], fresh, adults, minors, values, nameOf(e.roomId));
    }
    throw reason;
  }

  if (!created) {
    return {
      error:
        "Cette réservation ne peut pas être payée en ligne (moins de 0,50 €). Contactez directement l'établissement.",
      values,
    };
  }
  const { dossierId, admitted, total } = created;

  const nights = admitted[0].admission.breakdown.nights.length;
  const stayLabel = `${nights} nuit${nights > 1 ? "s" : ""}`;
  const back = new URLSearchParams({
    checkIn: data.checkIn,
    checkOut: data.checkOut,
    adults: String(adults),
    minors: String(minors),
    rooms: plan.map((p) => p.roomId).join(","),
    cancelled: "true",
  });

  const res = await startDossierCheckout({
    tenantId,
    dossierId,
    total,
    guestEmail: guest.guestEmail,
    checkIn,
    checkOut,
    successQuery: shareQuery,
    cancelPath: `/reserver/chambres?${back}`,
    analytics: { nights, rooms: admitted.length },
    lineItems: ({ dates }) => {
      const items = admitted.flatMap(({ plan: p, admission: a }) =>
        roomLineItems({
          name: `${a.room.name} — ${stayLabel}`,
          description: `${dates} · ${p.guests} pers.`,
          accommodation: a.breakdown.totalPrice,
          lines: a.lines,
          prefix: a.room.name,
        }),
      );
      if (items.length <= MAX_STRIPE_LINE_ITEMS) return items;
      // Au-delà de la limite Stripe : une ligne par chambre, options comprises (le total reste exact).
      return admitted.map(({ plan: p, admission: a }) => ({
        price_data: {
          currency: "eur",
          unit_amount: Math.round(a.total * 100),
          product_data: { name: `${a.room.name} — ${stayLabel}, options comprises`, description: `${dates} · ${p.guests} pers.` },
        },
        quantity: 1,
      }));
    },
  });
  if ("error" in res) return { error: res.error, values };
  redirect(res.url);
}

/** Une ou plusieurs chambres ne sont plus libres : on le dit et on propose une autre combinaison. */
function goneState(
  unit: Unit,
  gone: string[],
  candidates: LoadedCandidate[],
  adults: number,
  minors: number,
  values: Record<string, string>,
  goneName?: string,
): NonNullable<DossierBookingState> {
  const lead = goneName
    ? `« ${goneName} » vient d'être ${g(unit, "réservé", "réservée")} pour ces dates.`
    : gone.length > 1
      ? `Des ${unit.many} ${g(unit, "choisis", "choisies")} ne sont plus disponibles pour ces dates.`
      : `${cap(g(unit, "un", "une"))} ${unit.one} ${g(unit, "choisi", "choisie")} n'est plus disponible pour ces dates.`;
  const free = candidates.filter((c) => !gone.includes(c.id));
  const next = suggestCombination(free, adults, minors);
  if (!next.ok) {
    return {
      error: `${lead} Rien n'a été réservé. ${noCombinationMessage(next.reason, adults + minors, adults, next.maxCapacity, ruleReasons(free), unit)}`,
      values,
      gone,
    };
  }
  return {
    error: `${lead} Rien n'a été réservé : voici une nouvelle proposition, vérifiez-la avant de payer.`,
    values,
    gone,
    suggestion: next.rooms.map((r) => ({ roomId: r.roomId, adults: r.adults, minors: r.minors })),
  };
}
