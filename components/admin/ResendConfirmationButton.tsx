"use client";

import { useState, useTransition } from "react";
import { resendBookingConfirmation } from "@/lib/actions/dossier-emails";

const button = {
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

/** Fiche Dossier, carte Voyageur : renvoie l'email de confirmation et le dit sur place. */
export function ResendConfirmationButton({ dossierId }: { dossierId: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; email?: string } | null>(null);
  return (
    <div className="px-4 sm:px-5 pt-2 flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled={pending}
        data-confirmation-resend
        style={{ ...button, opacity: pending ? 0.5 : 1 }}
        onClick={() =>
          start(async () => {
            setMsg(null);
            const r = await resendBookingConfirmation(dossierId);
            setMsg("error" in r ? { error: r.error } : { email: r.email });
          })
        }
      >
        {pending ? "Envoi…" : "Renvoyer la confirmation"}
      </button>
      {msg?.email && (
        <span role="status" className="text-[12.5px] font-semibold" style={{ color: "var(--admin-success, #15803D)" }} data-confirmation-resent>
          Confirmation envoyée à {msg.email}.
        </span>
      )}
      {msg?.error && (
        <span role="alert" className="text-[12.5px] font-semibold" style={{ color: "#B91C1C" }} data-confirmation-error>
          {msg.error}
        </span>
      )}
    </div>
  );
}
