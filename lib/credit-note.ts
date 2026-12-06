// Avoir (issue Facturation 05, ADR-0014) : ventilation d'un montant crédité au prorata de ce qui
// reste à créditer sur chaque taux de la facture. Fonctions pures, sans base de données.
//
// Convention : un avoir porte des montants NÉGATIFS (lignes, HT, TVA, TTC, total), comme dans les
// logiciels de comptabilité français : facture + avoirs = chiffre d'affaires net, sans changer de signe.

import { formatVatRate } from "@/lib/invoicing";
import { invoiceTotals, type InvoiceSnapshot, type SnapshotLine } from "@/lib/invoice-snapshot";

/** Ce qu'une facture porte sur un taux (ou sur la taxe de séjour), et ce qui en reste à créditer. */
export type CreditGroup = {
  key: string;
  /** Taux de TVA ; `null` = taxe de séjour (hors champ). Franchise : 0 (un seul groupe « Prestations »). */
  rate: number | null;
  label: string;
  billedCents: number;
  creditedCents: number;
  remainingCents: number;
};

const TAX = "tax";

function groupOf(line: SnapshotLine, regime: InvoiceSnapshot["seller"]["vatRegime"]): { key: string; rate: number | null } {
  if (line.kind === "tax" || line.vatRate === null) return { key: TAX, rate: null };
  if (regime !== "assujetti") return { key: "all", rate: 0 };
  return { key: `r${Math.round(line.vatRate * 100)}`, rate: line.vatRate };
}

/**
 * Groupes de la facture (un par taux, puis la taxe de séjour) avec le déjà-crédité par ses avoirs.
 * Les lignes d'un avoir sont négatives : crédité = − somme.
 */
export function creditGroups(invoice: InvoiceSnapshot, credits: InvoiceSnapshot[]): CreditGroup[] {
  return groupLines(
    invoice.rooms.flatMap((r) => r.lines),
    invoice.seller.vatRegime,
    credits.flatMap((c) => c.rooms.flatMap((r) => r.lines)),
  );
}

function groupLines(billed: SnapshotLine[], regime: InvoiceSnapshot["seller"]["vatRegime"], creditLines: SnapshotLine[]): CreditGroup[] {
  const map = new Map<string, CreditGroup>();
  for (const line of billed) {
    const { key, rate } = groupOf(line, regime);
    const g = map.get(key) ?? {
      key,
      rate,
      label: key === TAX ? "Taxe de séjour" : rate === 0 && regime !== "assujetti" ? "Prestations" : `Prestations à ${formatVatRate(rate!)} % de TVA`,
      billedCents: 0,
      creditedCents: 0,
      remainingCents: 0,
    };
    g.billedCents += line.totalCents;
    map.set(key, g);
  }
  for (const line of creditLines) {
    const g = map.get(groupOf(line, regime).key);
    if (g) g.creditedCents -= line.totalCents;
  }
  const groups = [...map.values()].map((g) => ({ ...g, remainingCents: Math.max(0, g.billedCents - g.creditedCents) }));
  // Taux croissants, la taxe de séjour en dernier (même ordre que les totaux de la facture).
  return groups.sort((a, b) => (a.rate === null ? 1 : b.rate === null ? -1 : a.rate - b.rate));
}

/** Reste créditable de la facture : facturé − déjà crédité, en centimes. */
export const creditableCents = (groups: CreditGroup[]) => groups.reduce((n, g) => n + g.remainingCents, 0);

/**
 * Répartit `amountCents` au prorata du reste de chaque groupe (plus forts restes) : la somme des
 * parts vaut exactement le montant, aucune part ne dépasse le reste de son groupe. Créditer tout le
 * restant rend donc exactement ce que la facture porte sur chaque taux.
 */
export function splitCredit(amountCents: number, groups: CreditGroup[]): number[] {
  const total = creditableCents(groups);
  if (!Number.isInteger(amountCents) || amountCents <= 0 || amountCents > total) {
    throw new Error(`Montant d'avoir invalide : ${amountCents} (créditable : ${total})`);
  }
  const A = BigInt(amountCents);
  const T = BigInt(total);
  const shares = groups.map((g) => Number((A * BigInt(g.remainingCents)) / T));
  const fractions = groups.map((g, i) => ({ i, rest: (A * BigInt(g.remainingCents)) % T }));
  let left = amountCents - shares.reduce((n, s) => n + s, 0);
  fractions.sort((a, b) => (a.rest === b.rest ? groups[b.i].remainingCents - groups[a.i].remainingCents : a.rest > b.rest ? -1 : 1));
  for (const { i } of fractions) {
    if (left === 0) break;
    if (shares[i] < groups[i].remainingCents) {
      shares[i] += 1;
      left -= 1;
    }
  }
  return shares;
}

/**
 * Instantané d'un avoir de `amountCents` sur la facture : vendeur, acheteur et séjour repris de la
 * facture, une ligne négative par taux (et pour la taxe de séjour, créditée au même prorata),
 * totaux par taux recalculés comme une facture. `amountCents` ≤ reste créditable (sinon erreur).
 */
export function creditNoteSnapshot(
  invoice: { number: string; snapshot: InvoiceSnapshot },
  credits: InvoiceSnapshot[],
  amountCents: number,
  reason: string,
): InvoiceSnapshot {
  const groups = creditGroups(invoice.snapshot, credits);
  const shares = splitCredit(amountCents, groups);
  const lines: SnapshotLine[] = groups
    .map((g, i) => ({ g, share: shares[i] }))
    .filter(({ share }) => share > 0)
    .map(({ g, share }) => ({
      kind: g.key === TAX ? "tax" : "accommodation",
      label: g.label,
      quantity: 1,
      unitPriceCents: -share,
      totalCents: -share,
      vatRate: g.rate,
    }));
  const s = invoice.snapshot;
  // TVA par différence de cumuls : HT crédité = HT(cumul après) − HT(cumul avant), chaque HT calculé
  // comme sur la facture. Les avoirs successifs reprennent donc exactement la TVA de la facture
  // quand elle est soldée (pas d'écart d'arrondi qui s'accumule d'un avoir à l'autre).
  const totals = invoiceTotals(lines, s.seller.vatRegime);
  if (s.seller.vatRegime === "assujetti") {
    const ht = (ttc: number, rate: number) => Math.round((ttc * 10000) / (10000 + Math.round(rate * 100)));
    totals.byRate = groups
      .map((g, i) => ({ g, share: shares[i] }))
      .filter(({ g, share }) => share > 0 && g.rate !== null)
      .map(({ g, share }) => {
        const htCents = -(ht(g.creditedCents + share, g.rate!) - ht(g.creditedCents, g.rate!));
        return { rate: g.rate!, htCents, vatCents: -share - htCents, ttcCents: -share };
      });
    totals.vatCents = totals.byRate.reduce((n, r) => n + r.vatCents, 0);
    totals.htCents = totals.ttcCents - totals.vatCents;
  }
  return {
    version: 1,
    seller: s.seller,
    buyer: s.buyer,
    stay: s.stay,
    dossierRef: s.dossierRef,
    rooms: [{ name: `Avoir sur la facture ${invoice.number}`, guestCount: 0, lines }],
    totals,
    paidAt: null,
    creditsNumber: invoice.number,
    creditReason: reason,
  };
}

// ── Remise avant émission (geste commercial remboursé avant la facture) ──────────────────────────
//
// Un remboursement (ou un litige perdu) antérieur à l'émission ne donne pas d'avoir : la réduction
// est acquise à la date de la facture, elle y figure donc (art. L441-9 C. com., base de TVA nette des
// rabais, art. 267 CGI) sous forme de lignes « Remise » négatives, une par taux (ADR-0014).

/** Mouvement d'argent rendu au voyageur avant l'émission, en centimes ; `bookingId` = chambre visée. */
export type PreIssueMovement = { cents: number; bookingId: string | null };

/**
 * Part des remboursements / litiges perdus antérieurs à l'émission qui est une remise sur ce qui est
 * facturé (et non le retour de l'argent d'une chambre annulée ou d'une baisse de prix, déjà absentes
 * de la facture). En centimes, ≥ 0 :
 * - un mouvement lié à une chambre annulée rend d'abord l'argent de cette chambre ; seul l'excédent
 *   au-delà de son prix est une remise (une retenue d'annulation ne crée jamais de remise) ;
 * - le trop-perçu restant (payé en ligne − dû, hors chambres annulées déjà « rendues » par un
 *   mouvement lié) absorbe d'abord les autres mouvements : rembourser une chambre annulée sans la
 *   lier, ou une baisse de prix, ne se déduit pas une seconde fois ;
 * - le reste est la remise.
 */
export function preIssueDiscountCents(p: {
  paidOnlineCents: number;
  dueCents: number;
  cancelledRooms: { id: string; totalCents: number }[];
  movements: PreIssueMovement[];
}): number {
  const cancelled = new Map(p.cancelledRooms.map((r) => [r.id, r.totalCents]));
  const linked = new Map<string, number>();
  let unlinked = 0;
  for (const m of p.movements) {
    if (m.bookingId && cancelled.has(m.bookingId)) linked.set(m.bookingId, (linked.get(m.bookingId) ?? 0) + m.cents);
    else unlinked += m.cents;
  }
  let excess = 0;
  let returned = 0;
  for (const [id, cents] of linked) {
    excess += Math.max(0, cents - cancelled.get(id)!);
    returned += cancelled.get(id)!;
  }
  const overpaid = Math.max(0, Math.max(0, p.paidOnlineCents - p.dueCents) - returned);
  return Math.max(0, unlinked + excess - overpaid);
}

export const DISCOUNT_LABEL = "Remise (geste commercial)";

/**
 * Lignes négatives d'une remise de `amountCents` sur les lignes facturées : au prorata de chaque taux
 * de TVA (plus forts restes, somme exacte au centime, comme un avoir) ; la taxe de séjour n'est
 * réduite que de ce qui dépasse les prestations (remboursement intégral). Plafonnée au total.
 * Franchise : une seule ligne. Vide si rien à déduire.
 */
export function discountLines(lines: SnapshotLine[], regime: InvoiceSnapshot["seller"]["vatRegime"], amountCents: number): SnapshotLine[] {
  const groups = groupLines(lines, regime, []);
  const services = groups.filter((g) => g.key !== TAX && g.remainingCents > 0);
  const tax = groups.find((g) => g.key === TAX);
  const total = creditableCents(groups);
  const amount = Math.min(Math.max(0, Math.round(amountCents)), total);
  if (amount === 0) return [];
  const onServices = Math.min(amount, creditableCents(services));
  const shares = onServices > 0 ? splitCredit(onServices, services) : services.map(() => 0);
  const out: SnapshotLine[] = services
    .map((g, i) => ({ g, share: shares[i] }))
    .filter(({ share }) => share > 0)
    .map(({ g, share }) => ({
      kind: "discount",
      label: DISCOUNT_LABEL,
      quantity: 1,
      unitPriceCents: -share,
      totalCents: -share,
      vatRate: g.rate,
    }));
  const onTax = amount - onServices;
  if (onTax > 0 && tax) {
    out.push({ kind: "discount", label: `${DISCOUNT_LABEL} · taxe de séjour`, quantity: 1, unitPriceCents: -onTax, totalCents: -onTax, vatRate: null });
  }
  return out;
}
