import { NextResponse, type NextRequest } from "next/server";
import {
  fromAddressIsOwn,
  handleBouncedEmail,
  parseBouncedEvent,
  relayEvent,
  relayTargetFor,
  verifyResendSignature,
} from "@/lib/resend-webhook";
import { reportError } from "@/lib/error-reporting";

/**
 * Webhook Resend (événement `email.bounced`) : un email refusé par la messagerie du voyageur
 * déclenche une alerte à l'hôte. Signé par Svix (RESEND_WEBHOOK_SECRET, « whsec_… »).
 * Compte Resend partagé (un seul webhook) : les refus d'un domaine listé dans RESEND_WEBHOOK_RELAYS
 * sont transmis tels quels à l'autre site (voir relayTargetFor).
 */
export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook non configuré" }, { status: 503 });

  const body = await request.text();
  const svix = {
    id: request.headers.get("svix-id"),
    timestamp: request.headers.get("svix-timestamp"),
    signature: request.headers.get("svix-signature"),
  };
  const ok = verifyResendSignature(secret, svix, body);
  if (!ok) return NextResponse.json({ error: "Signature invalide" }, { status: 401 });

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Corps invalide" }, { status: 400 });
  }

  const event = parseBouncedEvent(payload);
  if (!event) return NextResponse.json({ received: true });

  if (!fromAddressIsOwn(event.from)) {
    const target = relayTargetFor(event.from, process.env.RESEND_WEBHOOK_RELAYS);
    if (!target) return NextResponse.json({ received: true, alerts: 0 });
    // Toujours 200 pour Resend : un site relayé en panne ne doit pas faire désactiver ce webhook.
    const status = await relayEvent(target, svix, body);
    if (status === null || status >= 300) {
      console.error(`[resend] relais vers ${new URL(target).host} en échec (statut ${status ?? "injoignable"})`);
      reportError(new Error(`Relais webhook Resend en échec (${status ?? "injoignable"})`), "email.relais_refus", { host: new URL(target).host });
    }
    return NextResponse.json({ received: true, alerts: 0, relayed: status });
  }

  try {
    const alerts = await handleBouncedEmail(event);
    return NextResponse.json({ received: true, alerts });
  } catch (e) {
    // 500 : Resend rejouera l'événement.
    console.error("[resend] alerte d'email refusé en erreur:", e);
    reportError(e, "email.alerte_refus");
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}
