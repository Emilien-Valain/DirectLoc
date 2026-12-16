"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { sharePaymentLinkAction } from "@/lib/actions/payment-link";

const outline = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: 40,
  padding: "8px 14px",
  border: "1px solid var(--admin-border)",
  background: "var(--admin-surface)",
  color: "var(--admin-text)",
  borderRadius: 8,
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
} as const;
const primary = { ...outline, border: "none", background: "var(--admin-primary-light)", color: "var(--admin-primary)" } as const;

const sentLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" });

/**
 * Carte Paiement d'un Dossier saisi à la main, rien payé en ligne : envoyer le Lien de paiement par
 * email, le renvoyer, ou le copier (SMS, WhatsApp). Stripe non connecté : boutons grisés et le
 * chemin vers Paramètres. Le résultat s'affiche sur place.
 */
export function PaymentLinkPanel({
  dossierId,
  stripeReady,
  sentAt,
  surface,
}: {
  dossierId: string;
  stripeReady: boolean;
  /** Date du dernier partage (ISO) ; null = jamais envoyé. */
  sentAt: string | null;
  surface: "dossier" | "booking";
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string; url?: string } | null>(null);
  const share = (email: boolean) =>
    start(async () => {
      setMsg(null);
      const r = await sharePaymentLinkAction(dossierId, { email, surface });
      if ("error" in r) return setMsg({ error: r.error });
      if (email) {
        return setMsg(
          r.emailed
            ? { ok: "Lien de paiement envoyé par email." }
            : { error: "L'email n'a pas pu partir. Copiez le lien et envoyez-le autrement.", url: r.url },
        );
      }
      try {
        await navigator.clipboard.writeText(r.url);
        setMsg({ ok: "Lien copié : collez-le dans un SMS ou un message.", url: r.url });
      } catch {
        // Presse-papiers refusé (navigateur, http) : le lien reste sélectionnable à la main.
        setMsg({ ok: "Copiez le lien ci-dessous.", url: r.url });
      }
    });

  return (
    <div className="px-4 sm:px-5 py-2.5 space-y-2" data-payment-link>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-[13px] font-semibold" style={{ color: "var(--admin-text)" }}>
          Paiement en ligne
        </p>
        {sentAt && (
          <span
            data-payment-link-badge
            className="inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-semibold"
            style={{ background: "#FEF3C7", color: "#92400E" }}
          >
            Lien envoyé le {sentLabel(sentAt)}, non payé
          </span>
        )}
      </div>
      {!stripeReady && (
        <p className="text-[12.5px] leading-[1.5]" style={{ color: "var(--admin-text-muted)" }} data-payment-link-stripe-missing>
          Connectez Stripe pour encaisser en ligne :{" "}
          <Link href="/admin/parametres?tab=calendriers" className="underline underline-offset-2" style={{ color: "var(--admin-primary)" }}>
            Paramètres → Calendriers et paiements
          </Link>
          .
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={pending || !stripeReady}
          onClick={() => share(true)}
          data-payment-link-send
          style={{ ...primary, opacity: pending || !stripeReady ? 0.5 : 1, cursor: stripeReady ? "pointer" : "not-allowed" }}
        >
          {pending ? "Envoi…" : sentAt ? "Renvoyer le lien" : "Envoyer le lien de paiement"}
        </button>
        <button
          type="button"
          disabled={pending || !stripeReady}
          onClick={() => share(false)}
          data-payment-link-copy
          style={{ ...outline, opacity: pending || !stripeReady ? 0.5 : 1, cursor: stripeReady ? "pointer" : "not-allowed" }}
        >
          Copier le lien
        </button>
      </div>
      {msg?.ok && (
        <p role="status" className="text-[12.5px] font-semibold" style={{ color: "var(--admin-success, #15803D)" }} data-payment-link-ok>
          {msg.ok}
        </p>
      )}
      {msg?.error && (
        <p role="alert" className="text-[12.5px] font-semibold" style={{ color: "#B91C1C" }} data-payment-link-error>
          {msg.error}
        </p>
      )}
      {msg?.url && (
        <input
          readOnly
          value={msg.url}
          aria-label="Lien de paiement"
          data-payment-link-url
          onFocus={(e) => e.currentTarget.select()}
          className="w-full text-[12.5px] px-3 py-2 rounded-lg"
          style={{ border: "1px solid var(--admin-border)", background: "var(--admin-surface-2)", color: "var(--admin-text)" }}
        />
      )}
    </div>
  );
}
