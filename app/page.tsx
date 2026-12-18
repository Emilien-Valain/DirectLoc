import { stayCopy } from "@/lib/stay-copy";
import PublicLayout, { hasLocation } from "@/components/public/PublicLayout";
import { HomeHero, HomeStory, HomeStats, HomeGallery, HomeLocation } from "@/components/public/Site";
import { requireTenant } from "@/lib/tenant-context";
import { getRoomsPublic } from "@/lib/queries/public";
import { vocabulary } from "@/lib/vocabulary";
import { getMinPricesPerNight } from "@/lib/pricing";
import type { TenantConfig } from "@/lib/tenant-context";
import { lodgingJsonLd, metaDescription, tenantBaseUrl, tenantMetadata } from "@/lib/seo";
import JsonLd from "@/components/public/JsonLd";
import { CarnetHome } from "@/components/public/templates/Carnet";
import { GuideHome } from "@/components/public/templates/Guide";
import { DefilantHome } from "@/components/public/templates/Defilant";
import { PostaleHome } from "@/components/public/templates/Postale";

export async function generateMetadata() {
  const tenant = await requireTenant();
  const config = (tenant.config ?? {}) as TenantConfig;
  const rooms = await getRoomsPublic(tenant.id);
  const copy = stayCopy(tenant, rooms);
  return tenantMetadata(tenant, {
    empty: !rooms.length,
    title: copy.title,
    description: metaDescription(copy.alma ? copy.description : [config.heroSubtitle || config.storyText, copy.description].filter(Boolean).join(' ')),
    path: "/",
    image: config.heroPhoto?.url,
  });
}

export default async function HomePage() {
  const tenant = await requireTenant();
  const config = (tenant.config ?? {}) as TenantConfig;

  const allRooms = await getRoomsPublic(tenant.id);
  const vocab = vocabulary(config, allRooms.map((r) => r.name));
  const featured = allRooms.slice(0, 4);
  const minPrices = await getMinPricesPerNight(featured, tenant.id);
  const featuredRooms = featured.map((room) => ({ ...room, minPrice: minPrices.get(room.id)! }));

  return (
    <PublicLayout>
      <JsonLd data={lodgingJsonLd(tenant, await tenantBaseUrl(tenant))} />
      {config.template === "carnet" ? (
        <CarnetHome
          tenant={tenant}
          config={config}
          rooms={featuredRooms}
          totalRooms={allRooms.length}
          showLocation={hasLocation(config)}
          vocab={vocab}
        />
      ) : config.template === "guide" ? (
        <GuideHome
          tenant={tenant}
          config={config}
          rooms={featuredRooms}
          totalRooms={allRooms.length}
          showLocation={hasLocation(config)}
          vocab={vocab}
        />
      ) : config.template === "defilant" ? (
        <DefilantHome
          tenant={tenant}
          config={config}
          rooms={featuredRooms}
          totalRooms={allRooms.length}
          showLocation={hasLocation(config)}
          vocab={vocab}
        />
      ) : config.template === "postale" ? (
        <PostaleHome
          tenant={tenant}
          config={config}
          rooms={featuredRooms}
          totalRooms={allRooms.length}
          showLocation={hasLocation(config)}
          vocab={vocab}
        />
      ) : (
        <>
          <HomeHero
            tenant={tenant}
            config={config}
            rooms={featuredRooms}
            totalRooms={allRooms.length}
            vocab={vocab}
          />
          <HomeStory config={config} />
          <HomeStats config={config} place={vocab.place} />
          <HomeGallery config={config} place={vocab.place} />
          {hasLocation(config) && <HomeLocation tenant={tenant} config={config} />}
        </>
      )}
    </PublicLayout>
  );
}
