"use client";

import { useEffect, useState, useTransition } from "react";
import { dismissBouncedEmail, resendBouncedEmail } from "@/lib/actions/dossier-emails";

const button = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: 36,
  padding: "6px 12px",
  border: "1px solid #FCA5A5",
  background: "#fff",
  color: "#991B1B",
  borderRadius: 8,
  fontSize: 12.5,
  fontWeight: 700,
  cursor: "pointer",
} as const;

const FLASH_EVENT = "directloc:bounce-flash";

/** Message après un renvoi ou un « traité » réussi : survit à la disparition du bandeau. */
export function BounceFlash() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setText((e as CustomEvent<string>).detail);
    window.addEventListener(FLASH_EVENT, on);
    return () => window.removeEventListener(FLASH_EVENT, on);
  }, []);
  if (!text) return null;
  return (
    <div
      role="status"
      data-bounce-flash
      className="px-3 py-2 mb-3 text-[12.5px] font-semibold rounded-lg"
      style={{ background: "#DCFCE7", border: "1px solid #86EFAC", color: "#15803D" }}
    >
      {text}
    </div>
  );
}

/** Bandeau d'un email refusé : « Renvoyer … » (même email, état actuel du Dossier) et « Marquer comme traité ». */
export function BounceActions({ bounceId, resendLabel }: { bounceId: string; resendLabel: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error: string } | null>(null);
  const run = (f: () => Promise<{ ok: true; email?: string } | { error: string }>) =>
    start(async () => {
      setMsg(null);
      const r = await f();
      if ("error" in r) setMsg({ error: r.error });
      // Réussi : le bandeau disparaît (revalidation) ; le message s'affiche au-dessus, dans <BounceFlash>.
      else window.dispatchEvent(new CustomEvent(FLASH_EVENT, { detail: r.email ? `Email renvoyé à ${r.email}.` : "Marqué comme traité." }));
    });
  return (
    <>
      <button type="button" disabled={pending} data-bounce-resend style={{ ...button, opacity: pending ? 0.5 : 1 }} onClick={() => run(() => resendBouncedEmail(bounceId))}>
        {pending ? "Envoi…" : resendLabel}
      </button>
      <button
        type="button"
        disabled={pending}
        data-bounce-dismiss
        style={{ ...button, background: "transparent", opacity: pending ? 0.5 : 1 }}
        onClick={() => run(() => dismissBouncedEmail(bounceId))}
      >
        Marquer comme traité
      </button>
      {msg?.error && (
        <span role="status" className="font-semibold" data-bounce-error>
          {msg.error}
        </span>
      )}
    </>
  );
}
