import { type NextRequest, NextResponse } from "next/server";
import { getAvailableRooms } from "@/lib/availability";
import { getMinPricesPerNight } from "@/lib/pricing";
import { isStayTooLong, isUuid, STAY_TOO_LONG_MESSAGE } from "@/lib/validation";

/**
 * GET /api/rooms/available?from=YYYY-MM-DD&to=YYYY-MM-DD[&guests=N]
 *
 * Retourne les chambres actives du tenant disponibles pour la période donnée
 * (et, avec `guests`, assez grandes pour ce nombre de personnes).
 * tenantId injecté par le proxy via x-tenant-id (résolu depuis l'hôte).
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  const from = searchParams.get("from");
  const to = searchParams.get("to");
  // Posé par le proxy depuis l'hôte (écrase toute valeur envoyée par le client).
  const tenantId = request.headers.get("x-tenant-id");

  if (!from || !to || !tenantId) {
    return NextResponse.json(
      { error: "Paramètres manquants : from, to requis" },
      { status: 400 },
    );
  }

  // Un id non-UUID ferait planter Postgres (« invalid input syntax for type uuid ») → 500
  if (!isUuid(tenantId)) {
    return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  }

  const checkIn = new Date(from + "T00:00:00.000Z");
  const checkOut = new Date(to + "T00:00:00.000Z");

  if (isNaN(checkIn.getTime()) || isNaN(checkOut.getTime())) {
    return NextResponse.json(
      { error: "Dates invalides. Format attendu : YYYY-MM-DD" },
      { status: 400 },
    );
  }

  if (checkOut <= checkIn) {
    return NextResponse.json(
      { error: "La date de départ doit être après la date d'arrivée" },
      { status: 400 },
    );
  }

  if (isStayTooLong(checkIn, checkOut)) {
    return NextResponse.json({ error: STAY_TOO_LONG_MESSAGE }, { status: 400 });
  }

  const rawGuests = searchParams.get("guests");
  const guests = rawGuests === null ? 1 : Number(rawGuests);
  if (!Number.isInteger(guests) || guests < 1 || guests > 50) {
    return NextResponse.json({ error: "Nombre de voyageurs invalide (1 à 50)" }, { status: 400 });
  }

  const availableRooms = (await getAvailableRooms(tenantId, checkIn, checkOut)).filter(
    (room) => room.capacity >= guests,
  );

  // Ajouter le prix minimum par chambre (pour "à partir de X€/nuit")
  const minPrices = await getMinPricesPerNight(availableRooms, tenantId);
  const roomsWithMinPrice =
    // Champs publics seulement : le message d'email (codes d'accès…) ne doit jamais sortir.
    availableRooms.map((room) => ({
      id: room.id,
      name: room.name,
      slug: room.slug,
      description: room.description,
      pricePerNight: room.pricePerNight,
      capacity: room.capacity,
      photos: room.photos,
      minPricePerNight: minPrices.get(room.id)!,
    }));

  return NextResponse.json({ rooms: roomsWithMinPrice });
}
