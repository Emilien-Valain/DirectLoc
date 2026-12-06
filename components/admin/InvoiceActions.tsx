"use client";

import { useState, useTransition } from "react";
import { ConfirmButton } from "@/components/admin/ConfirmButton";
import { cancelInvoiceAction, issueCreditNoteAction, issueInvoiceNow, resendInvoice, type InvoiceActionResult } from "@/lib/actions/invoicing";

const button = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  minHeight: 40,
  padding: "8px 14px",
  border: "1px solid var(--admin-border)",
  background: "var(--admin-surface)",
  color: "var(--admin-text)",
  borderRadius: 8,
  fontSize: 13,
  fontWeight: 600,
  textDecoration: "none",
  cursor: "pointer",
} as const;

/**
 * « Émettre maintenant » : confirmation d'abord, l'émission est irréversible (ADR-0014). Elle envoie aussi la
 * facture au voyageur (case cochée par défaut) ; sans email voyageur, pas de case.
 */
export function IssueInvoiceButton({
  dossierId,
  returnBookingId,
  buyer,
  email,
  demo,
}: {
  dossierId: string;
  returnBookingId?: string;
  buyer: string;
  email: string | null;
  demo?: boolean;
}) {
  return (
    <ConfirmButton
      withForm
      title="Émettre la facture maintenant ?"
      message={
        <div className="space-y-3" data-issue-dialog>
          <p>
            La facture sera numérotée et établie au nom de <strong style={{ color: "var(--admin-text)" }}>{buyer}</strong>. Elle ne pourra
            plus être modifiée (seul un avoir pourra la corriger) : vérifiez les chambres, les options et le destinataire.
          </p>
          {email ? (
            <label className="flex items-start gap-2" data-issue-send-label>
              <input type="checkbox" name="sendEmail" defaultChecked style={{ marginTop: 4 }} data-issue-send />
              <span>
                Envoyer la facture par email au voyageur (<strong style={{ color: "var(--admin-text)" }}>{email}</strong>), PDF joint.
                {demo && " (Démo : aucun email ne part réellement.)"}
              </span>
            </label>
          ) : (
            <p data-issue-no-email>Aucun email voyageur : la facture sera seulement disponible au téléchargement.</p>
          )}
        </div>
      }
      confirmLabel="Émettre la facture"
      cancelLabel="Retour"
      onConfirm={(form): Promise<InvoiceActionResult> => issueInvoiceNow(dossierId, returnBookingId, form)}
      style={{ ...button, background: "var(--admin-primary)", color: "#fff", borderColor: "var(--admin-primary)" }}
    >
      <span data-invoice-issue>Émettre maintenant</span>
    </ConfirmButton>
  );
}

/** « Renvoyer par email » : envoie le PDF de la facture au voyageur et le confirme sur place. */
export function ResendInvoiceButton({ dossierId, email }: { dossierId: string; email: string | null }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; ok?: boolean } | null>(null);
  if (!email) {
    return (
      <span className="text-[12.5px]" style={{ color: "var(--admin-text-subtle)" }} data-invoice-no-email>
        Pas d&apos;adresse email : téléchargez la facture pour la transmettre.
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        disabled={pending}
        data-invoice-resend
        style={{ ...button, opacity: pending ? 0.5 : 1 }}
        onClick={() =>
          start(async () => {
            setMsg(null);
            const r = await resendInvoice(dossierId);
            setMsg("error" in r ? { error: r.error } : { ok: true });
          })
        }
      >
        {pending ? "Envoi…" : "Renvoyer par email"}
      </button>
      {msg?.ok && (
        <span role="status" className="text-[12.5px] font-semibold" style={{ color: "var(--admin-success, #15803D)" }} data-invoice-resent>
          Facture envoyée à {email}.
        </span>
      )}
      {msg?.error && (
        <span role="alert" className="text-[12.5px] font-semibold" style={{ color: "#B91C1C" }} data-invoice-error>
          {msg.error}
        </span>
      )}
    </>
  );
}

const field = {
  width: "100%",
  minHeight: 40,
  padding: "8px 10px",
  border: "1px solid var(--admin-border)",
  borderRadius: 8,
  background: "var(--admin-surface)",
  color: "var(--admin-text)",
  fontSize: 14,
} as const;

/**
 * « Émettre un avoir » : montant libre (au plus le reste créditable) et motif, tous deux imprimés
 * sur l'avoir. Le serveur revérifie le plafond sous verrou (ADR-0014).
 */
export function CreditNoteButton({ dossierId, invoiceNumber, remaining }: { dossierId: string; invoiceNumber: string; remaining: string }) {
  return (
    <ConfirmButton
      withForm
      title={`Émettre un avoir sur la facture ${invoiceNumber} ?`}
      message={
        <div className="space-y-3" data-credit-dialog>
          <p>
            L&apos;avoir est numéroté, définitif et envoyé au voyageur s&apos;il a une adresse email. Au plus{" "}
            <strong style={{ color: "var(--admin-text)" }} data-credit-cap>{remaining}</strong>.
          </p>
          <label className="block">
            <span className="block text-[12.5px] font-semibold mb-1" style={{ color: "var(--admin-text)" }}>Montant (€)</span>
            <input name="amount" inputMode="decimal" autoComplete="off" required style={field} />
          </label>
          <label className="block">
            <span className="block text-[12.5px] font-semibold mb-1" style={{ color: "var(--admin-text)" }}>Motif (imprimé sur l&apos;avoir)</span>
            <textarea name="reason" rows={2} maxLength={300} required style={{ ...field, minHeight: 64 }} />
          </label>
        </div>
      }
      confirmLabel="Émettre l'avoir"
      onConfirm={(form): Promise<InvoiceActionResult> => issueCreditNoteAction(dossierId, form)}
      style={button}
    >
      <span data-credit-open>Émettre un avoir</span>
    </ConfirmButton>
  );
}

/** « Annuler la facture » : avoir de tout le restant ; une nouvelle facture peut ensuite être émise. */
export function CancelInvoiceButton({ dossierId, invoiceNumber, remaining }: { dossierId: string; invoiceNumber: string; remaining: string }) {
  return (
    <ConfirmButton
      withForm
      title={`Annuler la facture ${invoiceNumber} ?`}
      message={
        <div className="space-y-3" data-cancel-invoice-dialog>
          <p>
            Un avoir de <strong style={{ color: "var(--admin-text)" }}>{remaining}</strong> annule ce qui reste de la facture (elle
            n&apos;est jamais supprimée). Vous pourrez ensuite corriger le Dossier et émettre une nouvelle facture.
          </p>
          <label className="block">
            <span className="block text-[12.5px] font-semibold mb-1" style={{ color: "var(--admin-text)" }}>Motif (facultatif)</span>
            <textarea name="reason" rows={2} maxLength={300} style={{ ...field, minHeight: 64 }} />
          </label>
        </div>
      }
      confirmLabel="Annuler la facture"
      onConfirm={(form): Promise<InvoiceActionResult> => cancelInvoiceAction(dossierId, form)}
      style={{ ...button, color: "var(--admin-danger)", borderColor: "#FCA5A5", background: "transparent" }}
    >
      <span data-invoice-cancel>Annuler la facture</span>
    </ConfirmButton>
  );
}
