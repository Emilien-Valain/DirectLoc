import { and, eq, notInArray, sql } from "drizzle-orm";
import { captureServer } from "@/lib/analytics";
import { db } from "@/lib/db";
import { icalSources, icalBlocks } from "@/db/schema";
import { lookup } from "node:dns/promises";
import { BlockList } from "node:net";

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
async function syncSource(source: {
  id: string;
  tenantId: string;
  roomId: string;
  url: string;
}) {
  // Import dynamique pour éviter le bundling statique (BigInt incompatible avec Turbopack)
  // Hors Next (tsx, sondes de test), l'interop CJS ne range l'API que sous `default`.
  const ical = await import("node-ical").then((m) => (m.sync ? m : (m as unknown as { default: typeof m }).default));

  // Fetch avec timeout de 15 secondes pour éviter le DOS
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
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

  // Mettre à jour le timestamp de dernière sync
  await db
    .update(icalSources)
    .set({ lastSyncAt: new Date() })
    .where(eq(icalSources.id, source.id));
}

/** Catégorie d'échec pour PostHog : jamais l'URL ni le message brut. */
function icalErrorCategory(err: unknown): string {
  const msg = err instanceof Error ? err.message : "";
  if (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError")) return "timeout";
  if (/^HTTP \d+/.test(msg)) return "http_error";
  if (/VCALENDAR/.test(msg)) return "not_ical";
  if (/trop gros/i.test(msg)) return "too_large";
  if (/interne refusé|redirection/i.test(msg)) return "blocked_url";
  if (err instanceof TypeError) return "network";
  return "other";
}

/**
 * Lance la synchronisation des sources iCal actives d'un tenant, ou de tous
 * les tenants sans `tenantId` (cron).
 */
export async function syncIcalSources(tenantId?: string) {
  const sources = await db.query.icalSources.findMany({
    where: tenantId
      ? and(eq(icalSources.tenantId, tenantId), eq(icalSources.active, true))
      : eq(icalSources.active, true),
  });

  const results = { synced: 0, errors: 0 };

  for (const source of sources) {
    try {
      await syncSource(source);
      results.synced++;
    } catch (err) {
      results.errors++;
      captureServer("ical_sync_failed", { tenant_id: source.tenantId, error_category: icalErrorCategory(err) });
      console.error(`[iCal sync] Échec source ${source.id} (${source.name}):`, err);
    }
  }

  console.log(
    `[iCal sync] Terminé: ${results.synced} sources synchronisées, ${results.errors} erreurs`,
  );

  return results;
}
