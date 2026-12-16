import { countryName } from "@/lib/countries";
import { formatEuros } from "@/lib/utils";
import { notFound } from "next/navigation";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import {
  getBookingByIdAndTenant,
  getLatestPayment,
  completeFinishedStays,
} from "@/lib/queries/bookings";
import { confirmBooking, cancelBooking, setBookingPaid } from "@/lib/actions/bookings";
import { getBookingDossier } from "@/lib/queries/dossiers";
import { getDossierBounces } from "@/lib/email-bounces";
import { paymentLinkPanel } from "@/lib/payment-link";
import { PaymentLinkPanel } from "@/components/admin/PaymentLinkPanel";
import { EmailBounceBanners } from "@/components/admin/EmailBounceBanners";
import ReservationPdfActions from "@/components/admin/ReservationPdfActions";
import { ConfirmButton } from "@/components/admin/ConfirmButton";
import { openCheckoutDeadline } from "@/lib/checkout-window";
import { HOTEL_TIME_ZONE } from "@/lib/date-windows";
import { getBookingLines } from "@/lib/queries/extras";
import { balanceDue, grandTotal } from "@/lib/extras";
import { ChannelTag, PrimaryButton, StatusBadge, StatusBanner } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { getDossierRefunds, hasOpenDispute, refundedTotal } from "@/lib/refunds";
import { cancellationRefund, cents, refundSuggestion, uniqueShortcuts } from "@/lib/refund-amounts";
import { CancelRefundFields, RefundButton } from "@/components/admin/RefundForms";
import { DossierInvoicing } from "@/components/admin/DossierInvoicing";

// Statut du paiement en ligne → libellé hôte + couleur de badge (palette des statuts).
const PAYMENT_LABEL: Record<string, { label: string; tone: string }> = {
  paid: { label: "Payé en ligne", tone: "confirmed" },
  pending: { label: "Paiement en cours", tone: "pending" },
  failed: { label: "Paiement échoué", tone: "cancelled" },
  expired: { label: "Paiement non abouti", tone: "cancelled" },
  refunded: { label: "Remboursé", tone: "completed" },
};

export const metadata = { title: "Réservation" };

export default async function ReservationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ enregistree?: string; annulee?: string; modifiee?: string; rembourse?: string; facturation?: string; facture?: string; lien?: string }>;
}) {
  const { id } = await params;
  const { enregistree, annulee, modifiee, rembourse, facturation, facture, lien } = await searchParams;
  const { tenantId } = await requireSession();
  await completeFinishedStays(tenantId);
  const [reservation, payment, dossier] = await Promise.all([
    getBookingByIdAndTenant(id, tenantId),
    getLatestPayment(id, tenantId),
    getBookingDossier(id, tenantId),
  ]);
  if (!reservation) notFound();
  const [extraLines, bounces, dossierLinkPanel] = await Promise.all([
    getBookingLines(id),
    getDossierBounces(tenantId, reservation.dossierId),
    paymentLinkPanel(tenantId, reservation.dossierId),
  ]);
  // Dossier de plusieurs chambres (ADR-0012) : le paiement en ligne couvre toutes les chambres.
  // Il ne se lit donc pas chambre par chambre : reste à payer et trop-perçu sont sur la fiche du Dossier.
  const group = dossier && dossier.size > 1 ? dossier : null;
  const dossierHref = group ? `/admin/dossiers/${group.id}` : "";
  // Lien de paiement : sur la fiche du Dossier quand il a plusieurs chambres.
  const linkPanel = group ? null : dossierLinkPanel;
  // Remboursements du paiement en ligne (PRD Remboursements) : encaissé net = payé − remboursé.
  // Remboursable depuis l'app seulement avec la référence Stripe (payment_intent) du paiement.
  const onlinePaid = payment?.status === "paid";
  const [refundRows, dispute, dossierRow] = onlinePaid
    ? await Promise.all([
        getDossierRefunds(tenantId, reservation.dossierId),
        hasOpenDispute(tenantId, reservation.dossierId),
        db.query.dossiers.findFirst({
          where: (d, { and, eq }) => and(eq(d.id, reservation.dossierId), eq(d.tenantId, tenantId)),
          columns: { cancellationLevel: true, checkIn: true },
        }),
      ])
    : [[], false, undefined];
  const netPaid = onlinePaid ? Math.max(0, cents(payment!.amount) - cents(refundedTotal(refundRows))) : 0;
  const refundable = payment?.stripePaymentId ? netPaid : 0;
  const lastRefund = refundRows.at(-1);
  const paidOnline = onlinePaid && !group ? netPaid / 100 : 0;
  // Reste à payer : Extras ajoutés après le paiement en ligne, réglés sur place (ADR-0010).
  const balance =
    reservation.status === "cancelled" ? 0 : balanceDue(parseFloat(reservation.totalPrice), paidOnline, reservation.paidAt);
  // Annulée alors que l'argent est encaissé (annulation par l'hôte, ou paiement
  // arrivé après l'annulation via le webhook) : DirectLoc ne rembourse jamais seul.
  const paidAfterCancel = reservation.status === "cancelled" && payment?.status === "paid" && !group && netPaid > 0;
  const paymentInfo = paidAfterCancel
    ? { label: "Payé, à rembourser", tone: "cancelled" }
    : payment && !(reservation.source === "manual" && payment.status !== "paid")
      ? PAYMENT_LABEL[payment.status]
      : undefined; // Saisie manuelle : un Lien de paiement non abouti n'empêche pas « Marquer réglé ».

  // Session Stripe encore ouverte : le webhook `expired` tranchera seul, l'hôte n'a rien à faire.
  const checkoutDeadline = openCheckoutDeadline(payment);

  const nights = Math.ceil(
    (new Date(reservation.checkOut).getTime() -
      new Date(reservation.checkIn).getTime()) /
      (1000 * 60 * 60 * 24),
  );

  return (
    <div className="space-y-6 max-w-2xl admin-fade-in">
      <Link
        href="/admin/reservations"
        className="inline-block text-[13px] font-semibold transition-colors"
        style={{ color: "var(--admin-text-muted)" }}
      >
        ← Réservations
      </Link>

      <div className="flex items-center gap-3 flex-wrap">
        <h1
          className="text-[24px] font-extrabold leading-tight"
          style={{ color: "var(--admin-text)", letterSpacing: "-0.6px" }}
        >
          {reservation.guestName}
        </h1>
        <StatusBadge status={reservation.status} />
      </div>

      <EmailBounceBanners
        bounces={bounces}
        guest={{ name: reservation.guestName, email: reservation.guestEmail, phone: reservation.guestPhone }}
        dossierId={reservation.dossierId}
        editHref={reservation.status === "pending" || reservation.status === "confirmed" ? `/admin/reservations/${id}/modifier` : null}
        withActions={false}
      />

      {group && (
        <Link
          href={dossierHref}
          data-dossier-link
          className="flex items-center justify-between gap-3 rounded-[var(--admin-radius)] px-4 py-3 min-h-[44px]"
          style={{ background: "var(--admin-primary-light)", color: "var(--admin-primary)" }}
        >
          <span className="text-[13px] leading-[1.45]">
            <strong className="font-bold">Une chambre d&apos;un Dossier de {group.size} chambres.</strong>{" "}
            Paiement, reste à payer et annulation du séjour entier : voir le Dossier.
          </span>
          <span className="text-[13px] font-semibold whitespace-nowrap">Dossier →</span>
        </Link>
      )}

      {group && reservation.status === "cancelled" && payment?.status === "paid" && (
        <StatusBanner variant="warning">
          Chambre annulée alors que le Dossier a été payé en ligne : le trop-perçu est indiqué sur la fiche du
          Dossier, d&apos;où vous pouvez le rembourser.
        </StatusBanner>
      )}

      {paidAfterCancel && (
        <StatusBanner variant="error">
          {reservation.guestName} a payé {formatEuros(payment.amount)} en ligne et la réservation est annulée :{" "}
          {formatEuros(netPaid / 100)} ne {netPaid === cents(payment.amount) ? "sont" : "sont toujours"} pas rendus
          {payment.stripePaymentId ? ` (paiement ${payment.stripePaymentId})` : ""}.{" "}
          {refundable > 0 ? (
            <Link href={`/admin/dossiers/${reservation.dossierId}`} className="underline underline-offset-2 font-semibold">
              Rembourser depuis la fiche du Dossier
            </Link>
          ) : (
            "Remboursez-le depuis votre tableau de bord Stripe."
          )}
        </StatusBanner>
      )}

      {/* Retour après action : l'hôte sait que c'est fait, et ce qui en découle. */}
      <div role="status">
        {enregistree && (
          <StatusBanner variant="success">
            Réservation enregistrée. Ces nuits ne sont plus proposées sur votre site.
          </StatusBanner>
        )}
        {lien === "envoye" && (
          <StatusBanner variant="success">
            <span data-payment-link-flash>Lien de paiement envoyé à {reservation.guestEmail}. La réservation est confirmée ; le paiement apparaîtra ici.</span>
          </StatusBanner>
        )}
        {(lien === "sans-email" || lien === "refuse") && (
          <StatusBanner variant="warning">
            <span data-payment-link-flash>
              {lien === "sans-email"
                ? "Le lien de paiement n'a pas pu partir par email : copiez-le ci-dessous et envoyez-le autrement."
                : "Le lien de paiement n'a pas été envoyé : le paiement en ligne n'est pas disponible pour ce Dossier."}
            </span>
          </StatusBanner>
        )}
        {annulee === "1" && (
          <StatusBanner variant="success">
            Réservation annulée. Un email d&apos;annulation a été envoyé à {reservation.guestEmail}.
          </StatusBanner>
        )}
        {modifiee === "1" && (
          <StatusBanner variant="success">
            Réservation modifiée. Le nouveau récapitulatif a été envoyé à {reservation.guestEmail}.
          </StatusBanner>
        )}
        {modifiee === "silence" && (
          <StatusBanner variant="success">Réservation modifiée. Aucun email envoyé au client.</StatusBanner>
        )}
        {modifiee === "sans-email" && (
          <StatusBanner variant="warning">
            Réservation modifiée, mais l&apos;email n&apos;a pas pu partir : prévenez{" "}
            {reservation.guestName} directement.
          </StatusBanner>
        )}
        {rembourse && rembourse !== "echec" && lastRefund && (
          <StatusBanner variant={rembourse === "1" ? "success" : "warning"}>
            <span data-refund-banner>
              Remboursement de {formatEuros(lastRefund.amount)} {lastRefund.status === "succeeded" ? "effectué" : "en cours"}.{" "}
              {rembourse === "1"
                ? `${reservation.guestEmail} a été prévenu par email.`
                : `L'email n'a pas pu partir : prévenez ${reservation.guestName} directement.`}
            </span>
          </StatusBanner>
        )}
        {rembourse === "echec" && (
          <StatusBanner variant="error">
            <span data-refund-banner>
              Annulation faite, mais le remboursement n&apos;a pas pu être fait (Stripe a refusé ou est injoignable) : rien
              n&apos;a été remboursé. Réessayez depuis le bouton Rembourser de cette fiche.
            </span>
          </StatusBanner>
        )}
        {annulee === "sans-email" && (
          <StatusBanner variant="warning">
            Réservation annulée, mais l&apos;email n&apos;a pas pu partir : prévenez{" "}
            {reservation.guestName} directement.
          </StatusBanner>
        )}
      </div>

      {/* La décision d'abord (confirmer, modifier, annuler), le détail ensuite, les documents à la fin. */}
      {reservation.status === "pending" && (
        // « En attente » seul ne dit pas quoi faire : on nomme ce qui se passe et ce que fait « Confirmer ».
        <div
          data-pending-explainer
          className="rounded-[var(--admin-radius)] px-5 py-4"
          style={{ background: "#FEF9C3", border: "1px solid #FCD34D", color: "#92400E" }}
        >
          {checkoutDeadline ? (
            <>
              <p className="text-[13.5px] font-bold">Paiement en ligne en cours</p>
              <p className="text-[12.5px] leading-[1.5] mt-1">
                {reservation.guestName} est en train de payer. Sans paiement avant{" "}
                {checkoutDeadline.toLocaleTimeString("fr-FR", { timeZone: HOTEL_TIME_ZONE, hour: "2-digit", minute: "2-digit" })},
                la réservation sera annulée automatiquement et les nuits libérées.
              </p>
            </>
          ) : (
            <>
              <p className="text-[13.5px] font-bold">Pas encore confirmée : aucun paiement en ligne n&apos;est arrivé</p>
              <p className="text-[12.5px] leading-[1.5] mt-1">
                Les nuits restent bloquées pour {reservation.guestName}. Confirmez seulement si vous avez convenu
                d&apos;un autre règlement (sur place, virement, chèques-vacances). Confirmer n&apos;envoie pas
                d&apos;email au client.
              </p>
            </>
          )}
        </div>
      )}

      {(reservation.status === "pending" || reservation.status === "confirmed") && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex flex-wrap items-center gap-3">
            {reservation.status === "pending" && (
              <form action={confirmBooking.bind(null, id)}>
                <PrimaryButton type="submit" icon={null}>
                  Confirmer
                </PrimaryButton>
              </form>
            )}
            {/* Pendant un paiement en ligne, le prix ne doit pas bouger : la modification attend. */}
            {checkoutDeadline ? (
              <p className="text-[12.5px]" style={{ color: "var(--admin-text-subtle)" }}>
                Modifiable une fois le paiement en ligne terminé ou expiré.
              </p>
            ) : (
              <Link href={`/admin/reservations/${id}/modifier`} className="admin-btn admin-btn--ghost">
                Modifier
              </Link>
            )}
            {reservation.status === "confirmed" && (
              <p className="text-[12.5px]" style={{ color: "var(--admin-text-subtle)" }}>
                Passera automatiquement en « Terminée » après le départ.
              </p>
            )}
          </div>
          <ConfirmButton
            title={group ? `Annuler la chambre « ${reservation.room?.name ?? "Chambre"} » ?` : `Annuler la réservation de ${reservation.guestName} ?`}
            message={
              <>
                {group && "Seule cette chambre est annulée : les autres chambres du Dossier restent réservées. "}
                La chambre sera libérée et un email d&apos;annulation sera envoyé à{" "}
                <strong style={{ color: "var(--admin-text)" }}>{reservation.guestEmail}</strong>.
                Cette action est définitive.
                {/* La vraie question de l'hôte : y a-t-il de l'argent à rendre ? */}
                {refundable > 0 && !dispute ? (
                  <CancelRefundFields
                    guestEmail={reservation.guestEmail}
                    refundable={refundable}
                    {...cancellationRefund({
                      level: dossierRow?.cancellationLevel,
                      checkIn: dossierRow?.checkIn ?? reservation.checkIn,
                      now: new Date(),
                      base: group ? cents(reservation.totalPrice) : refundable,
                      baseLabel: group ? "Prix de la chambre" : "Tout le paiement",
                      refundable,
                    })}
                  />
                ) : (
                  <span
                    data-refund-note
                    className="block mt-3 px-3 py-2 rounded-lg text-[12.5px] leading-[1.5]"
                    style={{ background: "var(--admin-surface-2)", color: "var(--admin-text-muted)" }}
                  >
                    {dispute ? (
                      "Litige en cours sur le paiement : répondez-y d'abord, rien n'est remboursé."
                    ) : onlinePaid && netPaid > 0 ? (
                      <>
                        <strong>{reservation.guestName} a payé {formatEuros(payment!.amount)} en ligne.</strong>{" "}
                        L&apos;annulation ne le rembourse pas : faites-le depuis votre tableau de bord Stripe.
                      </>
                    ) : onlinePaid ? (
                      "Le paiement en ligne est déjà entièrement remboursé."
                    ) : reservation.paidAt ? (
                      <>
                        Vous avez noté un règlement le{" "}
                        {new Date(reservation.paidAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: HOTEL_TIME_ZONE })} :
                        remboursez-le vous-même si nécessaire.
                      </>
                    ) : (
                      "Aucun paiement à rembourser."
                    )}
                  </span>
                )}
              </>
            }
            cancelLabel="Garder"
            confirmLabel="Annuler la réservation"
            onConfirm={cancelBooking.bind(null, id)}
            withForm
            style={{
              padding: "9px 18px",
              background: "transparent",
              color: "var(--admin-danger)",
              border: "1px solid #FCA5A5",
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Annuler la réservation
          </ConfirmButton>
        </div>
      )}

      <div
        style={{
          background: "var(--admin-surface)",
          border: "1px solid var(--admin-border)",
          borderRadius: "var(--admin-radius)",
        }}
      >
        <Section label="Séjour">
          <Row label="Chambre" value={reservation.room?.name ?? "—"} />
          <Row
            label="Arrivée"
            value={new Date(reservation.checkIn).toLocaleDateString("fr-FR", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            })}
          />
          <Row
            label="Départ"
            value={new Date(reservation.checkOut).toLocaleDateString("fr-FR", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            })}
          />
          <Row label="Durée" value={`${nights} nuit${nights > 1 ? "s" : ""}`} />
          <Row
            label="Voyageurs"
            value={`${reservation.guestCount} personne${reservation.guestCount > 1 ? "s" : ""}${reservation.childCount > 0 ? ` dont ${reservation.childCount} enfant${reservation.childCount > 1 ? "s" : ""}` : ""}`}
          />
        </Section>

        <Section label="Client">
          <Row label="Nom" value={reservation.guestName} />
          <Row
            label="Email"
            value={<ContactLink href={`mailto:${reservation.guestEmail}`}>{reservation.guestEmail}</ContactLink>}
          />
          {reservation.guestPhone && (
            <Row
              label="Téléphone"
              value={
                <ContactLink href={`tel:${reservation.guestPhone.replace(/[^\d+]/g, "")}`}>
                  {reservation.guestPhone}
                </ContactLink>
              }
            />
          )}
          {reservation.guestAddress && <Row label="Adresse" value={reservation.guestAddress} />}
          {reservation.guestCountry && <Row label="Pays" value={countryName(reservation.guestCountry)} />}
        </Section>

        <Section label="Paiement">
          {extraLines.length > 0 && (
            <>
              <Row
                label="Hébergement"
                value={formatEuros(grandTotal(parseFloat(reservation.totalPrice), extraLines.map((l) => ({ total: -l.total }))))}
              />
              {extraLines.map((l) => (
                <Row
                  key={l.id}
                  // Taxe en % : prix moyen arrondi, le détail « q × prix » ne tomberait pas juste.
                  label={l.kind !== "tax" && l.quantity > 1 ? `${l.label} (${l.quantity} × ${formatEuros(l.unitPrice)})` : l.label}
                  value={l.exempt ? "Exonérée" : l.total === 0 ? "Offert" : formatEuros(l.total)}
                />
              ))}
            </>
          )}
          <Row label="Total" value={formatEuros(reservation.totalPrice)} />
          {balance > 0 && (
            <Row
              label="Reste à payer"
              value={
                <span className="inline-flex items-center gap-2 flex-wrap justify-end" data-balance-due>
                  <span style={{ color: "#92400E" }}>
                    Payé {formatEuros(paidOnline)} en ligne · reste {formatEuros(balance)}
                  </span>
                  <form action={setBookingPaid.bind(null, id, true)}>
                    <button
                      type="submit"
                      className="admin-btn"
                      style={{ padding: "5px 10px", fontSize: 12.5, color: "var(--admin-primary)", background: "var(--admin-primary-light)", border: "none" }}
                    >
                      Marquer réglé
                    </button>
                  </form>
                </span>
              }
            />
          )}
          <Row
            label="Règlement"
            value={
              group ? (
                <Link href={dossierHref} className="underline underline-offset-2" style={{ color: "var(--admin-primary)" }}>
                  {payment?.status === "paid" ? "Payé en ligne avec le Dossier" : "Voir le Dossier"}
                </Link>
              ) : paymentInfo && !(reservation.paidAt && paidOnline > 0 && reservation.status !== "cancelled") ? (
                <StatusBadge status={paymentInfo.tone} label={paymentInfo.label} />
              ) : reservation.paidAt ? (
                <span className="inline-flex items-center gap-2">
                  <StatusBadge
                    status="confirmed"
                    label={`Réglé le ${new Date(reservation.paidAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: HOTEL_TIME_ZONE })}`}
                  />
                  <form action={setBookingPaid.bind(null, id, false)}>
                    {/* « Annuler » ici se confondait avec « Annuler la réservation » plus bas. */}
                    <button type="submit" className="text-[12px] underline underline-offset-2 py-1.5" style={{ color: "var(--admin-text-muted)" }}>
                      Pas encore réglé
                    </button>
                  </form>
                </span>
              ) : reservation.status === "cancelled" ? (
                <StatusBadge status="completed" label="Rien à régler" />
              ) : reservation.source === "manual" ? (
                <span className="inline-flex items-center gap-2">
                  <StatusBadge status="pending" label="À régler avec le client" />
                  <form action={setBookingPaid.bind(null, id, true)}>
                    <button
                      type="submit"
                      className="admin-btn"
                      style={{ padding: "5px 10px", fontSize: 12.5, color: "var(--admin-primary)", background: "var(--admin-primary-light)", border: "none" }}
                    >
                      Marquer réglé
                    </button>
                  </form>
                </span>
              ) : (
                <StatusBadge status="completed" label="Aucun paiement enregistré" />
              )
            }
          />
          {linkPanel && <PaymentLinkPanel dossierId={reservation.dossierId} surface="booking" {...linkPanel} />}
          {onlinePaid && !group && (
            <div className="flex items-center justify-end gap-2 flex-wrap px-4 sm:px-5 py-1.5" data-refund-actions>
              {refundable > 0 || dispute ? (
                <RefundButton
                  dossierId={reservation.dossierId}
                  returnBookingId={id}
                  refundable={refundable}
                  guestEmail={reservation.guestEmail}
                  disabledReason={dispute ? "Litige en cours, répondez-y d'abord." : undefined}
                  defaultAmount={0}
                  shortcuts={uniqueShortcuts([
                    refundSuggestion(dossierRow?.cancellationLevel, dossierRow?.checkIn ?? reservation.checkIn, new Date(), cents(payment!.amount), refundable),
                    { label: "Tout le restant", amount: refundable },
                  ])}
                />
              ) : (
                <span className="text-[12.5px]" style={{ color: "var(--admin-text-muted)" }}>
                  {payment?.stripePaymentId ? "Paiement entièrement remboursé." : "Sans référence Stripe : remboursez depuis votre tableau de bord Stripe."}
                </span>
              )}
            </div>
          )}
          <Row label="Origine" value={<ChannelTag channel={reservation.source} />} />
        </Section>

        {reservation.notes && (
          <Section label="Notes">
            <p
              className="text-[13px] px-5 pb-4"
              style={{ color: "var(--admin-text)" }}
            >
              {reservation.notes}
            </p>
          </Section>
        )}
      </div>

      {/* Facturation (ADR-0014) : portée par le Dossier. Une chambre = mêmes cartes que sur la fiche Dossier. */}
      {group ? (
        <Link
          href={dossierHref}
          data-invoicing-link
          className="flex items-center justify-between gap-3 rounded-[var(--admin-radius)] px-4 py-3 min-h-[44px]"
          style={{ background: "var(--admin-surface)", border: "1px solid var(--admin-border)", color: "var(--admin-text-muted)" }}
        >
          <span className="text-[13px] leading-[1.45]">
            <strong className="font-bold" style={{ color: "var(--admin-text)" }}>Facturation :</strong> sur la fiche du Dossier
          </span>
          <span className="text-[13px] font-semibold whitespace-nowrap" style={{ color: "var(--admin-primary)" }}>Dossier →</span>
        </Link>
      ) : (
        <>
          {facturation === "1" && (
            <StatusBanner variant="success">
              <span data-billing-flash>Destinataire de la facture enregistré.</span>
            </StatusBanner>
          )}
          <DossierInvoicing tenantId={tenantId} dossierId={reservation.dossierId} returnBookingId={id} flash={facture} />
        </>
      )}

      <ReservationPdfActions bookingId={id} />
    </div>
  );
}

function Section({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="py-4"
      style={{ borderTop: "1px solid var(--admin-border-light)" }}
    >
      <p
        className="text-[12px] font-bold uppercase px-5 mb-3"
        style={{
          color: "var(--admin-text-muted)",
          letterSpacing: "0.06em",
        }}
      >
        {label}
      </p>
      {children}
    </div>
  );
}

function ContactLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      className="underline underline-offset-2 decoration-[var(--admin-border)] hover:decoration-current break-all"
      style={{ color: "var(--admin-primary)" }}
    >
      {children}
    </a>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between items-center gap-4 px-5 py-1.5">
      <span className="text-[13px]" style={{ color: "var(--admin-text-muted)" }}>
        {label}
      </span>
      <span
        className="text-[13px] font-semibold text-right"
        style={{ color: "var(--admin-text)" }}
      >
        {value}
      </span>
    </div>
  );
}
