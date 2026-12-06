import Link from "next/link";
import { requireSession } from "@/lib/session";
import { isDemoTenant } from "@/lib/demo";
import { dossierSizes, singleBookingIds } from "@/lib/queries/dossiers";
import {
  clientName,
  currentMonth,
  docStatus,
  formatCents,
  getMonthDocuments,
  monthLabel,
  monthTotals,
  parseMonth,
  rateLabel,
  shiftMonth,
} from "@/lib/invoice-ledger";
import { Card, EmptyState, GhostButton, PageHeader, StatusBadge } from "@/components/admin/ui";

export const metadata = { title: "Factures" };

const fmtDate = (d: Date) =>
  new Date(d).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Paris" });

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string | string[] }>;
}) {
  const { tenantId } = await requireSession();
  const params = await searchParams;
  const month = parseMonth(params.mois);
  const demo = await isDemoTenant(tenantId);
  const docs = await getMonthDocuments(tenantId, month, demo);
  const totals = monthTotals(docs);
  // Dossier d'une chambre : la fiche Réservation est la vue complète (ADR-0012), la fiche Dossier seulement pour 2+ chambres.
  const [sizes, singles] = await Promise.all([
    dossierSizes(tenantId, docs.map((d) => d.dossierId)),
    singleBookingIds(tenantId, docs.map((d) => d.dossierId)),
  ]);

  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const now = currentMonth();
  const hasNext = next.key <= now.key;
  const href = (key: string) => `/admin/factures?mois=${key}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Factures"
        subtitle={`${docs.length} document${docs.length > 1 ? "s" : ""} émis en ${monthLabel(month).toLowerCase()}`}
        action={
          !demo && docs.length > 0 ? (
            <div className="flex gap-2 flex-wrap">
              <GhostButton href={`/api/admin/factures/csv?mois=${month.key}`} icon="Reservations">
                Export CSV
              </GhostButton>
              <GhostButton href={`/api/admin/factures/zip?mois=${month.key}`} icon="Reservations">
                Télécharger les PDF (ZIP)
              </GhostButton>
            </div>
          ) : undefined
        }
      />

      <nav aria-label="Mois" className="flex items-center gap-2 flex-wrap">
        <GhostButton href={href(prev.key)} ariaLabel={`Mois précédent, ${monthLabel(prev)}`}>
          ← {monthLabel(prev)}
        </GhostButton>
        <span className="text-[15px] font-bold px-2" style={{ color: "var(--admin-text)" }} aria-current="date">
          {monthLabel(month)}
        </span>
        {hasNext ? (
          <GhostButton href={href(next.key)} ariaLabel={`Mois suivant, ${monthLabel(next)}`}>
            {monthLabel(next)} →
          </GhostButton>
        ) : (
          month.key !== now.key && (
            <GhostButton href="/admin/factures">Mois en cours</GhostButton>
          )
        )}
      </nav>

      {demo && (
        <p
          className="text-[13px] rounded-lg px-3.5 py-2.5"
          style={{ background: "var(--admin-surface-2)", color: "var(--admin-text-muted)" }}
        >
          <strong style={{ color: "var(--admin-text)" }}>SPÉCIMEN</strong> : ces factures n&apos;ont aucune valeur
          légale et ne s&apos;exportent pas.
        </p>
      )}

      {docs.length === 0 ? (
        <Card>
          <EmptyState
            title="Aucune facture ce mois-ci"
            example="F-2026-0001 émise le lendemain du départ, avec son PDF et un export pour votre comptable."
          >
            Les factures sont émises automatiquement au départ du voyageur (réservations directes), les avoirs
            lors d&apos;un remboursement. Elles apparaîtront ici, mois par mois.
          </EmptyState>
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto admin-scroll-cue">
              <table className="w-full text-[13.5px]" data-testid="invoice-table">
                <caption className="sr-only">Factures et avoirs de {monthLabel(month)}</caption>
                <thead>
                  <tr style={{ background: "var(--admin-surface-2)", color: "var(--admin-text-muted)" }}>
                    {["Numéro", "Date", "Client", "TTC", "Statut", ""].map((h, i) => (
                      <th
                        key={i}
                        scope="col"
                        className={`px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide ${i === 3 ? "text-right" : "text-left"}`}
                      >
                        {h || <span className="sr-only">Liens</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {docs.map((d) => {
                    const status = docStatus(d);
                    return (
                      <tr key={d.id} style={{ borderTop: "1px solid var(--admin-border-light)" }}>
                        <td className="px-4 py-3 font-semibold whitespace-nowrap" style={{ color: "var(--admin-text)" }}>
                          {d.number}
                          {d.demo && (
                            <span className="ml-2 text-[10.5px] font-bold tracking-wider" style={{ color: "var(--admin-danger)" }}>
                              SPÉCIMEN
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap" style={{ color: "var(--admin-text-muted)" }}>
                          {fmtDate(d.issuedAt)}
                        </td>
                        <td className="px-4 py-3 min-w-[160px]" style={{ color: "var(--admin-text)" }}>
                          {clientName(d)}
                          {d.snapshot.buyer.company && (
                            <span className="block text-[12px]" style={{ color: "var(--admin-text-muted)" }}>
                              {d.snapshot.buyer.guestName}
                            </span>
                          )}
                        </td>
                        <td
                          className="px-4 py-3 text-right whitespace-nowrap tabular-nums font-semibold"
                          style={{ color: "var(--admin-text)" }}
                        >
                          {formatCents(d.snapshot.totals.totalCents)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusBadge
                            status={d.kind === "credit_note" ? "completed" : d.cancelledAt ? "cancelled" : d.snapshot.paidAt ? "confirmed" : "pending"}
                            label={status}
                          />
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-right text-[13px] font-semibold">
                          <Link href={(sizes.get(d.dossierId) ?? 1) > 1 || !singles.get(d.dossierId) ? `/admin/dossiers/${d.dossierId}` : `/admin/reservations/${singles.get(d.dossierId)}`} style={{ color: "var(--admin-primary)" }}>
                            Dossier
                          </Link>
                          <span aria-hidden className="mx-2" style={{ color: "var(--admin-text-subtle)" }}>
                            ·
                          </span>
                          <a href={`/api/admin/invoices/${d.id}/pdf`} style={{ color: "var(--admin-primary)" }}>
                            PDF<span className="sr-only"> {d.number}</span>
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-5" >
            <h2 className="text-[14px] font-bold mb-3" style={{ color: "var(--admin-text)" }}>
              Totaux du mois
            </h2>
            <dl data-testid="invoice-totals" className="grid grid-cols-[1fr_auto] gap-x-8 gap-y-1.5 text-[13.5px] max-w-[420px]">
              <Row label="Total HT" value={formatCents(totals.htCents)} />
              {totals.byRate.map((r) => (
                <Row key={r.rate} label={`TVA ${rateLabel(r.rate)} (sur ${formatCents(r.htCents)} HT)`} value={formatCents(r.vatCents)} />
              ))}
              {totals.byRate.length === 0 && <Row label="TVA" value={formatCents(0)} />}
              <Row label="Taxe de séjour (hors TVA)" value={formatCents(totals.touristTaxCents)} />
              <Row label="Total TTC" value={formatCents(totals.totalCents)} strong />
            </dl>
            <p className="text-[12px] mt-3" style={{ color: "var(--admin-text-subtle)" }}>
              Les avoirs sont déduits des totaux.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <>
      <dt style={{ color: strong ? "var(--admin-text)" : "var(--admin-text-muted)", fontWeight: strong ? 700 : 400 }}>{label}</dt>
      <dd className="text-right tabular-nums" style={{ color: "var(--admin-text)", fontWeight: strong ? 700 : 500 }}>
        {value}
      </dd>
    </>
  );
}
