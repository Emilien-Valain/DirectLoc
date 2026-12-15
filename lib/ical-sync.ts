import { and, asc, eq, gt, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { captureServer } from "@/lib/analytics";
import { db } from "@/lib/db";
import { bookings, icalSources, icalBlocks, rooms, tenants } from "@/db/schema";
import { isDemoTenant } from "@/lib/demo";
import { withoutAirbnbEchoes } from "@/lib/ical-conflicts";
import { sendIcalConflictAlert, sendIcalSyncBrokenAlert } from "@/lib/email";
import { brokenSince, sourcesToAlert } from "@/lib/ical-alerts";
import { tenantAdminEmails } from "@/lib/refund-sync";
import type { TenantConfig } from "@/lib/tenant-context";
import { lookup } from "node:dns/promises";
import { BlockList } from "node:net";
import { reportError } from "@/lib/error-reporting";

// Anti-SSRF : plages internes interdites (les formes IPv4-mappées ::ffff:x sont couvertes par BlockList).
const privateRanges = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16],
] as const) privateRanges.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10]] as const)
  privateRanges.addSubnet(net, bits, "ipv6");

export function isPrivateAddress(address: string, family: 4 | 6): boolean {
  return privateRanges.check(address, family === 4 ? "ipv4" : "ipv6");
}

/**
 * Refuse une URL dont l'hôte résout (DNS au moment du fetch) vers le réseau interne :
 * le filtre du schéma ne voit que le texte (169.254.x, noms Docker, *.nip.io…).
 * ICAL_ALLOW_PRIVATE=1 n'est posé que par Playwright : il exempte le seul nom `localhost`
 * (flux de test servis en local), pas les IP internes écrites en clair.
 * shortcut: DNS rebinding possible entre ce lookup et la connexion de fetch — épingler l'IP via un dispatcher undici si besoin.
 */
async function assertPublicHost(url: string) {
  const hostname = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (process.env.ICAL_ALLOW_PRIVATE === "1" && hostname === "localhost") return;
  const addresses = await lookup(hostname, { all: true });
  if (addresses.some((a) => isPrivateAddress(a.address, a.family as 4 | 6))) {
    throw new Error(`Hôte iCal interne refusé : ${hostname}`);
  }
}

const MAX_REDIRECTS = 3;
// Un flux Airbnb/Booking fait quelques Ko : au-delà, c'est un abus (l'admin démo est public) et on coupe.
const MAX_ICS_BYTES = 2 * 1024 * 1024;
// notInArray plafonne à 65 535 paramètres Postgres.
const MAX_ICS_EVENTS = 5000;
const ICAL_INSERT_BATCH = 500;

/** Corps texte, au plus `max` octets : au-delà, la connexion est coupée et une erreur levée. */
async function readCapped(res: Response, max: number, controller: AbortController): Promise<string> {
  const len = Number(res.headers.get("content-length"));
  if (len > max) { controller.abort(); throw new Error("Calendrier trop gros"); }
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { controller.abort(); throw new Error("Calendrier trop gros"); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf-8");
}

/**
 * Synchronise une source iCal : fetch l'URL, parse les événements,
 * upsert dans ical_blocks, supprime les événements disparus.
 */
async function syncSource(
  source: { id: string; tenantId: string; roomId: string; url: string; name: string; lastError: string | null },
  timeoutMs = 15_000,
) {
  // Import dynamique pour éviter le bundling statique (BigInt incompatible avec Turbopack)
  // Hors Next (tsx, sondes de test), l'interop CJS ne range l'API que sous `default`.
  const ical = await import("node-ical").then((m) => (m.sync ? m : (m as unknown as { default: typeof m }).default));

  // Fetch borné dans le temps (15 s par défaut, 5 s juste avant un paiement) pour éviter le DOS
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let icsText: string;
  try {
    // Redirections suivies à la main (http→https, airbnb.fr→.com…) : chaque saut
    // repasse le contrôle d'hôte, sinon un 302 public mènerait au réseau interne.
    let url = source.url;
    let res: Response;
    for (let hop = 0; ; hop++) {
      await assertPublicHost(url);
      res = await fetch(url, { signal: controller.signal, redirect: "manual" });
      const location = res.headers.get("location");
      if (res.status < 300 || res.status >= 400 || !location) break;
      if (hop === MAX_REDIRECTS) throw new Error("Trop de redirections");
      url = new URL(location, url).toString();
      if (!/^https?:$/.test(new URL(url).protocol)) throw new Error("Redirection non HTTP refusée");
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    icsText = await readCapped(res, MAX_ICS_BYTES, controller);
  } finally {
    clearTimeout(timeout);
  }

  // Une page d'erreur HTML servie en 200 se parse en « zéro événement » : on
  // effacerait alors tous les blocs de la source et la chambre paraîtrait libre.
  if (!icsText.includes("BEGIN:VCALENDAR")) {
    throw new Error("Réponse sans calendrier iCal (BEGIN:VCALENDAR absent)");
  }

  const events = ical.sync.parseICS(icsText);

  const vevents: import("node-ical").VEvent[] = [];
  for (const e of Object.values(events)) {
    if (e && e.type === "VEVENT") vevents.push(e as import("node-ical").VEvent);
  }

  if (vevents.length > MAX_ICS_EVENTS) throw new Error("Calendrier trop gros");

  // Un flux soudain vide alors que des séjours à venir étaient bloqués ressemble plus à une panne
  // de la plateforme qu'à une annulation générale : on n'efface qu'au deuxième flux vide d'affilée.
  if (vevents.length === 0 && source.lastError !== "empty_suspect") {
    const [future] = await db
      .select({ id: icalBlocks.id })
      .from(icalBlocks)
      .where(and(eq(icalBlocks.sourceId, source.id), gt(icalBlocks.end, new Date())))
      .limit(1);
    if (future) throw new Error("Calendrier vide suspect");
  }

  /** Extrait la valeur string d'un ParameterValue node-ical */
  function paramStr(val: unknown): string {
    if (typeof val === "string") return val;
    if (val && typeof val === "object" && "val" in val) return String((val as { val: unknown }).val);
    return "";
  }

  // Un même uid deux fois dans un lot ferait échouer ON CONFLICT (« cannot affect row a second time ») :
  // la dernière occurrence gagne, comme avec les upserts séquentiels d'avant.
  const rows = new Map<string, typeof icalBlocks.$inferInsert>();
  for (const event of vevents) {
    const uid = event.uid;
    const start = event.start ? new Date(String(event.start)) : null;
    const end = event.end ? new Date(String(event.end)) : null;
    if (!uid || !start || !end) continue;
    rows.set(uid, {
      tenantId: source.tenantId,
      roomId: source.roomId,
      sourceId: source.id,
      uid,
      summary: paramStr(event.summary) || "Bloqué",
      start,
      end,
    });
  }

  // Upsert par lots : 500 lignes × 7 colonnes reste très loin des 65 535 paramètres Postgres.
  const batch = [...rows.values()];
  for (let i = 0; i < batch.length; i += ICAL_INSERT_BATCH) {
    await db
      .insert(icalBlocks)
      .values(batch.slice(i, i + ICAL_INSERT_BATCH))
      .onConflictDoUpdate({
        target: [icalBlocks.sourceId, icalBlocks.uid],
        set: {
          summary: sql`excluded.summary`,
          start: sql`excluded.start`,
          end: sql`excluded.end`,
        },
      });
  }

  // Supprimer les événements qui ont disparu de la source (annulations)
  const remoteUids = vevents
    .map((e) => e.uid)
    .filter((uid): uid is string => typeof uid === "string");

  if (remoteUids.length > 0) {
    await db
      .delete(icalBlocks)
      .where(
        and(
          eq(icalBlocks.sourceId, source.id),
          notInArray(icalBlocks.uid, remoteUids),
        ),
      );
  } else {
    // Source vide → supprimer tous les blocs de cette source
    await db
      .delete(icalBlocks)
      .where(eq(icalBlocks.sourceId, source.id));
  }

  await alertConflicts(source);

  await db
    .update(icalSources)
    .set({ lastSyncAt: new Date(), lastError: null, failureCount: 0, alertedAt: null })
    .where(eq(icalSources.id, source.id));
}

/** Lien de l'admin de l'hôtel : son domaine, sinon l'URL de l'app (dev, tests). */
function adminOrigin(domain: string | null) {
  return domain ? `https://${domain}` : (process.env.BETTER_AUTH_URL ?? "");
}

async function tenantMail(tenantId: string) {
  const [t] = await db
    .select({ name: tenants.name, config: tenants.config, domain: tenants.domain })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  return { hotelName: t?.name ?? "", config: (t?.config ?? {}) as TenantConfig, origin: adminOrigin(t?.domain ?? null) };
}

/**
 * Double réservation : un bloc à venir de cette source chevauche une réservation directe
 * (pending/confirmed) de la même chambre. Un email par couple (bloc, réservation), une seule fois.
 * Un bloc Airbnb qui n'est que l'écho de nos propres fermetures est ignoré (cf. ical-conflicts).
 */
async function alertConflicts(source: { id: string; tenantId: string; roomId: string; name: string }) {
  const rows = await db
    .select({
      blockId: icalBlocks.id,
      roomId: icalBlocks.roomId,
      tenantId: icalBlocks.tenantId,
      sourceId: icalBlocks.sourceId,
      alertedBookingId: icalBlocks.alertedBookingId,
      summary: icalBlocks.summary,
      start: icalBlocks.start,
      end: icalBlocks.end,
      bookingId: bookings.id,
      guestName: bookings.guestName,
      checkIn: bookings.checkIn,
      checkOut: bookings.checkOut,
      roomName: rooms.name,
    })
    .from(icalBlocks)
    .innerJoin(
      bookings,
      and(
        eq(bookings.roomId, icalBlocks.roomId),
        eq(bookings.tenantId, icalBlocks.tenantId),
        inArray(bookings.status, ["pending", "confirmed"]),
        lt(bookings.checkIn, icalBlocks.end),
        gt(bookings.checkOut, icalBlocks.start),
      ),
    )
    .innerJoin(rooms, eq(rooms.id, icalBlocks.roomId))
    .where(and(eq(icalBlocks.sourceId, source.id), gt(icalBlocks.end, new Date())))
    .orderBy(asc(bookings.checkIn), asc(bookings.id))
    .then(withoutAirbnbEchoes);
  // Une seule réservation retenue par bloc (la première) : sinon un bloc sur deux réservations
  // alternerait entre elles et renverrait un email à chaque synchro. Le bandeau les montre toutes.
  const first = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!first.has(r.blockId)) first.set(r.blockId, r);
  const conflicts = [...first.values()].filter((c) => c.alertedBookingId !== c.bookingId);
  if (conflicts.length === 0) return;

  try {
    const [admins, mail] = await Promise.all([tenantAdminEmails(source.tenantId), tenantMail(source.tenantId)]);
    for (const c of conflicts) {
      for (const adminEmail of admins) {
        await sendIcalConflictAlert({
          tenantId: source.tenantId,
          adminEmail,
          hotelName: mail.hotelName,
          config: mail.config,
          roomName: c.roomName,
          sourceName: source.name,
          summary: c.summary,
          blockStart: c.start,
          blockEnd: c.end,
          guestName: c.guestName,
          checkIn: c.checkIn,
          checkOut: c.checkOut,
          bookingUrl: `${mail.origin}/admin/reservations/${c.bookingId}`,
        });
      }
    }
  } catch (e) {
    // L'email est un plus : la synchro (et le bandeau du tableau de bord) ne doivent pas en dépendre.
    console.error("[iCal sync] Échec de l'alerte double réservation:", e);
    reportError(e, "email.alerte_double_reservation");
  }
  for (const c of conflicts) {
    await db.update(icalBlocks).set({ alertedBookingId: c.bookingId }).where(eq(icalBlocks.id, c.blockId));
  }
}

/** Échec d'une synchro : compté et catégorisé ; l'email part plus tard (cf. alertBrokenSources). */
async function recordFailure(source: { id: string }, category: string) {
  await db
    .update(icalSources)
    .set({ failureCount: sql`${icalSources.failureCount} + 1`, lastError: category })
    .where(eq(icalSources.id, source.id));
}

/**
 * Email « synchro en panne » : sources en échec depuis plus de 2 h, un email par établissement
 * listant toutes ses sources concernées, au plus un par heure (règles dans lib/ical-alerts).
 * `now` : horloge injectable pour les tests.
 */
export async function alertBrokenSources(tenantId?: string, now = new Date()) {
  const candidates = await db
    .select({
      id: icalSources.id,
      tenantId: icalSources.tenantId,
      active: icalSources.active,
      failureCount: icalSources.failureCount,
      lastSyncAt: icalSources.lastSyncAt,
      createdAt: icalSources.createdAt,
      alertedAt: icalSources.alertedAt,
    })
    .from(icalSources)
    .where(tenantId ? eq(icalSources.tenantId, tenantId) : undefined);

  for (const [tenant, ids] of sourcesToAlert(candidates, now)) {
    // Réserver avant d'envoyer : deux synchros simultanées n'envoient pas deux fois.
    const claimed = await db
      .update(icalSources)
      .set({ alertedAt: now })
      .where(and(inArray(icalSources.id, ids), isNull(icalSources.alertedAt)))
      .returning({ id: icalSources.id });
    if (claimed.length === 0) continue;

    const rows = await db
      .select({
        sourceName: icalSources.name,
        roomName: rooms.name,
        category: icalSources.lastError,
        lastSyncAt: icalSources.lastSyncAt,
        createdAt: icalSources.createdAt,
      })
      .from(icalSources)
      .innerJoin(rooms, eq(rooms.id, icalSources.roomId))
      .where(inArray(icalSources.id, claimed.map((c) => c.id)))
      .orderBy(asc(rooms.name), asc(icalSources.name));

    try {
      const [admins, mail] = await Promise.all([tenantAdminEmails(tenant), tenantMail(tenant)]);
      for (const adminEmail of admins) {
        await sendIcalSyncBrokenAlert({
          tenantId: tenant,
          adminEmail,
          hotelName: mail.hotelName,
          config: mail.config,
          sources: rows.map((r) => ({
            sourceName: r.sourceName,
            roomName: r.roomName,
            category: r.category ?? "other",
            brokenSince: brokenSince(r),
          })),
          settingsUrl: `${mail.origin}/admin/parametres?tab=calendriers`,
        });
      }
    } catch (e) {
      console.error("[iCal sync] Échec de l'alerte synchro en panne:", e);
      reportError(e, "email.alerte_synchro_panne");
    }
  }
}

/** Catégorie d'échec (PostHog, `ical_sources.last_error`) : jamais l'URL ni le message brut. */
export function icalErrorCategory(err: unknown): string {
  const msg = err instanceof Error ? err.message : "";
  if (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError")) return "timeout";
  if (/^HTTP \d+/.test(msg)) return "http_error";
  if (/VCALENDAR/.test(msg)) return "not_ical";
  if (/trop gros/i.test(msg)) return "too_large";
  if (/vide suspect/.test(msg)) return "empty_suspect";
  if (/interne refusé|redirection/i.test(msg)) return "blocked_url";
  if (err instanceof TypeError) return "network";
  return "other";
}

/**
 * Lance la synchronisation des sources iCal actives d'un tenant, ou de tous
 * les tenants sans `tenantId` (cron). `roomId` restreint à une chambre ;
 * `minAgeMs` saute les sources synchronisées il y a moins longtemps.
 */
export async function syncIcalSources(
  tenantId?: string,
  opts: { roomId?: string; timeoutMs?: number; minAgeMs?: number } = {},
) {
  const sources = await db.query.icalSources.findMany({
    where: and(
      eq(icalSources.active, true),
      tenantId ? eq(icalSources.tenantId, tenantId) : undefined,
      opts.roomId ? eq(icalSources.roomId, opts.roomId) : undefined,
      // Le trafic de paiement ne doit pas marteler Airbnb/Booking : une synchro récente suffit.
      opts.minAgeMs
        ? or(isNull(icalSources.lastSyncAt), lt(icalSources.lastSyncAt, new Date(Date.now() - opts.minAgeMs)))
        : undefined,
      // Source en échec : seul le cron la retente (pas 5 s de plus par vente, pas d'alerte ni de 2e flux vide en rafale).
      opts.minAgeMs ? eq(icalSources.failureCount, 0) : undefined,
    ),
  });

  const results = { synced: 0, errors: 0 };

  for (const source of sources) {
    try {
      await syncSource(source, opts.timeoutMs);
      results.synced++;
    } catch (err) {
      results.errors++;
      const category = icalErrorCategory(err);
      captureServer("ical_sync_failed", { tenant_id: source.tenantId, error_category: category });
      console.error(`[iCal sync] Échec source ${source.id} (${source.name}):`, err);
      // Pannes attendues (plateforme, lien) : comptées par ical_sync_failed ; seul l'imprévu est un bug.
      if (category === "other") reportError(err, "ical.synchro_source", { tenantId: source.tenantId });
      await recordFailure(source, category).catch((e) => console.error("[iCal sync] Échec de l'enregistrement de la panne:", e));
    }
  }

  // Pas dans le parcours de paiement (minAgeMs) : le cron s'en charge, la vente n'attend pas un email.
  if (!opts.minAgeMs) await alertBrokenSources(tenantId).catch((e) => console.error("[iCal sync] Échec du contrôle des pannes:", e));

  console.log(
    `[iCal sync] Terminé: ${results.synced} sources synchronisées, ${results.errors} erreurs`,
  );

  return results;
}

/**
 * Juste avant une vente directe : relit les calendriers des chambres demandées pour que le
 * contrôle de disponibilité voie une réservation Airbnb/Booking toute fraîche. Ne bloque jamais
 * la vente (plateforme lente ou en panne = on vend sur les blocs déjà connus).
 */
export async function syncBeforeSale(tenantId: string, roomIds: string[]) {
  try {
    if (await isDemoTenant(tenantId)) return; // synchro désactivée en démo
    await Promise.all(roomIds.map((roomId) => syncIcalSources(tenantId, { roomId, timeoutMs: 5000, minAgeMs: 60_000 })));
  } catch (e) {
    console.error("[iCal sync] Synchro avant paiement impossible:", e);
    reportError(e, "ical.synchro_avant_paiement");
  }
}
