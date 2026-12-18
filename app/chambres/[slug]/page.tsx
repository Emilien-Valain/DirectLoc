import { almaBeds, stayCopy, unitName } from "@/lib/stay-copy";
import { parisToday } from "@/lib/date-windows";
import { notFound } from "next/navigation";
import PublicLayout from "@/components/public/PublicLayout";
import RoomGallery from "@/components/public/RoomGallery";
import RoomDates from "@/components/public/RoomDates";
import { Breadcrumb, RoomItem, RoomPrice, sortedPhotos } from "@/components/public/Site";
import { requireTenant, type TenantConfig } from "@/lib/tenant-context";
import { getRoomBySlugPublic, getRoomsPublic } from "@/lib/queries/public";
import { getMinPricesPerNight } from "@/lib/pricing";
import { getFeesByTenant } from "@/lib/queries/fees";
import { matchesRoom } from "@/lib/extras";
import { metaDescription, roomJsonLd, tenantBaseUrl, tenantMetadata } from "@/lib/seo";
import JsonLd from "@/components/public/JsonLd";
import { cap, vocabulary } from "@/lib/vocabulary";
import { CarnetRoom } from "@/components/public/templates/Carnet";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tenant = await requireTenant();
  const room = await getRoomBySlugPublic(tenant.id, slug);
  if (!room) return {};
  const copy = stayCopy(tenant, [room]);
  const label = unitName(room.name);
  const guests = `${room.capacity} personne${room.capacity > 1 ? "s" : ""}`;
  if (copy.alma) {
    const beds = almaBeds(room.description);
    const shortName = label.split(" - ")[0];
    return tenantMetadata(tenant, {
      title: beds
        ? `${shortName} · ${guests} près du Puy du Fou | Appart Alma`
        : `${label} près du Puy du Fou | Appart Alma`,
      description: metaDescription(`${label}${copy.where}. ${beds?.text ?? "À 15 min en voiture du Puy du Fou."} Tarifs et réservation en direct.`),
      path: `/chambres/${room.slug}`,
      image: sortedPhotos(room.photos)[0]?.url,
    });
  }
  return tenantMetadata(tenant, {
    title: copy.where ? `${label} · ${guests}${copy.where} — ${tenant.name}` : `${room.name} — ${tenant.name}`,
    description: metaDescription(copy.where ? `${label}${copy.where}, jusqu'à ${guests}. ${room.description || "Consultez les tarifs et disponibilités en direct."}` : room.description ?? `${room.name}, jusqu'à ${room.capacity} personne${room.capacity > 1 ? "s" : ""}, chez ${tenant.name}. Réservation en direct.`),
    path: `/chambres/${room.slug}`,
    image: sortedPhotos(room.photos)[0]?.url,
  });
}

export default async function ChambreDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tenant = await requireTenant();
  const room = await getRoomBySlugPublic(tenant.id, slug);

  if (!room) {
    notFound();
  }

  const [allRooms, fees] = await Promise.all([
    getRoomsPublic(tenant.id),
    getFeesByTenant(tenant.id, { activeOnly: true }),
  ]);
  // Une seule passe : prix de cette chambre + des autres (« autres chambres »).
  const minPrices = await getMinPricesPerNight(
    allRooms.some((r) => r.id === room.id) ? allRooms : [...allRooms, room],
    tenant.id,
  );
  const minPrice = minPrices.get(room.id)!;
  const withPrice = <T extends { id: string }>(r: T) => ({ ...r, minPrice: minPrices.get(r.id)! });
  const today = parisToday();
  const config = (tenant.config ?? {}) as TenantConfig;
  const { unit } = vocabulary(config, allRooms.map((r) => r.name));
  // Ce que le voyageur doit savoir avant de choisir ses dates, tiré des réglages de l'hôte.
  const facts = [
    ["Capacité", `Jusqu'à ${room.capacity} personne${room.capacity > 1 ? "s" : ""}`],
    config.checkInTime && ["Arrivée", config.checkInTime],
    config.checkOutTime && ["Départ", config.checkOutTime],
  ].filter(Boolean) as [string, string][];
  // « À partir de » = hébergement seul : annoncer ce qui s'y ajoute d'office (ADR-0011).
  const charges = [
    ...fees.filter((f) => f.price > 0 && matchesRoom(f, room.id)).map((f) => f.label.toLocaleLowerCase("fr")),
    ...(config.touristTax ? ["taxe de séjour"] : []),
  ];
  const chargesNote = charges.length
    ? `+ ${charges.length > 1 ? `${charges.slice(0, -1).join(", ")} et ${charges.at(-1)}` : charges[0]}`
    : null;
  const hasPhotos = sortedPhotos(room.photos).length > 0;
  const others = allRooms
    .map((r, index) => ({ ...r, index }))
    .filter((r) => r.id !== room.id)
    .slice(0, 3)
    .map(withPrice);

  const jsonLd = <JsonLd data={roomJsonLd(tenant, await tenantBaseUrl(tenant), room)} />;

  if (config.template === "carnet") {
    const copy = stayCopy(tenant, allRooms);
    const all = allRooms
      .map((r, index) => ({ ...r, index }))
      .filter((r) => r.id !== room.id)
      .map(withPrice);
    // Pour une famille, privilégier les alternatives qui accueillent tout le groupe.
    if (copy.alma) {
      const rank = (capacity: number) => capacity >= room.capacity ? capacity - room.capacity : Infinity;
      all.sort((a, b) => rank(a.capacity) - rank(b.capacity) || b.capacity - a.capacity);
    }
    return (
      <PublicLayout>
        {jsonLd}
        <CarnetRoom
          roomsLabel={copy.heading}
          alma={copy.alma}
          room={{ ...room, minPrice }}
          index={allRooms.findIndex((r) => r.id === room.id)}
          total={allRooms.length}
          minPrice={minPrice}
          facts={facts}
          chargesNote={chargesNote}
          others={all.slice(0, 4)}
          today={today}
        />
      </PublicLayout>
    );
  }

  return (
    <PublicLayout>
      {jsonLd}
      <div className="s-page">
        <Breadcrumb
          items={[
            { href: "/", label: "Accueil" },
            { href: "/chambres", label: cap(unit.many) },
            { label: room.name },
          ]}
        />
        <article className={`s-room-detail${hasPhotos ? " has-photo" : ""}`}>
          {hasPhotos && (
            <div className="s-room-detail-gallery">
              <RoomGallery photos={room.photos} alt={room.name} />
            </div>
          )}
          <div className="s-room-detail-text">
            <h1 className="s-h1">{room.name}</h1>
            <dl className="s-facts s-room-facts" data-testid="room-facts">
              {facts.map(([k, v]) => (
                <div key={k} className="s-fact">
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            {room.description && <p className="s-prose">{room.description}</p>}
          </div>
          <div className="s-room-detail-book">
            <RoomPrice room={{ ...room, minPrice }} />
            {chargesNote && (
              <p className="s-hint" data-testid="room-charges-note">
                {chargesNote}
              </p>
            )}
            <RoomDates roomId={room.id} today={today} />
          </div>
        </article>
        {others.length > 0 && (
          <section className="s-other-rooms" aria-labelledby="autres-chambres">
            <h2 id="autres-chambres" className="s-h3">
              Les autres {unit.many}
            </h2>
            <div className="s-room-list">
              {others.map((r) => (
                <RoomItem key={r.id} room={r} index={r.index} />
              ))}
            </div>
          </section>
        )}
      </div>
    </PublicLayout>
  );
}
