import Link from "next/link";
import { db } from "@/lib/db";
import { HOTEL_TIME_ZONE } from "@/lib/date-windows";
import { isDemoTenant } from "@/lib/demo";
import { StatusBanner } from "@/components/admin/ui";
import { isUuid } from "@/lib/validation";
import { getDossierInvoices, invoiceEligibility } from "@/lib/invoices";
import { creditableCents, creditGroups } from "@/lib/credit-note";
import { formatCents } from "@/lib/invoice-snapshot";
import { DossierBillingForm } from "@/components/admin/DossierForms";
import { CancelInvoiceButton, CreditNoteButton, IssueInvoiceButton, ResendInvoiceButton } from "@/components/admin/InvoiceActions";

/**
 * Cartes « Facturation » (destinataire) et « Facture » (facture, avoirs, émission) d'un Dossier.
 * Partagées par la fiche Dossier et par la fiche Réservation d'un Dossier d'une seule chambre
 * (`returnBookingId` : l'enregistrement du destinataire revient alors sur la fiche Réservation).
 */
export async function DossierInvoicing({
  tenantId,
  dossierId,
  returnBookingId,
  flash,
}: {
  tenantId: string;
  dossierId: string;
  returnBookingId?: string;
  /** `?facture=` de l'URL : résultat de l'envoi à l'émission. */
  flash?: string;
}) {
  if (!isUuid(dossierId)) return null;
  const [dossier, documents, eligibility] = await Promise.all([
    db.query.dossiers.findFirst({
      where: (d, { and, eq }) => and(eq(d.id, dossierId), eq(d.tenantId, tenantId)),
      columns: { id: true, guestName: true, guestEmail: true, billingCompany: true, billingAddress: true, billingVatNumber: true },
    }),
    getDossierInvoices(tenantId, dossierId),
    invoiceEligibility(tenantId, dossierId),
  ]);
  if (!dossier) return null;
  // Facture en vigueur (au plus une) ; les factures annulées et les avoirs restent listés (ADR-0014).
  const invoice = documents.find((d) => d.kind === "invoice" && !d.cancelledAt);
  const invoiceIssued = !!invoice;
  const creditable = invoice
    ? creditableCents(creditGroups(invoice.snapshot, documents.filter((d) => d.creditsInvoiceId === invoice.id).map((d) => d.snapshot)))
    : 0;
  return (
    <>
      {flash === "envoyee" && (
        <StatusBanner variant="success">
          <span data-invoice-flash>Facture émise et envoyée au voyageur.</span>
        </StatusBanner>
      )}
      {flash === "sans-email" && (
        <StatusBanner variant="warning">
          <span data-invoice-flash>Facture émise, l&apos;email n&apos;a pas pu partir : utilisez « Renvoyer par email ».</span>
        </StatusBanner>
      )}
      <Card label="Facturation">
        <Row
          label="Facturé à"
          value={<span data-billing-to>{dossier.billingCompany ?? dossier.guestName}</span>}
        />
        {dossier.billingCompany && (
          <>
            <Row label="Adresse" value={<span className="whitespace-pre-line" data-billing-address>{dossier.billingAddress}</span>} />
            {dossier.billingVatNumber && <Row label="N° de TVA" value={<span data-billing-vat>{dossier.billingVatNumber}</span>} />}
          </>
        )}
        <div className="px-4 sm:px-5 pt-2">
          {invoiceIssued ? (
            <p className="text-[12.5px]" style={{ color: "var(--admin-text-subtle)" }} data-billing-locked>
              Facture émise : le destinataire ne se modifie plus.
            </p>
          ) : (
            <DossierBillingForm
              returnBookingId={returnBookingId}
              dossierId={dossier.id}
              company={dossier.billingCompany}
              address={dossier.billingAddress}
              vatNumber={dossier.billingVatNumber}
            />
          )}
        </div>
      </Card>

      <Card label={invoice ? "Facture émise" : documents.length > 0 ? "Factures et avoirs" : "Facture"}>
        {documents.length > 0 && (
          <ul className="px-4 sm:px-5 mb-2 divide-y" style={{ borderColor: "var(--admin-border)" }} data-invoice-docs>
            {documents.map((doc) => {
              const credit = doc.kind === "credit_note";
              return (
                <li
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
                  data-invoice-doc={doc.number}
                  data-invoice-kind={doc.kind}
                >
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold" style={{ color: "var(--admin-text)" }}>
                      {credit ? "Avoir" : "Facture"} {doc.number}
                      {!credit && doc.cancelledAt && (
                        <span className="ml-2 text-[11.5px] font-semibold uppercase" style={{ color: "var(--admin-danger)", letterSpacing: "0.04em" }} data-invoice-cancelled>
                          Annulée
                        </span>
                      )}
                    </span>
                    <span className="block text-[12px]" style={{ color: "var(--admin-text-subtle)" }}>
                      {new Date(doc.issuedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: HOTEL_TIME_ZONE })}
                      {credit && doc.snapshot.creditReason ? <> · <span data-credit-reason>{doc.snapshot.creditReason}</span></> : null}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="text-[13px] font-semibold tabular-nums" style={{ color: credit ? "var(--admin-danger)" : "var(--admin-text)" }} data-invoice-amount>
                      {formatCents(doc.snapshot.totals.totalCents)}
                    </span>
                    <a
                      href={`/api/admin/invoices/${doc.id}/pdf`}
                      download={`${credit ? "avoir" : "facture"}-${doc.number}.pdf`}
                      {...(doc.id === invoice?.id ? { "data-invoice-download": true } : { "data-invoice-doc-download": true })}
                      className="inline-flex items-center min-h-[40px] px-3 rounded-lg text-[13px] font-semibold"
                      style={{ border: "1px solid var(--admin-border)", background: "var(--admin-surface)", color: "var(--admin-text)" }}
                      aria-label={`Télécharger ${credit ? "l'avoir" : "la facture"} ${doc.number}`}
                    >
                      Télécharger
                    </a>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {invoice ? (
          <>
            <Row label="Numéro" value={<span data-invoice-number>{invoice.number}</span>} />
            {creditable < invoice.snapshot.totals.totalCents && (
              <Row label="Reste après avoirs" value={<span data-invoice-remaining>{formatCents(creditable)}</span>} />
            )}
            <div className="flex flex-wrap items-center gap-2 px-4 sm:px-5 pt-2">
              <ResendInvoiceButton dossierId={dossier.id} email={invoice.snapshot.buyer.email} />
              {creditable > 0 && (
                <>
                  <CreditNoteButton dossierId={dossier.id} invoiceNumber={invoice.number} remaining={formatCents(creditable)} />
                  <CancelInvoiceButton dossierId={dossier.id} invoiceNumber={invoice.number} remaining={formatCents(creditable)} />
                </>
              )}
            </div>
          </>
        ) : eligibility.ok ? (
          <div className="px-4 sm:px-5">
            <p className="text-[12.5px] mb-2.5" style={{ color: "var(--admin-text-subtle)" }}>
              Émise automatiquement au lendemain du départ et jointe à l&apos;email de remerciement. « Émettre maintenant » l&apos;envoie aussitôt au voyageur.
            </p>
            <IssueInvoiceButton
              dossierId={dossier.id}
              returnBookingId={returnBookingId}
              buyer={dossier.billingCompany ?? dossier.guestName}
              email={dossier.guestEmail?.trim() || null}
              demo={await isDemoTenant(tenantId)}
            />
          </div>
        ) : (
          <p className="px-4 sm:px-5 text-[13px] leading-[1.5]" style={{ color: "var(--admin-text-muted)" }} data-invoice-blocked={eligibility.reason}>
            {eligibility.reason === "incomplete" ? (
              <>
                Aucune facture ne peut être émise : il manque {eligibility.missing?.join(", ")}.{" "}
                <Link href="/admin/parametres?tab=documents" className="underline underline-offset-4" style={{ color: "var(--admin-primary)" }}>
                  Compléter dans les Paramètres
                </Link>
              </>
            ) : eligibility.reason === "disabled" ? (
              "La facturation DirectLoc est désactivée dans vos paramètres : aucune facture n'est émise ici."
            ) : eligibility.reason === "ota" ? (
              "Réservation Airbnb ou Booking : la plateforme émet elle-même la facture."
            ) : eligibility.reason === "refunded" ? (
              "Séjour entièrement remboursé avant l'émission : rien à facturer (montant net 0 €)."
            ) : (
              "Aucune chambre confirmée à facturer dans ce Dossier."
            )}
          </p>
        )}
      </Card>
    </>
  );
}

export function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section
      className="py-4"
      style={{
        background: "var(--admin-surface)",
        border: "1px solid var(--admin-border)",
        borderRadius: "var(--admin-radius)",
      }}
    >
      <h2 className="text-[12px] font-bold uppercase px-4 sm:px-5 mb-2.5" style={{ color: "var(--admin-text-muted)", letterSpacing: "0.06em" }}>
        {label}
      </h2>
      {children}
    </section>
  );
}

export function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between items-center gap-3 px-4 sm:px-5 py-1.5">
      <span className="text-[13px] flex-shrink-0" style={{ color: "var(--admin-text-muted)" }}>
        {label}
      </span>
      <span className="text-[13px] font-semibold text-right min-w-0 break-words" style={{ color: "var(--admin-text)" }}>
        {value}
      </span>
    </div>
  );
}
