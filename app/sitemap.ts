import { PUY_DU_FOU_PATH, stayCopy } from "@/lib/stay-copy";
import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { eq, and } from "drizzle-orm";
import { db } from "@/lib/db";
import { tenants, rooms } from "@/db/schema";
import { GUIDES } from "@/app/vitrine/site";

type Photo = { id: string; filename: string; url: string; position: number };

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const headersList = await headers();
  const tenantId = headersList.get("x-tenant-id");

  if (!tenantId) {
    // Site vitrine : l'accueil et les pages éditoriales.
    const host = (headersList.get("host") ?? "").split(":")[0];
    const marketing = process.env.MARKETING_HOST;
    if (!marketing || (host !== marketing && host !== `www.${marketing}`)) return [];
    const proto = headersList.get("x-forwarded-proto") ?? "https";
    const base = `${proto}://${headersList.get("host")}`;
    return [
      { url: base, changeFrequency: "monthly", priority: 1 },
      ...GUIDES.map((g) => ({ url: `${base}${g.path}`, lastModified: g.updated, changeFrequency: "monthly" as const, priority: 0.7 })),
    ];
  }

  const tenant = await db.query.tenants.findFirst({
    where: eq(tenants.id, tenantId),
  });

  if (!tenant) return [];

  const host = tenant.domain ?? headersList.get("host");
  const proto = headersList.get("x-forwarded-proto") ?? "https";
  const baseUrl = `${tenant.domain ? "https" : proto}://${host}`;

  const activeRooms = await db.query.rooms.findMany({
    where: and(eq(rooms.tenantId, tenantId), eq(rooms.active, true)),
    orderBy: (rooms, { asc }) => [asc(rooms.createdAt)],
  });

  if (!activeRooms.length) return [];

  const entries: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${baseUrl}/chambres`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
  ];

  if (stayCopy(tenant, []).alma) {
    entries.push({ url: `${baseUrl}${PUY_DU_FOU_PATH}`, changeFrequency: "monthly", priority: 0.8 });
  }

  for (const room of activeRooms) {
    const photos = (room.photos as Photo[]) ?? [];
    const images = photos
      .sort((a, b) => a.position - b.position)
      .map((p) => `${baseUrl}${p.url}`);

    entries.push({
      url: `${baseUrl}/chambres/${room.slug}`,
      changeFrequency: "weekly",
      priority: 0.6,
      ...(images.length > 0 ? { images } : {}),
    });
  }

  return entries;
}
