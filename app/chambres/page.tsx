import AlmaGuide from "@/components/public/AlmaGuide";
import { almaBeds, stayCopy, unitName } from "@/lib/stay-copy";
import { metaDescription, tenantBaseUrl } from "@/lib/seo";
import JsonLd from "@/components/public/JsonLd";
import PublicLayout from "@/components/public/PublicLayout";
import { Breadcrumb, RoomPrice, sortedPhotos } from "@/components/public/Site";
import Image from "next/image";
import Link from "next/link";
import { requireTenant } from "@/lib/tenant-context";
import { getRoomsPublic } from "@/lib/queries/public";
import { getMinPricesPerNight } from "@/lib/pricing";
import { tenantMetadata } from "@/lib/seo";
import { g } from "@/lib/vocabulary";

export async function generateMetadata() {
  const tenant = await requireTenant();
  const rooms = await getRoomsPublic(tenant.id);
  const copy = stayCopy(tenant, rooms);
  return tenantMetadata(tenant, {
    empty: !rooms.length,
    title: copy.alma ? "Studios et appartements en famille près du Puy du Fou | Appart Alma" : `${copy.heading}${copy.where} — ${tenant.name}`,
    description: copy.alma
      ? "Comparez les couchages et les étages à Saint-Laurent-sur-Sèvre, à 15 min du Puy du Fou. Vérifiez le tarif d’un ou plusieurs logements pour vos dates."
      : metaDescription(`${copy.heading} chez ${tenant.name}${copy.where}.${copy.capacity} Comparez les couchages, les photos et les tarifs pour vos dates.`),
    path: "/chambres",
    image: sortedPhotos(rooms[0]?.photos)[0]?.url,
  });
}

export default async function ChambresPage() {
  const tenant = await requireTenant();
  const rawRooms = await getRoomsPublic(tenant.id);
  const minPrices = await getMinPricesPerNight(rawRooms, tenant.id);
  const rooms = rawRooms.map((room) => ({ ...room, minPrice: minPrices.get(room.id)! }));

  const copy = stayCopy(tenant, rooms);
  const base = await tenantBaseUrl(tenant);
  return (
    <PublicLayout>
      {rooms.length > 0 && <JsonLd data={{
        "@context": "https://schema.org", "@type": "ItemList", name: copy.heading,
        itemListElement: rooms.map((room, i) => ({
          "@type": "ListItem", position: i + 1, name: room.name, url: `${base}/chambres/${room.slug}`,
        })),
      }} />}
      <div className="s-page">
        <Breadcrumb items={[{ href: "/", label: "Accueil" }, { label: copy.kind }]} />
        <h1 className="s-h1">{copy.heading}{copy.where}</h1>
        {copy.alma && rooms.length > 0 && <AlmaGuide rooms={rooms} unit={copy.vocab.unit} />}
        {rooms.length === 0 ? (
          <p className="s-prose">Les {copy.vocab.unit.many} seront bientôt {g(copy.vocab.unit, "présentés", "présentées")} ici.</p>
        ) : (
          <ol className="s-room-index">
            {rooms.map((room, i) => {
              const photo = sortedPhotos(room.photos)[0];
              const summary = copy.alma ? almaBeds(room.description)?.text : null;
              return (
                <li key={room.id} className={`s-room-card${photo ? " has-photo" : ""}`}>
                  {photo && (
                    <div className="s-room-card-photo">
                      <Image src={photo.url} alt={room.name} fill sizes="(max-width: 700px) 100vw, 40vw" />
                    </div>
                  )}
                  <div className="s-room-card-body">
                    <p className="s-room-num" aria-hidden="true">
                      <small>N°</small>
                      {i + 1}
                    </p>
                    <h2 className="s-h2">
                      <Link href={`/chambres/${room.slug}`}>{copy.alma ? unitName(room.name) : room.name}</Link>
                    </h2>
                    <p className="s-room-meta">{room.capacity} pers.</p>
                    {room.description && <p className="s-prose s-clamp">{summary ?? room.description}</p>}
                    <div className="s-room-card-foot">
                      <RoomPrice room={room} />
                      <Link href={`/reserver/${room.id}`} className="s-btn" data-cta="start_booking" data-placement="unit_list">
                        Réserver
                      </Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </PublicLayout>
  );
}
