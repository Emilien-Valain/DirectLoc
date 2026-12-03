import { type NextRequest, NextResponse } from "next/server";
import { getAvailableRooms } from "@/lib/availability";
import { getStayPrices } from "@/lib/pricing";
import { grandTotal } from "@/lib/extras";
import { getFeesByTenant, getTouristTax } from "@/lib/queries/fees";
import { stayCharges } from "@/lib/stay-charges";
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

  const children = Number(searchParams.get("children") ?? "0");
  if (!Number.isInteger(children) || children < 0 || children >= guests) {
    return NextResponse.json({ error: "Répartition des voyageurs invalide" }, { status: 400 });
  }

  const [rooms, fees, tax] = await Promise.all([
    getAvailableRooms(tenantId, checkIn, checkOut),
    getFeesByTenant(tenantId, { activeOnly: true }),
    getTouristTax(tenantId),
  ]);
  const available = rooms.filter((room) => room.capacity >= guests);
  const prices = await getStayPrices(available, tenantId, checkIn, checkOut);
  return NextResponse.json({
    rooms: available.map((room) => {
      const price = prices.get(room.id)!;
      const charges = stayCharges(room.id, price.nights.map((night) => night.price), guests, children, fees, tax);
      return {
        id: room.id, name: room.name, slug: room.slug, description: room.description,
        pricePerNight: room.pricePerNight, capacity: room.capacity, photos: room.photos,
        minPricePerNight: price.minPricePerNight,
        stayTotal: grandTotal(price.totalPrice, charges),
      };
    }),
  });
}
