import type { Metadata } from "next";
import { tenantIcons } from "@/lib/seo";
import { notFound } from "next/navigation";
import PublicLayout from "@/components/public/PublicLayout";
import BookingForm from "@/components/public/BookingForm";
import { Breadcrumb } from "@/components/public/Site";
import { requireTenant, type TenantConfig } from "@/lib/tenant-context";
import { cap, vocabulary } from "@/lib/vocabulary";
import { getRoomByIdPublic, getRoomsPublic } from "@/lib/queries/public";
import { getExtrasByTenant } from "@/lib/queries/extras";
import { getFeesByTenant } from "@/lib/queries/fees";
import { matchesRoom } from "@/lib/extras";
import { isDemoTenant, isPreviewSlug } from "@/lib/demo";
import { paymentTerms } from "@/lib/legal-documents";

// Tunnel de réservation : rien à indexer.
export async function generateMetadata(): Promise<Metadata> {
  const icons = tenantIcons(((await requireTenant()).config ?? {}) as TenantConfig);
  return { robots: { index: false, follow: false }, ...(icons ? { icons } : {}) };
}

export default async function ReserverPage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const { roomId } = await params;
  const tenant = await requireTenant();
  const [room, extras, fees, demo, allRooms] = await Promise.all([
    getRoomByIdPublic(tenant.id, roomId),
    getExtrasByTenant(tenant.id, { activeOnly: true }),
    getFeesByTenant(tenant.id, { activeOnly: true }),
    isDemoTenant(tenant.id),
    getRoomsPublic(tenant.id),
  ]);

  if (!room) {
    notFound();
  }
  const config = (tenant.config ?? {}) as TenantConfig;
  const { unit } = vocabulary(config, allRooms.map((r) => r.name));

  return (
    <PublicLayout>
      <div className="s-page">
        <Breadcrumb
          items={[
            { href: "/", label: "Accueil" },
            { href: "/chambres", label: cap(unit.many) },
            { href: `/chambres/${room.slug}`, label: room.name },
            { label: "Réserver" },
          ]}
        />
        <h1 className="s-h1">Réserver {room.name}</h1>
        <BookingForm
          room={{
            id: room.id,
            name: room.name,
            pricePerNight: room.pricePerNight,
            capacity: room.capacity,
            beds: room.beds,
            photos: room.photos,
          }}
          extras={extras.filter((x) => matchesRoom(x, room.id))}
          fees={fees.filter((f) => matchesRoom(f, room.id))}
          touristTax={config.touristTax}
          host={{
            phone: config.phone,
            checkInTime: config.checkInTime,
            checkOutTime: config.checkOutTime,
            terms: paymentTerms(tenant),
          }}
          demo={demo && !isPreviewSlug(tenant.slug)}
        />
      </div>
    </PublicLayout>
  );
}
