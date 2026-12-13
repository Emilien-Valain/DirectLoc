import Link from "next/link";
import { StatusBanner } from "@/components/admin/ui";
import { BounceActions, BounceFlash } from "@/components/admin/BounceActions";
import { BOUNCE_LABELS } from "@/lib/email-kinds";
import type { DossierBounce } from "@/lib/email-bounces";
import { HOTEL_TIME_ZONE } from "@/lib/date-windows";

const when = (d: Date) =>
  new Date(d).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: HOTEL_TIME_ZONE });

/**
 * Un bandeau rouge par email refusé (table `email_bounces`). Fiche Dossier : « Renvoyer … » et
 * « Marquer comme traité » ; fiche réservation : lien vers la fiche Dossier, où se font les actions.
 * Refus permanent (adresse invalide) : lien « Corriger l'email » vers la modification de la réservation.
 */
export function EmailBounceBanners({
  bounces,
  guest,
  dossierId,
  editHref,
  withActions,
}: {
  bounces: DossierBounce[];
  guest: { name: string; email: string; phone: string | null };
  dossierId: string;
  /** Modification d'une réservation du Dossier (l'email du voyageur s'y corrige). */
  editHref: string | null;
  withActions: boolean;
}) {
  if (bounces.length === 0) return withActions ? <BounceFlash /> : null;
  return (
    <>
      {withActions && <BounceFlash />}
      {bounces.map((b) => {
        const label = BOUNCE_LABELS[b.kind];
        return (
          <div key={b.id} role="alert" data-email-bounced={b.kind}>
            <StatusBanner variant="error">
              Email non délivré · {label.name} · le {when(b.bouncedAt)} : la messagerie de {guest.email}{" "}
              {b.transient ? "l'a bloqué (filtre anti-spam, l'adresse est valide)" : "l'a refusé (adresse peut-être inexistante)"}. Prévenez{" "}
              {guest.name} directement
              {guest.phone ? ` (${guest.phone})` : ""}
              {b.transient ? ", puis renvoyez l'email (après qu'il a ajouté l'expéditeur à ses contacts)." : ", corrigez son adresse, puis renvoyez l'email."}
              {b.reason && (
                <span className="block mt-1 font-normal opacity-80" data-email-bounce-reason>
                  Réponse du serveur : {b.reason}
                </span>
              )}
              <span className="flex flex-wrap items-center gap-3 mt-2">
                {!b.transient && editHref && (
                  <Link href={editHref} className="underline" data-email-bounce-edit>
                    Corriger l&apos;email
                  </Link>
                )}
                {withActions ? (
                  <BounceActions bounceId={b.id} resendLabel={`Renvoyer ${label.resend}`} />
                ) : (
                  <Link href={`/admin/dossiers/${dossierId}`} className="underline" data-email-bounce-dossier>
                    Renvoyer depuis la fiche Dossier
                  </Link>
                )}
              </span>
            </StatusBanner>
          </div>
        );
      })}
    </>
  );
}
