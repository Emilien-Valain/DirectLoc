/**
 * Démos de prospects : un vrai site DirectLoc temporaire, préparé depuis le CRM et relu avant envoi.
 * Tout est supprimé à l'expiration (cron nocturne), à la demande du prospect ou depuis le CRM.
 */
import { randomBytes, randomUUID } from "crypto";
import fs from "fs/promises";
import path from "path";
import { and, asc, eq, like, lt, sql } from "drizzle-orm";
import sharp from "sharp";
import { z } from "zod";
import { db } from "@/lib/db";
import { bookings, dossiers, properties, rooms, tenants, users, userTenants } from "@/db/schema";
import { createCredentialUser } from "@/lib/credential-user";
import { isPreviewSlug, PREVIEW_SLUG_PREFIX, previewUserEmail } from "@/lib/demo";
import { wipeTenantData } from "@/lib/demo-seed";
import { splitName } from "@/lib/guest-name";
import { mergeTenantConfig } from "@/lib/tenant-config";
import { TEMPLATE_NAMES, type TenantConfig } from "@/lib/tenant-context";
import { ensureDir, photoFilePath, photoPublicUrl, roomPhotosDir, tenantPhotoFilePath, tenantPhotoPublicUrl, tenantPhotosDir } from "@/lib/uploads";
import { PLACE_WORDS, UNIT_WORDS } from "@/lib/vocabulary";

export const PREVIEW_DAYS = 30;
export const PREVIEW_MAX_PHOTOS = 10;
const DAY = 86_400_000;
/** Tarif affiché quand le site du prospect n'en donne pas : toujours signalé dans la description. */
const EXAMPLE_PRICE = 90;

const text = (max: number) => z.string().trim().max(max);
export const previewSchema = z
  .object({
    name: text(120).min(1),
    town: text(120),
    address: text(300).optional(),
    phone: text(40).optional(),
    email: z.email().max(254).optional(),
    template: z.enum(TEMPLATE_NAMES),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    placeWord: z.enum(PLACE_WORDS).optional(),
    unitWord: z.enum(UNIT_WORDS).optional(),
    heroSubtitle: text(300).optional(),
    story: text(2000).optional(),
    rooms: z
      .array(
        z
          .object({
            name: text(120).min(1),
            description: text(1500),
            capacity: z.number().int().min(1).max(50),
            price: z.number().min(1).max(10_000).nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();
export type PreviewInput = z.infer<typeof previewSchema>;

const slugOf = (token: string) => PREVIEW_SLUG_PREFIX + token;

export async function findPreview(token: string) {
  const [row] = await db.select().from(tenants).where(eq(tenants.slug, slugOf(token))).limit(1);
  return row ?? null;
}

function roomSlug(name: string, index: number) {
  const base = name.normalize("NFD").replace(/[^\x00-\x7f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${base || "logement"}-${index + 1}`;
}

// [logement, arrivée J+n, départ J+n, canal, voyageur] : de quoi remplir le planning sans le saturer.
const EXAMPLES: [number, number, number, "direct" | "manual", string][] = [
  [0, -9, -6, "direct", "Claire Martin"],
  [0, -1, 2, "direct", "Sophie Bernard"],
  [0, 9, 12, "manual", "Lucas Petit"],
  [1, 3, 6, "direct", "Hugo Leroy"],
  [1, 16, 19, "manual", "Emma Robert"],
  [2, 5, 8, "direct", "Nathan Simon"],
];

/** Crée la démo (sans photos). Renvoie sa date d'expiration, ou null si le jeton est déjà pris. */
export async function createPreview(token: string, input: PreviewInput): Promise<Date | null> {
  const slug = slugOf(token);
  const expires = new Date(Date.now() + PREVIEW_DAYS * DAY);
  const config: TenantConfig = {
    template: input.template,
    heroEyebrow: input.town || undefined,
    heroTitle: input.name,
    heroSubtitle: input.heroSubtitle,
    storyText: input.story,
    primaryColor: input.primaryColor,
    placeWord: input.placeWord,
    unitWord: input.unitWord,
    address: input.address,
    phone: input.phone,
    email: input.email,
    city: input.town || undefined,
  };
  return db.transaction(async (tx) => {
    const [tenant] = await tx
      .insert(tenants)
      .values({ name: input.name, slug, config, demoExpiresAt: expires, invoicingEnabled: false })
      .onConflictDoNothing()
      .returning({ id: tenants.id });
    if (!tenant) return null;
    const tenantId = tenant.id;
    const userId = await createCredentialUser(tx, {
      name: input.name,
      email: previewUserEmail(slug),
      password: randomBytes(32).toString("base64url"),
    });
    await tx.insert(userTenants).values({ userId, tenantId });
    const [property] = await tx.insert(properties).values({ tenantId, name: input.name, address: input.address }).returning({ id: properties.id });

    const now = Date.now();
    const list = await tx
      .insert(rooms)
      .values(
        input.rooms.map((r, i) => ({
          tenantId,
          propertyId: property.id,
          slug: roomSlug(r.name, i),
          name: r.name,
          description: r.price === null ? `${r.description}\n\nTarif affiché à titre d'exemple.`.trim() : r.description,
          pricePerNight: (r.price ?? EXAMPLE_PRICE).toFixed(2),
          capacity: r.capacity,
          createdAt: new Date(now + i), // l'ordre de la fiche est celui du site
        })),
      )
      .returning({ id: rooms.id, price: rooms.pricePerNight, capacity: rooms.capacity });

    const today = new Date();
    const midnight = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    for (const [index, from, to, source, person] of EXAMPLES) {
      const room = list[index];
      if (!room) continue;
      const guestName = `${person} (exemple)`;
      const guest = {
        guestName,
        guestFirstName: splitName(guestName).first,
        guestLastName: splitName(guestName).last,
        guestEmail: "voyageur@example.com",
      };
      const stay = { tenantId, checkIn: new Date(midnight + from * DAY), checkOut: new Date(midnight + to * DAY) };
      const [dossier] = await tx.insert(dossiers).values({ ...stay, ...guest }).returning({ id: dossiers.id });
      await tx.insert(bookings).values({
        ...stay,
        ...guest,
        dossierId: dossier.id,
        roomId: room.id,
        totalPrice: ((to - from) * Number(room.price)).toFixed(2),
        status: to < 0 ? "completed" : "confirmed",
        source,
        guestCount: Math.min(2, room.capacity),
      });
    }
    return expires;
  });
}

export class PreviewPhotoError extends Error {}

/** Ajoute une photo : `room` = rang du logement, sinon la première devient la grande photo et les autres la galerie. */
export async function addPreviewPhoto(tenantId: string, image: Buffer, room: number | null) {
  const optimized = await sharp(image, { limitInputPixels: 60_000_000 })
    .rotate()
    .resize({ width: 1800, height: 1200, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer()
    .catch(() => {
      throw new PreviewPhotoError("Image illisible");
    });
  const id = randomUUID();
  let written: string | null = null;
  try {
    await db.transaction(async (tx) => {
      // Verrou sur la démo : le plafond tient même si deux envois se croisent.
      const [tenant] = await tx.select({ config: tenants.config, slug: tenants.slug }).from(tenants).where(eq(tenants.id, tenantId)).for("update");
      if (!tenant || !isPreviewSlug(tenant.slug)) throw new PreviewPhotoError("Démo introuvable");
      const config = (tenant.config ?? {}) as TenantConfig;
      const list = await tx.select({ id: rooms.id, photos: rooms.photos }).from(rooms).where(eq(rooms.tenantId, tenantId)).orderBy(asc(rooms.createdAt));
      const count = (config.heroPhoto ? 1 : 0) + (config.galleryPhotos?.length ?? 0) + list.reduce((n, r) => n + (r.photos as unknown[]).length, 0);
      if (count >= PREVIEW_MAX_PHOTOS) throw new PreviewPhotoError(`Maximum ${PREVIEW_MAX_PHOTOS} photos`);
      const filename = `${id}.webp`;
      if (room !== null) {
        const target = list[room];
        if (!target) throw new PreviewPhotoError("Logement introuvable");
        const photos = target.photos as unknown[];
        await ensureDir(roomPhotosDir(tenantId, target.id));
        written = photoFilePath(tenantId, target.id, filename);
        await fs.writeFile(written, optimized);
        await tx
          .update(rooms)
          .set({ photos: [...photos, { id, filename, url: photoPublicUrl(tenantId, target.id, filename), position: photos.length }] })
          .where(eq(rooms.id, target.id));
        return;
      }
      await ensureDir(tenantPhotosDir(tenantId));
      written = tenantPhotoFilePath(tenantId, filename);
      await fs.writeFile(written, optimized);
      const photo = { id, filename, url: tenantPhotoPublicUrl(tenantId, filename) };
      const patch: Partial<TenantConfig> = config.heroPhoto ? { galleryPhotos: [...(config.galleryPhotos ?? []), photo] } : { heroPhoto: photo };
      await tx.update(tenants).set({ config: mergeTenantConfig(patch) }).where(eq(tenants.id, tenantId));
    });
  } catch (e) {
    if (written) await fs.rm(written, { force: true });
    throw e;
  }
}

/** Repousse l'expiration à 30 jours à partir de maintenant. */
export async function extendPreview(token: string): Promise<Date | null> {
  const expires = new Date(Date.now() + PREVIEW_DAYS * DAY);
  const [row] = await db
    .update(tenants)
    .set({ demoExpiresAt: expires })
    .where(and(eq(tenants.slug, slugOf(token)), sql`${tenants.demoExpiresAt} is not null`))
    .returning({ id: tenants.id });
  return row ? expires : null;
}

/** Supprime la démo, son compte et ses photos. Refuse tout tenant qui n'est pas une démo de prospect. */
export async function deletePreview(tenantId: string): Promise<boolean> {
  const deleted = await db.transaction(async (tx) => {
    const [tenant] = await tx
      .select({ slug: tenants.slug, expires: tenants.demoExpiresAt })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .for("update");
    // Deux marques exigées : un hôtel signé a perdu les deux, il ne peut plus être effacé d'ici.
    if (!tenant || !isPreviewSlug(tenant.slug) || !tenant.expires) return false;
    await wipeTenantData(tx, tenantId);
    await tx.delete(users).where(eq(users.email, previewUserEmail(tenant.slug)));
    await tx.delete(tenants).where(eq(tenants.id, tenantId));
    return true;
  });
  if (deleted) {
    // path.dirname(roomPhotosDir(t, x)) = dossier de toutes les chambres du tenant.
    for (const dir of [tenantPhotosDir(tenantId), path.dirname(roomPhotosDir(tenantId, "x"))]) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
  return deleted;
}

export async function purgeExpiredPreviews(now = new Date()): Promise<number> {
  const expired = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(and(like(tenants.slug, `${PREVIEW_SLUG_PREFIX}%`), lt(tenants.demoExpiresAt, now)));
  let count = 0;
  for (const { id } of expired) if (await deletePreview(id)) count++;
  return count;
}
