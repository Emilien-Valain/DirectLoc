import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/lib/db";
import { bookings, dossiers, payments, rooms, tenants } from "@/db/schema";
import { openCheckoutDeadline, CHECKOUT_TTL_MINUTES } from "@/lib/checkout-window";
import { requestOrigin } from "@/lib/checkout-lines";
import { acceptedTermsFor } from "@/lib/legal-settings";
import { getStripe } from "@/lib/stripe";
import { isDemoTenant } from "@/lib/demo";
import { reportError } from "@/lib/error-reporting";
import { paymentLinkAmount, paymentLinkState, type PaymentLinkState } from "@/lib/payment-link-state";
import { tenantBaseUrl } from "@/lib/seo";
import { loadDossierEmailContext } from "@/lib/queries/bookings";
import { sendPaymentLinkEmail } from "@/lib/email";
import { captureServer } from "@/lib/analytics";

/**
 * Lien de paiement (« Payment link ») : l'admin envoie au voyageur l'URL `/payer/<token>` d'un
 * Dossier saisi à la main. Le Dossier reste `confirmed` (ADR-0003) : le lien n'annule jamais rien.
 * Chaque clic ouvre une Checkout Stripe neuve au montant du moment, sauf si une Checkout est déjà
 * ouverte (même URL rendue) : jamais deux paiements en cours, et le dernier paiement du Dossier
 * reste celui qui compte (`dossierMoney` lit le plus récent).
 */

/** Metadata posée sur la Checkout : le webhook ne l'annule pas à l'expiration. */
export const PAYMENT_LINK_ORIGIN = "payment_link";

/** Token non devinable (256 bits, base64url) : seul secret du lien. */
const newToken = () => randomBytes(32).toString("base64url");

/** Format d'un token, vérifié avant toute requête (URL forgée → 404). */
export const isPaymentLinkToken = (t: string) => /^[A-Za-z0-9_-]{43}$/.test(t);

/** Token du Dossier du tenant, créé au premier envoi ; null si le Dossier n'est pas à ce tenant. */
export async function ensurePaymentLinkToken(tenantId: string, dossierId: string): Promise<string | null> {
  await db
    .update(dossiers)
    .set({ paymentLinkToken: newToken() })
    .where(and(eq(dossiers.id, dossierId), eq(dossiers.tenantId, tenantId), isNull(dossiers.paymentLinkToken)));
  const [row] = await db
    .select({ token: dossiers.paymentLinkToken })
    .from(dossiers)
    .where(and(eq(dossiers.id, dossierId), eq(dossiers.tenantId, tenantId)));
  return row?.token ?? null;
}

/** Un paiement en ligne a-t-il abouti sur ce Dossier (même remboursé ensuite) ? */
async function hasOnlinePayment(conn: Pick<typeof db, "select">, tenantId: string, dossierId: string) {
  const rows = await conn
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.dossierId, dossierId), eq(payments.tenantId, tenantId), inArray(payments.status, ["paid", "refunded"])))
    .limit(1);
  return rows.length > 0;
}

export async function stripeReady(tenantId: string) {
  const [t] = await db.select({ account: tenants.stripeAccountId }).from(tenants).where(eq(tenants.id, tenantId));
  return !!t?.account || (await isDemoTenant(tenantId));
}

/** État du lien d'un Dossier du tenant (fiche admin) ; null si le Dossier n'est pas à ce tenant. */
export async function dossierPaymentLinkState(tenantId: string, dossierId: string): Promise<PaymentLinkState | null> {
  const rows = await db
    .select({ status: bookings.status, totalPrice: bookings.totalPrice, paidAt: bookings.paidAt })
    .from(bookings)
    .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId)));
  if (rows.length === 0) return null;
  return paymentLinkState({
    bookings: rows,
    paidOnline: await hasOnlinePayment(db, tenantId, dossierId),
    stripeReady: await stripeReady(tenantId),
  });
}

export type PaymentLinkView = {
  state: PaymentLinkState;
  amount: number;
  checkIn: Date;
  checkOut: Date;
  guestName: string;
  guestFirstName: string;
  rooms: { name: string; guests: number; total: string }[];
};

/** Ce que la page `/payer/<token>` affiche ; null si le token n'est pas celui d'un Dossier de CE tenant. */
export async function loadPaymentLink(tenantId: string, token: string): Promise<(PaymentLinkView & { dossierId: string }) | null> {
  if (!isPaymentLinkToken(token)) return null;
  const [dossier] = await db
    .select()
    .from(dossiers)
    .where(and(eq(dossiers.paymentLinkToken, token), eq(dossiers.tenantId, tenantId)));
  if (!dossier) return null;
  const rows = await db
    .select({
      status: bookings.status,
      totalPrice: bookings.totalPrice,
      paidAt: bookings.paidAt,
      guestCount: bookings.guestCount,
      childCount: bookings.childCount,
      roomName: rooms.name,
    })
    .from(bookings)
    .innerJoin(rooms, eq(rooms.id, bookings.roomId))
    .where(and(eq(bookings.dossierId, dossier.id), eq(bookings.tenantId, tenantId)))
    .orderBy(rooms.name);
  const state = paymentLinkState({
    bookings: rows,
    paidOnline: await hasOnlinePayment(db, tenantId, dossier.id),
    stripeReady: await stripeReady(tenantId),
  });
  return {
    dossierId: dossier.id,
    state,
    amount: paymentLinkAmount(rows),
    checkIn: dossier.checkIn,
    checkOut: dossier.checkOut,
    guestName: dossier.guestName,
    guestFirstName: dossier.guestFirstName,
    rooms: rows
      .filter((r) => r.status !== "cancelled")
      .map((r) => ({ name: r.roomName, guests: r.guestCount + (r.childCount ?? 0), total: r.totalPrice })),
  };
}

const formatDate = (d: Date) => d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });

/**
 * Clic sur « Payer » : URL Stripe où envoyer le voyageur, ou l'état qui l'en empêche.
 * Sous verrou du Dossier (`FOR UPDATE`) : deux clics simultanés ne créent jamais deux Checkout.
 * Le montant et les conditions acceptées sont relus à cet instant (PRD décisions 5 et 7).
 */
export async function openPaymentLinkCheckout(
  tenantId: string,
  token: string,
): Promise<{ url: string } | { state: PaymentLinkState | "not_found" | "unavailable" }> {
  if (!isPaymentLinkToken(token)) return { state: "not_found" };
  const demo = await isDemoTenant(tenantId);
  const [tenant] = await db
    .select({ name: tenants.name, stripeAccountId: tenants.stripeAccountId })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  const account = demo ? null : (tenant?.stripeAccountId ?? null);
  const stripe = getStripe({ test: demo });
  const onAccount = account ? { stripeAccount: account } : undefined;
  const origin = await requestOrigin();

  try {
    return await db.transaction(async (tx) => {
      const [dossier] = await tx
        .select()
        .from(dossiers)
        .where(and(eq(dossiers.paymentLinkToken, token), eq(dossiers.tenantId, tenantId)))
        .for("update");
      if (!dossier) return { state: "not_found" as const };

      const rows = await tx
        .select({ status: bookings.status, totalPrice: bookings.totalPrice, paidAt: bookings.paidAt, guestCount: bookings.guestCount, childCount: bookings.childCount, roomName: rooms.name })
        .from(bookings)
        .innerJoin(rooms, eq(rooms.id, bookings.roomId))
        .where(and(eq(bookings.dossierId, dossier.id), eq(bookings.tenantId, tenantId)))
        .orderBy(rooms.name);
      const state = paymentLinkState({ bookings: rows, paidOnline: await hasOnlinePayment(tx, tenantId, dossier.id), stripeReady: demo || !!account });
      if (state !== "payable") return { state };

      // Checkout encore ouverte (autre onglet, retour arrière) : la même, pas une seconde.
      const [last] = await tx
        .select({ status: payments.status, createdAt: payments.createdAt, stripeSessionId: payments.stripeSessionId })
        .from(payments)
        .where(and(eq(payments.dossierId, dossier.id), eq(payments.tenantId, tenantId)))
        .orderBy(desc(payments.createdAt))
        .limit(1);
      if (openCheckoutDeadline(last) && last.stripeSessionId) {
        const open = await stripe.checkout.sessions.retrieve(last.stripeSessionId, onAccount);
        if (open.status === "open" && open.url) return { url: open.url };
      }

      // En payant, le voyageur accepte les conditions publiées à cet instant (preuve en cas de litige).
      const terms = await acceptedTermsFor(tx, tenantId);
      if (Object.keys(terms).length > 0) {
        await tx.update(dossiers).set({ ...terms, updatedAt: new Date() }).where(eq(dossiers.id, dossier.id));
      }

      const active = rows.filter((r) => r.status !== "cancelled");
      const amount = paymentLinkAmount(rows);
      const dates = `${formatDate(dossier.checkIn)} → ${formatDate(dossier.checkOut)} · ${tenant?.name ?? ""}`;
      // Une ligne par chambre, options comprises : le total est exactement celui du Dossier
      // (prix convenu, lignes figées, remises éventuelles) sans recomposer le détail.
      const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = active.map((r) => ({
        price_data: {
          currency: "eur",
          unit_amount: Math.round(parseFloat(r.totalPrice) * 100),
          product_data: { name: `${r.roomName}, options comprises`, description: `${dates} · ${r.guestCount + (r.childCount ?? 0)} pers.` },
        },
        quantity: 1,
      }));
      const session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          payment_method_types: ["card"],
          customer_email: dossier.guestEmail,
          line_items: lineItems,
          metadata: { dossierId: dossier.id, tenantId, origin: PAYMENT_LINK_ORIGIN },
          success_url: `${origin}/reserver/confirmation?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${origin}/payer/${token}`,
          expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_TTL_MINUTES * 60,
        },
        onAccount,
      );
      await tx.insert(payments).values({
        tenantId,
        dossierId: dossier.id,
        stripeSessionId: session.id,
        stripeAccountId: account,
        amount: amount.toFixed(2),
        currency: "eur",
        status: "pending",
      });
      return { url: session.url! };
    });
  } catch (e) {
    // Rien n'est retiré ni annulé : le Dossier reste tel quel, le voyageur réessaie.
    console.error("Lien de paiement : ouverture de la Checkout impossible", e);
    reportError(e, "stripe.payment_link");
    return { state: "unavailable" };
  }
}

/** URL publique du lien (domaine du tenant ; dev et tests : hôte de la requête). */
async function paymentLinkUrl(tenantId: string, token: string) {
  const tenant = await db.query.tenants.findFirst({ where: eq(tenants.id, tenantId) });
  if (!tenant) throw new Error(`Tenant ${tenantId} introuvable`);
  return `${await tenantBaseUrl(tenant)}/payer/${token}`;
}

export type PaymentLinkResult = { ok: true; url: string; emailed: boolean } | { error: string };

/** Pourquoi le lien ne peut pas partir (message pour l'hôte). */
const REFUSED: Record<Exclude<PaymentLinkState, "payable">, string> = {
  paid: "Ce Dossier est déjà payé en ligne.",
  settled: "Ce Dossier est marqué réglé : rien à payer en ligne.",
  cancelled: "Ce Dossier est annulé.",
  nothing_due: "Le montant est inférieur à 0,50 € : rien à payer en ligne.",
  stripe_missing: "Connectez Stripe (Paramètres → Calendriers et paiements) pour encaisser en ligne.",
};

/**
 * Partage le Lien de paiement d'un Dossier du tenant : crée le token au premier partage, note la
 * date (badge « Lien envoyé, non payé »), et l'envoie par email si `email` (sinon l'hôte le copie).
 * Un email qui ne part pas laisse le lien valide : `emailed: false`, l'hôte prévient autrement.
 */
export async function sharePaymentLink(
  tenantId: string,
  dossierId: string,
  { email, surface }: { email: boolean; surface: "create" | "dossier" | "booking" },
): Promise<PaymentLinkResult> {
  const state = await dossierPaymentLinkState(tenantId, dossierId);
  if (state === null) return { error: "Dossier introuvable." };
  if (state !== "payable") return { error: REFUSED[state] };
  const token = await ensurePaymentLinkToken(tenantId, dossierId);
  if (!token) return { error: "Dossier introuvable." };
  const url = await paymentLinkUrl(tenantId, token);
  await db.update(dossiers).set({ paymentLinkSentAt: new Date() }).where(and(eq(dossiers.id, dossierId), eq(dossiers.tenantId, tenantId)));

  let emailed = false;
  if (email) {
    try {
      const ids = (
        await db
          .select({ id: bookings.id })
          .from(bookings)
          .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId), inArray(bookings.status, ["pending", "confirmed", "completed"])))
      ).map((b) => b.id);
      const ctx = await loadDossierEmailContext(ids, tenantId);
      if (ctx) {
        await sendPaymentLinkEmail({ ...ctx.emailData, url });
        emailed = true;
      }
    } catch (e) {
      console.error("Lien de paiement : email non envoyé", e);
      reportError(e, "email.lien_paiement");
    }
  }
  captureServer("payment_link_sent", { tenant_id: tenantId, surface, channel: email ? "email" : "copy", emailed });
  return { ok: true, url, emailed };
}

/**
 * Carte « Paiement en ligne » de l'admin : seulement pour un Dossier saisi à la main (toutes ses
 * chambres `manual`) qu'on peut encore payer en ligne, ou qu'on pourrait si Stripe était connecté.
 * null sinon (payé, réglé, annulé, réservation du site ou d'une plateforme).
 */
export async function paymentLinkPanel(tenantId: string, dossierId: string): Promise<{ stripeReady: boolean; sentAt: string | null } | null> {
  const rows = await db
    .select({ source: bookings.source })
    .from(bookings)
    .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId)));
  if (rows.length === 0 || rows.some((r) => r.source !== "manual")) return null;
  const state = await dossierPaymentLinkState(tenantId, dossierId);
  if (state !== "payable" && state !== "stripe_missing") return null;
  const [d] = await db
    .select({ sentAt: dossiers.paymentLinkSentAt })
    .from(dossiers)
    .where(and(eq(dossiers.id, dossierId), eq(dossiers.tenantId, tenantId)));
  return { stripeReady: state === "payable", sentAt: d?.sentAt?.toISOString() ?? null };
}

/** Liste des réservations : Dossiers dont le lien est parti et qu'on peut encore payer (badge « Lien envoyé »). */
export async function dossiersAwaitingLinkPayment(tenantId: string, dossierIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(dossierIds)];
  if (ids.length === 0) return new Set();
  const sent = await db
    .select({ id: dossiers.id })
    .from(dossiers)
    .where(and(eq(dossiers.tenantId, tenantId), inArray(dossiers.id, ids), isNotNull(dossiers.paymentLinkSentAt)));
  if (sent.length === 0) return new Set();
  const sentIds = sent.map((d) => d.id);
  const [rows, paid] = await Promise.all([
    db
      .select({ dossierId: bookings.dossierId, status: bookings.status, totalPrice: bookings.totalPrice, paidAt: bookings.paidAt })
      .from(bookings)
      .where(and(eq(bookings.tenantId, tenantId), inArray(bookings.dossierId, sentIds))),
    db
      .select({ dossierId: payments.dossierId })
      .from(payments)
      .where(and(eq(payments.tenantId, tenantId), inArray(payments.dossierId, sentIds), inArray(payments.status, ["paid", "refunded"]))),
  ]);
  const paidIds = new Set(paid.map((p) => p.dossierId));
  return new Set(
    sentIds.filter((id) => {
      const state = paymentLinkState({ bookings: rows.filter((r) => r.dossierId === id), paidOnline: paidIds.has(id), stripeReady: true });
      return state === "payable";
    }),
  );
}
