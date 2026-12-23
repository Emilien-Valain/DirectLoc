import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { headers } from "next/headers";
import { bookings, dossiers, payments, tenants } from "@/db/schema";
import { CHECKOUT_TTL_MINUTES } from "@/lib/checkout-window";
import { amountBucket, browserDistinctId, captureServer } from "@/lib/analytics";
import { getStripe } from "@/lib/stripe";
import { isDemoTenant, isPreviewSlug } from "@/lib/demo";
import type { StayLine } from "@/lib/extras";
import { reportError } from "@/lib/error-reporting";

type LineItem = Stripe.Checkout.SessionCreateParams.LineItem;

/** Stripe refuse plus de 100 line items par session en mode paiement. */
export const MAX_STRIPE_LINE_ITEMS = 100;

/**
 * Line items Stripe d'une chambre : l'hébergement, puis une ligne par ligne payante
 * (Stripe refuse un montant nul) : prix unitaire × quantité. La taxe en % a un prix moyen
 * arrondi : envoyée en un seul item pour que Stripe encaisse le total exact.
 * `prefix` (nom de la chambre) distingue les options de chaque chambre d'une même réservation.
 */
export function roomLineItems({
  name,
  description,
  accommodation,
  lines,
  prefix,
}: {
  name: string;
  description: string;
  accommodation: number;
  lines: StayLine[];
  prefix?: string;
}): LineItem[] {
  return [
    {
      price_data: {
        currency: "eur",
        unit_amount: Math.round(accommodation * 100),
        product_data: { name, description },
      },
      quantity: 1,
    },
    ...lines
      .filter((x) => x.total > 0)
      .map((x) => {
        const exact = Math.round(x.unitPrice * 100) * x.quantity === Math.round(x.total * 100);
        const label = exact ? x.label : `${x.label} (${x.quantity} nuitées)`;
        return {
          price_data: {
            currency: "eur",
            unit_amount: Math.round((exact ? x.unitPrice : x.total) * 100),
            product_data: { name: prefix ? `${prefix} · ${label}` : label },
          },
          quantity: exact ? x.quantity : 1,
        };
      }),
  ];
}

export const ONLINE_PAYMENT_NOT_ENABLED =
  "Le paiement en ligne n'est pas encore activé pour cet établissement. Contactez-le directement pour réserver.";
export const ONLINE_PAYMENT_UNAVAILABLE =
  "Le paiement en ligne est momentanément indisponible. Votre réservation n'a pas été enregistrée : réessayez dans quelques minutes.";

/** Retire un Dossier tout juste créé et ses réservations. */
function dropDossier(dossierId: string) {
  return db.transaction(async (tx) => {
    await tx.delete(bookings).where(eq(bookings.dossierId, dossierId));
    await tx.delete(dossiers).where(eq(dossiers.id, dossierId));
  });
}

/**
 * Ouvre la session Checkout d'un Dossier (Stripe Connect en direct charge : sur le compte du
 * tenant, qui encaisse 100 % ; démo : mode test sur le compte plateforme). Un tenant non démo
 * sans compte connecté ne peut PAS encaisser : jamais de session sur le compte plateforme
 * (l'argent du voyageur irait à la plateforme au lieu de l'établissement).
 * Si on ne peut pas ouvrir la session, aucun événement `expired` n'annulera jamais les
 * réservations pending : on retire tout de suite le Dossier et ses réservations, puis on rend
 * `{ error }` (message voyageur prêt à afficher).
 */
export async function openCheckoutOrRollback(
  tenantId: string,
  dossierId: string,
  stripeAccountId: string | null | undefined,
  params: Stripe.Checkout.SessionCreateParams,
): Promise<{ session: Stripe.Checkout.Session; account: string | null; error?: undefined } | { session?: undefined; error: string }> {
  const rollback = () => dropDossier(dossierId);
  let demo = false;
  try {
    demo = await isDemoTenant(tenantId);
    if (!demo && !stripeAccountId) {
      await rollback();
      console.error(`Paiement en ligne refusé : le tenant ${tenantId} n'a pas de compte Stripe connecté.`);
      return { error: ONLINE_PAYMENT_NOT_ENABLED };
    }
    const session = await getStripe({ test: demo }).checkout.sessions.create(
      params,
      stripeAccountId && !demo ? { stripeAccount: stripeAccountId } : undefined,
    );
    return { session, account: demo ? null : stripeAccountId! };
  } catch (e) {
    await rollback();
    console.error("Création de la session Stripe impossible:", e);
    reportError(e, "stripe.checkout");
    return { error: ONLINE_PAYMENT_UNAVAILABLE };
  }
}

/** Origine de la requête (domaine du tenant) : base des URLs de retour Stripe. */
export async function requestOrigin() {
  const h = await headers();
  return h.get("origin") ?? h.get("x-forwarded-proto") + "://" + h.get("host");
}

export { MIN_STRIPE_AMOUNT } from "@/lib/checkout-window";

/**
 * Fin commune des réservations publiques, une fois le Dossier admis (pending) : session
 * Stripe Checkout sur le compte du tenant, payment pending, événement PostHog. Rend l'URL
 * Stripe où rediriger, ou `{ error }` (message voyageur ; le Dossier a été retiré).
 * Le `redirect` reste dans l'action appelante (fichier "use server").
 */
export async function startDossierCheckout(opts: {
  tenantId: string;
  dossierId: string;
  total: number;
  guestEmail: string;
  /** Line items, une fois le nom de l'établissement et les dates formatées connus. */
  lineItems: (ctx: { hotelName: string; dates: string }) => LineItem[];
  checkIn: Date;
  checkOut: Date;
  /** Paramètres ajoutés à success_url (`&share=...`), "" sinon. */
  successQuery: string;
  /** Chemin + query de retour si le voyageur annule sur Stripe. */
  cancelPath: string;
  /** Propriétés PostHog propres au flux (nights, rooms...). */
  analytics: Record<string, unknown>;
}): Promise<{ url: string } | { error: string }> {
  const { tenantId, dossierId, total } = opts;
  const [tenant] = await db
    .select({ name: tenants.name, slug: tenants.slug, stripeAccountId: tenants.stripeAccountId })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  const origin = await requestOrigin();
  // Démo de prospect : le parcours s'arrête avant le paiement et rien n'est gardé de la saisie.
  if (tenant && isPreviewSlug(tenant.slug)) {
    await dropDossier(dossierId);
    return { url: `${origin}/reserver/fin-demo` };
  }
  // Relayé par Stripe jusqu'au webhook pour rattacher booking_paid au même visiteur.
  const distinctId = await browserDistinctId();
  // Dates domaine = UTC minuit (ADR-0005).
  const formatDate = (d: Date) =>
    d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
  const hotelName = tenant?.name ?? "";
  const dates = `${formatDate(opts.checkIn)} → ${formatDate(opts.checkOut)} · ${hotelName}`;

  // Stripe Connect en direct charge : la session est créée SUR le compte du tenant,
  // qui encaisse 100 % et paie lui-même les frais Stripe (jamais la plateforme).
  // shortcut: carte seule → session « completed » = payée ; ajouter un moyen différé (SEPA) impose de gérer payment_status et async_payment_* dans le webhook
  const sessionParams: Stripe.Checkout.SessionCreateParams = {
    mode: "payment",
    payment_method_types: ["card"],
    customer_email: opts.guestEmail,
    line_items: opts.lineItems({ hotelName, dates }),
    metadata: { dossierId, tenantId, ...(distinctId && { posthogDistinctId: distinctId }) },
    success_url: `${origin}/reserver/confirmation?session_id={CHECKOUT_SESSION_ID}${opts.successQuery}`,
    cancel_url: `${origin}${opts.cancelPath}`,
    expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_TTL_MINUTES * 60,
  };

  const checkout = await openCheckoutOrRollback(tenantId, dossierId, tenant?.stripeAccountId, sessionParams);
  if (!checkout.session) return { error: checkout.error };

  await db.insert(payments).values({
    tenantId,
    dossierId,
    stripeSessionId: checkout.session.id,
    stripeAccountId: checkout.account,
    amount: total.toFixed(2),
    currency: "eur",
    status: "pending",
  });

  captureServer(
    "booking_submitted",
    { surface: "tenant_site", tenant_id: tenantId, ...opts.analytics, amount_bucket: amountBucket(total) },
    distinctId,
  );
  return { url: checkout.session.url! };
}
