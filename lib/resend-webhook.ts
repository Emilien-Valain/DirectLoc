import { createHmac, timingSafeEqual } from "node:crypto";
import { adminOrigin } from "@/lib/admin-url";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookings, dossiers } from "@/db/schema";
import { tenantAdminEmails } from "@/lib/refund-sync";
import { loadDossierEmailContext } from "@/lib/queries/bookings";
import { fromAddress, sendEmailBouncedAlert } from "@/lib/email";
import { classifyGuestEmail } from "@/lib/email-kinds";
import { isBounceActionable, recordBounce } from "@/lib/email-bounces";

/** Écart toléré entre l'horodatage signé et l'horloge du serveur (anti-rejeu), comme Svix. */
const TOLERANCE_SEC = 5 * 60;

/**
 * Signature Svix des webhooks Resend : HMAC-SHA256 de `${id}.${timestamp}.${corps}`, clé = secret `whsec_…`
 * décodé en base64. L'en-tête `svix-signature` liste une ou plusieurs signatures « v1,<base64> ».
 */
export function verifyResendSignature(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  nowSec = Math.floor(Date.now() / 1000),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!secret || !id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSec - ts) > TOLERANCE_SEC) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signature.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const given = Buffer.from(sig, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export type BouncedEvent = {
  to: string[];
  /** Expéditeur (« Hôtel via DirectLoc <reservations@send.directloc.app> »). */
  from: string;
  subject: string;
  /** Réponse du serveur destinataire (« 550 5.7.1 … »). */
  reason: string;
  /** « Permanent » (adresse morte) ou « Transient » (refus ponctuel, ex. filtre anti-spam). */
  bounceType: string;
};

/** Ne retient que `email.bounced` ; tout autre événement (ou payload malformé) → null. */
export function parseBouncedEvent(payload: unknown): BouncedEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const { type, data } = payload as { type?: unknown; data?: Record<string, unknown> };
  if (type !== "email.bounced" || !data || typeof data !== "object") return null;
  const rawTo = Array.isArray(data.to) ? data.to : typeof data.to === "string" ? [data.to] : [];
  const to = rawTo.filter((t): t is string => typeof t === "string" && t.includes("@")).map((t) => t.trim().toLowerCase());
  if (to.length === 0) return null;
  const bounce = (data.bounce && typeof data.bounce === "object" ? data.bounce : {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  return {
    to,
    from: str(data.from, 320),
    subject: str(data.subject, 300),
    reason: str(bounce.message, 1000),
    bounceType: str(bounce.type, 40),
  };
}

const domainOf = (address: string) => (address.match(/<([^>]+)>/)?.[1] ?? address).split("@")[1]?.trim().toLowerCase() ?? "";

/**
 * Le compte Resend est partagé avec un autre site (Stigey) : chaque webhook reçoit les refus des
 * deux. Seuls comptent les emails partis du domaine d'envoi de DirectLoc. Expéditeur absent → compté.
 */
export function isOwnSender(from: string, ownAddress: string): boolean {
  return !from || domainOf(from) === domainOf(ownAddress);
}

/** Email parti de DirectLoc (domaine de SMTP_FROM) ? */
export const fromAddressIsOwn = (from: string) => isOwnSender(from, fromAddress);

/**
 * Relais vers l'autre site du compte Resend partagé : le plan gratuit n'autorise qu'un webhook, il
 * pointe ici. `RESEND_WEBHOOK_RELAYS` = « domaine=url » séparés par des virgules
 * (ex. `stigey.com=https://stigey.com/api/webhooks/resend`). Renvoie l'URL du domaine expéditeur, ou null.
 */
export function relayTargetFor(from: string, relays: string | undefined): string | null {
  const domain = domainOf(from);
  if (!domain || !relays) return null;
  for (const entry of relays.split(",")) {
    const i = entry.indexOf("=");
    if (i < 0 || entry.slice(0, i).trim().toLowerCase() !== domain) continue;
    try {
      const url = new URL(entry.slice(i + 1).trim());
      return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Transmet l'événement tel quel (corps et en-têtes Svix d'origine) : le site destinataire vérifie la
 * signature avec le même secret. Ne lève jamais : renvoie le statut HTTP, ou null si injoignable.
 */
export async function relayEvent(
  url: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
): Promise<number | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "svix-id": headers.id ?? "",
        "svix-timestamp": headers.timestamp ?? "",
        "svix-signature": headers.signature ?? "",
      },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    return res.status;
  } catch {
    return null;
  }
}

/** Dossiers récents qui ont pu déclencher l'email : le plus récent par tenant, sur 90 jours. */
const LOOKBACK_DAYS = 90;

/**
 * Email refusé : chaque hôte qui a un Dossier récent à cette adresse le voit sur la fiche (table
 * `email_bounces`, une ligne par type d'email) et, si le refus compte encore (`bounceIsActionable`),
 * est prévenu par email (nom, téléphone, séjour, email refusé). Aucun Dossier → l'opérateur de la plateforme
 * (sauf si c'est son adresse qui a rejeté : pas de boucle d'alertes). Renvoie le nombre d'alertes.
 */
export async function handleBouncedEmail(event: BouncedEvent): Promise<number> {
  if (!fromAddressIsOwn(event.from)) return 0;
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
  let sent = 0;
  const kind = classifyGuestEmail(event.subject);
  for (const address of event.to) {
    const rows = await db
      .select({ id: dossiers.id, tenantId: dossiers.tenantId })
      .from(dossiers)
      .where(and(sql`lower(${dossiers.guestEmail}) = ${address}`, gte(dossiers.createdAt, since)))
      .orderBy(desc(dossiers.createdAt));
    const latestByTenant = new Map<string, string>();
    for (const r of rows) if (!latestByTenant.has(r.tenantId)) latestByTenant.set(r.tenantId, r.id);

    for (const [tenantId, dossierId] of latestByTenant) {
      // Bandeau de la fiche Dossier, toujours ; alerte (email + accueil) seulement si le refus compte encore.
      const transient = event.bounceType.toLowerCase() === "transient";
      await recordBounce(tenantId, dossierId, { kind, subject: event.subject, reason: event.reason, transient });
      if (!(await isBounceActionable(tenantId, dossierId, kind))) continue;
      const ids = (
        await db
          .select({ id: bookings.id })
          .from(bookings)
          .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId)))
      ).map((b) => b.id);
      const ctx = await loadDossierEmailContext(ids, tenantId);
      if (!ctx) continue;
      const { guestName, checkIn, checkOut, hotelName, siteDomain } = ctx.emailData;
      for (const adminEmail of await tenantAdminEmails(tenantId)) {
        if (adminEmail.toLowerCase() === address) continue;
        await sendEmailBouncedAlert({
          tenantId,
          adminEmail,
          hotelName,
          admin: adminOrigin(siteDomain),
          dossierId,
          guestName,
          guestEmail: address,
          guestPhone: ctx.guestPhone,
          checkIn,
          checkOut,
          kind,
          subject: event.subject,
          reason: event.reason,
          transient,
        });
        sent++;
      }
    }

    if (latestByTenant.size === 0) {
      const operator = process.env.OPERATOR_EMAIL;
      if (!operator || operator.toLowerCase() === address) {
        console.error(`[resend] email refusé pour ${address} (aucun Dossier, opérateur non prévenu) : ${event.reason}`);
        continue;
      }
      await sendEmailBouncedAlert({
        tenantId: null,
        adminEmail: operator,
        hotelName: "DirectLoc",
        guestName: null,
        guestEmail: address,
        guestPhone: null,
        subject: event.subject,
        reason: event.reason,
        transient: event.bounceType.toLowerCase() === "transient",
      });
      sent++;
    }
  }
  return sent;
}
