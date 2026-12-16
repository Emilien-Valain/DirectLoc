import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PublicLayout from "@/components/public/PublicLayout";
import TermsNotice from "@/components/public/TermsNotice";
import { requireTenant, type TenantConfig } from "@/lib/tenant-context";
import { tenantIcons } from "@/lib/seo";
import { paymentTerms } from "@/lib/legal-documents";
import { loadPaymentLink } from "@/lib/payment-link";
import { payWithLink } from "@/lib/actions/payment-link-public";
import type { PaymentLinkState } from "@/lib/payment-link-state";
import { formatEuros } from "@/lib/utils";

// Lien personnel : rien à indexer.
export async function generateMetadata(): Promise<Metadata> {
  const icons = tenantIcons(((await requireTenant()).config ?? {}) as TenantConfig);
  return { title: "Paiement de votre réservation", robots: { index: false, follow: false }, ...(icons ? { icons } : {}) };
}

/** Lien qui ne permet plus de payer : pourquoi, en une phrase. */
const CLOSED: Record<Exclude<PaymentLinkState, "payable">, { status: string; good: boolean; text: string }> = {
  paid: { status: "Déjà payée", good: true, text: "Cette réservation est déjà payée. Merci !" },
  settled: { status: "Déjà réglée", good: true, text: "Cette réservation est déjà réglée auprès de l'établissement." },
  cancelled: { status: "Annulée", good: false, text: "Cette réservation a été annulée." },
  nothing_due: { status: "Rien à payer", good: true, text: "Il n'y a rien à payer en ligne pour cette réservation." },
  stripe_missing: { status: "Paiement indisponible", good: false, text: "Le paiement en ligne n'est pas disponible pour le moment." },
};

const formatDate = (d: Date) => d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export default async function PayerPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ erreur?: string }>;
}) {
  const [{ token }, { erreur }, tenant] = await Promise.all([params, searchParams, requireTenant()]);
  const link = await loadPaymentLink(tenant.id, token);
  if (!link) notFound();
  const config = (tenant.config ?? {}) as TenantConfig;
  const closed = link.state === "payable" ? null : CLOSED[link.state];
  const nights = Math.round((link.checkOut.getTime() - link.checkIn.getTime()) / 86_400_000);
  const terms = paymentTerms(tenant);

  // ph-no-capture : exclu du replay PostHog (données de réservation).
  return (
    <PublicLayout>
      <section className="s-page s-confirm ph-no-capture" data-testid="payment-link-page">
        <div className="s-confirm-card">
          <p className={`s-status ${closed ? (closed.good ? "is-good" : "is-warn") : "is-warn"}`} data-testid="payment-link-status">
            {closed ? closed.status : "En attente de paiement"}
          </p>
          <h1 className="s-h1">{closed ? closed.text : `${link.guestFirstName.trim() || link.guestName}, votre réservation vous attend`}</h1>
          {!closed && (
            <p className="s-prose">Réglez votre séjour en ligne, par carte, en toute sécurité.</p>
          )}
          <dl className="s-rows">
            <div className="s-row">
              <dt>Arrivée</dt>
              <dd>{formatDate(link.checkIn)}</dd>
            </div>
            <div className="s-row">
              <dt>Départ</dt>
              <dd>{formatDate(link.checkOut)}</dd>
            </div>
            <div className="s-row">
              <dt>Durée</dt>
              <dd>{nights} nuit{nights > 1 ? "s" : ""}</dd>
            </div>
            {link.rooms.map((r, i) => (
              <div className="s-row" key={i} data-testid="payment-link-room">
                <dt>
                  {r.name} · {r.guests} pers.
                </dt>
                <dd>{formatEuros(r.total)}</dd>
              </div>
            ))}
            {!closed && (
              <div className="s-row">
                <dt>Total à payer</dt>
                <dd data-testid="payment-link-amount">{formatEuros(link.amount)}</dd>
              </div>
            )}
          </dl>
          {erreur && !closed && (
            <p className="s-note is-warn" role="alert" data-testid="payment-link-error">
              Le paiement en ligne est momentanément indisponible. Réessayez dans quelques minutes.
            </p>
          )}
          {!closed && (
            <form action={payWithLink.bind(null, token)} style={{ width: "100%" }}>
              <button type="submit" className="s-btn s-btn-block" data-testid="payment-link-pay">
                Payer {formatEuros(link.amount)}
              </button>
              {terms && <TermsNotice summary={terms.summary} />}
            </form>
          )}
          {closed && (config.phone || config.email) && (
            <p className="s-prose">
              Une question ? Contactez-nous :{" "}
              {config.phone && <a href={`tel:${config.phone}`}>{config.phone}</a>}
              {config.phone && config.email && " · "}
              {config.email && <a href={`mailto:${config.email}`}>{config.email}</a>}
            </p>
          )}
        </div>
      </section>
    </PublicLayout>
  );
}
