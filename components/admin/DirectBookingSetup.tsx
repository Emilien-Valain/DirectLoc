"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { confirmBookingLinkShared } from "@/lib/actions/general";
import { Card } from "@/components/admin/ui";

type Readiness = "checking" | "ready" | "incomplete" | "test" | "unknown";

export function DirectBookingSetup({ hasAccount, shared, firstPaid }: {
  hasAccount: boolean; shared: boolean; firstPaid: boolean;
}) {
  const [status, setStatus] = useState<Readiness>("checking");
  useEffect(() => {
    if (!hasAccount) return;
    const controller = new AbortController();
    fetch("/api/admin/stripe/status", { signal: controller.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const account = await r.json();
        if (!controller.signal.aborted) {
          setStatus(!account.chargesEnabled ? "incomplete" : account.live ? "ready" : "test");
        }
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("unknown"); });
    return () => controller.abort();
  }, [hasAccount]);
  const payment = hasAccount ? status : "incomplete";
  if (payment === "ready" && firstPaid && shared) return null;
  const paymentText: Record<Readiness, string> = {
    checking: "Vérification du compte Stripe…",
    ready: "Les paiements par carte sont actifs.",
    incomplete: hasAccount ? "Terminez l’activation des paiements par carte." : "Connectez Stripe pour recevoir les paiements.",
    test: "Stripe est en mode test. Le mode réel est nécessaire pour encaisser.",
    unknown: "Le statut du compte Stripe est momentanément indisponible.",
  };
  return (
    <Card style={{ padding: "20px 24px" }}>
      <section aria-labelledby="direct-setup-title" className="space-y-2 text-sm" data-direct-booking-setup>
        <h2 id="direct-setup-title" className="font-bold">Vos réservations en direct</h2>
        <p><a className="underline" href="/" target="_blank" rel="noreferrer">Ouvrir mon site</a> pour vérifier les dates et les tarifs.</p>
        <p role="status">{paymentText[payment]}{" "}
          {payment !== "ready" && payment !== "checking" && <Link className="underline" href="/admin/parametres?tab=paiements">Voir les paramètres de paiement</Link>}
        </p>
        {shared ? <p>Lien de réservation partagé.</p> : (
          <form action={confirmBookingLinkShared}>
            <p>Ajoutez l’adresse de votre site à votre fiche établissement ou à vos réponses aux voyageurs.</p>
            <button type="submit" className="cursor-pointer underline">J’ai partagé le lien</button>
          </form>
        )}
        <p>{firstPaid ? "Première réservation payée en ligne reçue." : "En attente de votre première réservation payée en ligne."}</p>
      </section>
    </Card>
  );
}
