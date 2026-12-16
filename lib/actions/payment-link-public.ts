"use server";

import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { openPaymentLinkCheckout } from "@/lib/payment-link";

/**
 * « Payer » sur `/payer/<token>` : vers la Checkout Stripe, ou retour sur la page qui dit pourquoi
 * (Dossier réglé, annulé entre-temps, Stripe indisponible). Le tenant vient du domaine (proxy) :
 * un token d'un autre établissement n'existe pas ici.
 */
export async function payWithLink(token: string): Promise<void> {
  const tenantId = (await headers()).get("x-tenant-id");
  if (!tenantId) notFound();
  const res = await openPaymentLinkCheckout(tenantId, token);
  if ("url" in res) redirect(res.url);
  if (res.state === "not_found") notFound();
  redirect(`/payer/${token}${res.state === "unavailable" ? "?erreur=1" : ""}`);
}
