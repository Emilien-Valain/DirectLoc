"use client";

import { useState, useTransition } from "react";
import { previewGuestEmail, type PreviewKind } from "@/lib/actions/email-preview";

/**
 * Bouton « Aperçu » sous un message d'email : montre l'email fini tel que le voyageur
 * le recevra (texte en cours de saisie, variables remplies, vocabulaire et monde de l'hôte).
 */
export default function EmailPreview({ kind, textareaId }: { kind: PreviewKind; textareaId: string }) {
  const [email, setEmail] = useState<{ subject: string; html: string } | null>(null);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();

  const open = () =>
    start(async () => {
      const el = document.getElementById(textareaId) as HTMLTextAreaElement | null;
      try {
        setError(false);
        setEmail(await previewGuestEmail(kind, el?.value ?? ""));
      } catch {
        setError(true);
      }
    });

  return (
    <div className="-mt-2 mb-4">
      <button
        type="button"
        onClick={open}
        disabled={pending}
        data-testid={`email-preview-${kind}`}
        className="text-[12.5px] font-semibold"
        style={{ color: "var(--admin-primary)", background: "none", border: "none", padding: 0, cursor: pending ? "wait" : "pointer" }}
      >
        {pending ? "Préparation de l'aperçu…" : "Aperçu de l'email reçu par le voyageur"}
      </button>
      {error && (
        <p role="alert" className="text-[12.5px] mt-1" style={{ color: "var(--admin-danger)" }}>
          L&apos;aperçu n&apos;a pas pu être préparé. Réessayez.
        </p>
      )}
      {email && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Aperçu de l'email"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(20, 24, 22, 0.55)" }}
          onClick={() => setEmail(null)}
          onKeyDown={(e) => e.key === "Escape" && setEmail(null)}
        >
          <div
            className="flex flex-col w-full max-w-[680px] h-[88vh]"
            style={{ background: "var(--admin-surface)", borderRadius: 12, overflow: "hidden" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3" style={{ borderBottom: "1px solid var(--admin-border)" }}>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] uppercase tracking-wide" style={{ color: "var(--admin-text-muted)" }}>
                  Exemple : réservation de Camille Martin
                </p>
                <p className="text-[13.5px] font-semibold truncate" style={{ color: "var(--admin-text)" }} data-testid="email-preview-subject">
                  {email.subject}
                </p>
              </div>
              <button
                type="button"
                autoFocus
                onClick={() => setEmail(null)}
                className="text-[13px] font-semibold"
                style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid var(--admin-border)", background: "var(--admin-surface)", cursor: "pointer" }}
              >
                Fermer
              </button>
            </div>
            {/* sandbox vide : aucun script, aucun formulaire, liens inertes. */}
            <iframe title="Aperçu de l'email" sandbox="" srcDoc={email.html} className="flex-1 w-full" style={{ border: 0, background: "#fff" }} data-testid="email-preview-frame" />
          </div>
        </div>
      )}
    </div>
  );
}
