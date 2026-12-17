import { stayCopy } from "@/lib/stay-copy";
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

export async function generateMetadata() {
  const tenant = await requireTenant();
  const rooms = await getRoomsPublic(tenant.id);
  const copy = stayCopy(tenant, rooms);
  return tenantMetadata(tenant, {
    empty: !rooms.length,
    title: `${copy.heading}${copy.where} — ${tenant.name}`,
    description: metaDescription(`${copy.heading} chez ${tenant.name}${copy.where}.${copy.capacity} Comparez les couchages, les photos et les tarifs pour vos dates.`),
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
        {copy.alma && <p className="s-prose">À 15 minutes en voiture du Puy du Fou, choisissez votre logement selon les couchages et l’étage. Les draps et les serviettes sont en option. Pour plusieurs logements, <Link href="/#dates">recherchez les dates du groupe</Link>.</p>}
        {rooms.length === 0 ? (
          <p className="s-prose">Les chambres seront bientôt présentées ici.</p>
        ) : (
          <ol className="s-room-index">
            {rooms.map((room, i) => {
              const photo = sortedPhotos(room.photos)[0];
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
                      <Link href={`/chambres/${room.slug}`}>{room.name}</Link>
                    </h2>
                    <p className="s-room-meta">{room.capacity} pers.</p>
                    {room.description && <p className="s-prose s-clamp">{room.description}</p>}
                    <div className="s-room-card-foot">
                      <RoomPrice room={room} />
                      <Link href={`/reserver/${room.id}`} className="s-btn">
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
