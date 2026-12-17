import { NextResponse } from "next/server";
import { amountBucket, captureServer } from "@/lib/analytics";
import { PAYMENT_LINK_ORIGIN } from "@/lib/payment-link";
import type { NextRequest } from "next/server";
import Stripe from "stripe";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { bookings, dossiers, payments, rooms } from "@/db/schema";
import { cancelPendingDossier, confirmDossier, getDossierBookingIds } from "@/lib/dossiers";
import { getStripe, stripeModeAllowed } from "@/lib/stripe";
import { isDemoTenant } from "@/lib/demo";
import {
  sendBookingConfirmation,
  sendAdminNotification,
  sendBookingCancellation,
  sendPaidAfterCancellationAlert,
} from "@/lib/email";
import { REFUND_EVENT_TYPES, handleRefundEvent, tenantAdminEmails } from "@/lib/refund-sync";
import { DISPUTE_EVENT_TYPES, handleDisputeEvent } from "@/lib/dispute-sync";
import { isUuid } from "@/lib/validation";
import { notifyNetworkConfirmation } from "@/lib/network-notify";
import { loadDossierEmailContext, loadEmailContext } from "@/lib/queries/bookings";
import { reportError } from "@/lib/error-reporting";
import { adminOrigin } from "@/lib/admin-url";

export async function POST(request: NextRequest) {
  const body = await request.text();
  const signature = request.headers.get("stripe-signature");

  if (!signature) {
    return NextResponse.json({ error: "Signature manquante" }, { status: 400 });
  }

  // Deux endpoints Stripe pointent ici, chacun avec son secret : le compte plateforme
  // et l'endpoint Connect (direct charges : les sessions vivent sur le compte du tenant).
  // + l'endpoint mode test du tenant démo quand la plateforme passe en live.
  let event: Stripe.Event | undefined;
  for (const secret of [
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
    process.env.STRIPE_TEST_WEBHOOK_SECRET,
  ]) {
    if (!secret) continue;
    try {
      event = getStripe().webhooks.constructEvent(body, signature, secret);
      break;
    } catch {}
  }
  if (!event) {
    return NextResponse.json({ error: "Signature invalide" }, { status: 400 });
  }

  // La session doit être l'une des nôtres, créée pour CE Dossier de CE tenant : seul
  // ce serveur écrit les payments, et Stripe choisit l'id de session. Un autre compte
  // connecté ne peut donc pas agir sur la résa d'un autre hôtel, et une session créée
  // avant une déconnexion/reconnexion Stripe reste reconnue (pas le compte actuel).
  if (REFUND_EVENT_TYPES.has(event.type)) {
    try {
      // 503 : Stripe rejouera (ligne d'un remboursement de l'app pas encore écrite, API Stripe injoignable).
      if ((await handleRefundEvent(event)) === "retry") return NextResponse.json({ error: "Réessayez" }, { status: 503 });
    } catch (e) {
      console.error(`[stripe] Événement ${event.id} : synchro du remboursement en erreur`, e);
      reportError(e, "stripe.webhook_remboursement");
      return NextResponse.json({ error: "Erreur" }, { status: 500 });
    }
    return NextResponse.json({ received: true });
  }
  if (DISPUTE_EVENT_TYPES.has(event.type)) {
    try {
      await handleDisputeEvent(event);
    } catch (e) {
      // 500 : Stripe rejouera (base indisponible…) ; l'upsert et l'alerte unique rendent le rejeu sûr.
      console.error(`[stripe] Événement ${event.id} : synchro du litige en erreur`, e);
      reportError(e, "stripe.webhook_litige");
      return NextResponse.json({ error: "Erreur" }, { status: 500 });
    }
    return NextResponse.json({ received: true });
  }
  if (!event.type.startsWith("checkout.session.")) {
    return NextResponse.json({ received: true });
  }
  const session = event.data.object as Stripe.Checkout.Session;
  const tenantId = session.metadata?.tenantId;
  const dossierId = tenantId ? await sessionDossier(session, tenantId) : null;
  if (!tenantId || !dossierId) {
    console.error(`[stripe] Événement ${event.id} (compte ${event.account ?? "plateforme"}) ignoré : session ${session.id} inconnue pour ce Dossier`);
    return NextResponse.json({ received: true });
  }
  if (!stripeModeAllowed(event.livemode, await isDemoTenant(tenantId))) {
    console.error(`[stripe] Événement ${event.id} (livemode=${event.livemode}) ignoré : mode incompatible avec le tenant ${tenantId}`);
    return NextResponse.json({ received: true });
  }

  switch (event.type) {
    case "checkout.session.completed": {
      // Le paiement d'abord (`pending → paid`, une seule fois), puis les chambres
      // (`pending → confirmed`, toutes d'un coup). Stripe livre chaque événement au moins
      // une fois : une re-livraison ne change plus rien → pas d'email en double, et on ne
      // « ressuscite » pas une réservation annulée. Dans cet ordre, un échec entre les deux
      // se rattrape au rejeu (les chambres encore `pending` sont confirmées), et le paiement
      // est enregistré même si l'hôte a confirmé à la main pendant que le client payait.
      const stripePaymentId = session.payment_intent as string;
      const newlyPaid =
        (
          await db
            .update(payments)
            .set({ status: "paid", stripePaymentId })
            .where(and(eq(payments.stripeSessionId, session.id), eq(payments.status, "pending")))
            .returning({ id: payments.id })
        ).length > 0;
      let confirmed = await confirmDossier(dossierId, tenantId);

      if (confirmed.length === 0) {
        if (!newlyPaid) break; // re-livraison : déjà traité
        // L'hôte a confirmé (« Confirmer ») pendant le paiement : le client reçoit quand même
        // sa confirmation, l'hôte la notification de paiement.
        confirmed = (
          await db
            .select({ id: bookings.id })
            .from(bookings)
            .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId), eq(bookings.status, "confirmed")))
        ).map((b) => b.id);
        if (confirmed.length === 0) {
          await alertPaidAfterCancellation(dossierId, tenantId, stripePaymentId);
          break;
        }
      }

      const viaLink = session.metadata?.origin === PAYMENT_LINK_ORIGIN;
      if (viaLink) captureServer("payment_link_paid", { tenant_id: tenantId, amount_bucket: amountBucket((session.amount_total ?? 0) / 100) });
      else captureServer("booking_paid", { surface: "tenant_site", tenant_id: tenantId }, session.metadata?.posthogDistinctId);
      // Une chambre annulée par l'hôte pendant le paiement : l'argent la couvre aussi. Lien de
      // paiement : le montant exclut déjà les chambres annulées avant le clic, on n'alerte que
      // s'il dépasse ce qui reste confirmé.
      if (!viaLink || (await paidMoreThanConfirmed(session, confirmed, tenantId))) {
        await alertPartialRefund(session, dossierId, tenantId, confirmed[0]);
      }

      // Envoyer les emails (best-effort, ne pas bloquer le webhook) : un par Dossier,
      // pour les chambres confirmées par ce paiement.
      try {
        const ctx = await loadDossierEmailContext(confirmed, tenantId);
        if (ctx) {
          await sendBookingConfirmation({
            ...ctx.emailData,
            confirmationMessage: ctx.emailData.config.confirmationMessage,
          });

          for (const adminEmail of await tenantAdminEmails(tenantId)) {
            await sendAdminNotification({
              ...ctx.emailData,
              guestPhone: ctx.guestPhone,
              adminEmail,
              dossierId,
              admin: adminOrigin(ctx.emailData.siteDomain),
            });
          }
        }
      } catch (emailError) {
        console.error("Erreur envoi email après paiement:", emailError);
        reportError(emailError, "email.confirmation_paiement");
      }
      // Réseau des Voisins : Voisin + envoyeur (Dossier attribué), contacts d'un groupe partagé.
      // Une seule fois (marqueur réservé) ; une re-livraison n'arrive jamais ici (rien de neuf).
      await notifyNetworkConfirmation(dossierId, tenantId);

      break;
    }

    case "checkout.session.expired": {
      // Transition légale + idempotence : n'annuler QUE depuis `pending`.
      // Un Dossier déjà confirmé (paiement abouti) ne doit pas être annulé par un
      // événement `expired` tardif/dupliqué, et on n'envoie pas un second email
      // d'annulation sur une re-livraison.
      const cancelled = await cancelPendingDossier(dossierId, tenantId);

      // Le paiement de la session expirée est clos dans tous les cas (Lien de paiement : le
      // Dossier reste `confirmed`, seul le paiement expire).
      await db
        .update(payments)
        .set({ status: "expired" })
        .where(and(eq(payments.stripeSessionId, session.id), eq(payments.status, "pending")));

      if (cancelled.length === 0) break;

      try {
        const ctx = await loadDossierEmailContext(cancelled, tenantId);
        if (ctx) {
          const { rooms, ...stay } = ctx.emailData;
          await sendBookingCancellation({ ...stay, roomNames: rooms.map((r) => r.roomName), reason: "payment_expired" });
        }
      } catch (emailError) {
        console.error("Erreur envoi email annulation:", emailError);
        reportError(emailError, "email.annulation_webhook");
      }

      break;
    }
  }

  return NextResponse.json({ received: true });
}

/**
 * Dossier de la session, si elle est bien la nôtre pour ce tenant : le payment
 * (écrit par ce serveur) porte l'id de session choisi par Stripe. La metadata doit
 * désigner ce Dossier (`dossierId`), ou l'une de ses réservations (`bookingId` :
 * sessions créées avant les Dossiers). `null` sinon, ou si la metadata est malformée.
 */
async function sessionDossier(session: Stripe.Checkout.Session, tenantId: string): Promise<string | null> {
  const { dossierId, bookingId } = session.metadata ?? {};
  if (!isUuid(tenantId)) return null;
  const [payment] = await db
    .select({ dossierId: payments.dossierId })
    .from(payments)
    .innerJoin(dossiers, eq(dossiers.id, payments.dossierId))
    .where(and(eq(payments.stripeSessionId, session.id), eq(payments.tenantId, tenantId), eq(dossiers.tenantId, tenantId)))
    .limit(1);
  if (!payment) return null;
  if (dossierId) return dossierId === payment.dossierId ? payment.dossierId : null;
  if (bookingId && isUuid(bookingId)) {
    const ids = await getDossierBookingIds(payment.dossierId, tenantId);
    return ids.includes(bookingId) ? payment.dossierId : null;
  }
  return null;
}

/**
 * Paiement abouti sur un Dossier annulé entre-temps (annulation admin pendant
 * que le client était sur Stripe Checkout). On ne ressuscite pas les réservations,
 * mais l'argent est bien encaissé (payment déjà `paid`) : on alerte l'hôte pour qu'il
 * rembourse. Pas de remboursement automatique (décision). Appelé seulement au passage
 * `pending → paid` du payment : pas d'alerte en double.
 */
async function alertPaidAfterCancellation(dossierId: string, tenantId: string, stripePaymentId: string) {
  const rows = await db
    .select({ id: bookings.id, status: bookings.status })
    .from(bookings)
    .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId)));
  if (rows.length === 0 || rows.some((b) => b.status !== "cancelled")) return;

  console.error(
    `[stripe] Paiement reçu sur un Dossier annulé — dossier ${dossierId}, payment_intent ${stripePaymentId} : remboursement à faire`,
  );

  try {
    const [first] = await getDossierBookingIds(dossierId, tenantId);
    const ctx = first ? await loadEmailContext(first, tenantId) : null;
    if (!ctx) return;
    for (const adminEmail of await tenantAdminEmails(tenantId)) {
      await sendPaidAfterCancellationAlert({ ...ctx.emailData, adminEmail, stripePaymentId, dossierId, admin: adminOrigin(ctx.emailData.siteDomain) });
    }
  } catch (emailError) {
    console.error("Erreur envoi alerte paiement après annulation:", emailError);
    reportError(emailError, "email.alerte_paiement_apres_annulation");
  }
}

/**
 * Paiement abouti alors qu'une partie des chambres du Dossier avait été annulée par
 * l'hôte (les autres viennent d'être confirmées) : le client a payé ces chambres aussi.
 * Alerte « remboursement partiel à faire » aux admins ; jamais de remboursement auto.
 * Appelé seulement quand des chambres viennent d'être confirmées : une re-livraison
 * Stripe ne confirme plus rien, donc pas d'alerte en double.
 */
async function alertPartialRefund(
  session: Stripe.Checkout.Session,
  dossierId: string,
  tenantId: string,
  confirmedBookingId: string,
) {
  const cancelled = await db
    .select({ name: rooms.name, total: bookings.totalPrice })
    .from(bookings)
    .innerJoin(rooms, eq(rooms.id, bookings.roomId))
    .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId), eq(bookings.status, "cancelled")));
  if (cancelled.length === 0) return;

  const stripePaymentId = session.payment_intent as string;
  console.error(
    `[stripe] Paiement reçu sur un Dossier en partie annulé — dossier ${dossierId}, payment_intent ${stripePaymentId} : remboursement partiel à faire`,
  );
  try {
    const ctx = await loadEmailContext(confirmedBookingId, tenantId);
    if (!ctx) return;
    const cancelledRooms = cancelled.map((r) => ({ name: r.name, total: parseFloat(r.total).toFixed(2) }));
    for (const adminEmail of await tenantAdminEmails(tenantId)) {
      await sendPaidAfterCancellationAlert({ ...ctx.emailData, adminEmail, stripePaymentId, cancelledRooms, dossierId, admin: adminOrigin(ctx.emailData.siteDomain) });
    }
  } catch (emailError) {
    console.error("Erreur envoi alerte remboursement partiel:", emailError);
    reportError(emailError, "email.alerte_remboursement_partiel");
  }
}

/** Montant payé supérieur au total des chambres confirmées (une chambre annulée pendant le paiement). */
async function paidMoreThanConfirmed(session: Stripe.Checkout.Session, confirmed: string[], tenantId: string) {
  if (confirmed.length === 0) return false;
  const rows = await db
    .select({ total: bookings.totalPrice })
    .from(bookings)
    .where(and(inArray(bookings.id, confirmed), eq(bookings.tenantId, tenantId)));
  const due = rows.reduce((s, r) => s + Math.round(parseFloat(r.total) * 100), 0);
  return (session.amount_total ?? 0) > due;
}
