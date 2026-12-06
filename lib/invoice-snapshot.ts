// Facture et avoir (ADR-0014) : forme de l'instantané figé, totaux par taux, numéro.
// Fonctions pures, sans base de données : le PDF et les tests unitaires n'ont besoin que d'elles.

import type { VatRegime } from "@/lib/invoicing";

export type InvoiceKind = "invoice" | "credit_note";

/** Une ligne facturée, montants TTC en centimes. `vatRate` NULL = hors champ TVA (taxe de séjour). */
export type SnapshotLine = {
  /** `discount` : remise négative (remboursement antérieur à l'émission, ADR-0014). */
  kind: "accommodation" | "extra" | "fee" | "tax" | "discount";
  label: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  vatRate: number | null;
  /** Fee ou taxe retirés par l'hôte (0 €) : « Offert » / « Exonérée ». */
  exempt?: boolean;
};

export type RateTotal = { rate: number; htCents: number; vatCents: number; ttcCents: number };

export type InvoiceTotals = {
  /** Assujetti : un total par taux, du plus petit au plus grand. Franchise : vide. */
  byRate: RateTotal[];
  /** Hors taxe de séjour. En franchise, HT = TTC et TVA = 0. */
  htCents: number;
  vatCents: number;
  ttcCents: number;
  /** Taxe de séjour, hors champ TVA. */
  touristTaxCents: number;
  /** Ce que le voyageur doit : TTC + taxe de séjour. */
  totalCents: number;
};

/**
 * Tout ce que le PDF affiche, copié à l'émission (ADR-0014). Ne jamais relire le Dossier pour
 * rendre une facture : une modification ultérieure n'y apparaîtrait pas (et ne doit pas).
 */
export type InvoiceSnapshot = {
  version: 1;
  seller: {
    /** Raison sociale (tenants.legal_name). */
    name: string;
    /** Nom commercial de l'établissement (tenants.name). */
    tradeName: string;
    legalForm: string | null;
    siret: string;
    address: string;
    vatRegime: VatRegime;
    vatNumber: string | null;
    email: string | null;
    phone: string | null;
  };
  buyer: {
    /** Raison sociale si facture au nom d'une société, sinon nom du voyageur. */
    name: string;
    company: boolean;
    /** Voyageur (affiché « À l'attention de » sous une société). */
    guestName: string;
    address: string | null;
    vatNumber: string | null;
    email: string | null;
    country: string | null;
  };
  /** Dates du séjour (AAAA-MM-JJ, calendrier UTC, ADR-0005). */
  stay: { checkIn: string; checkOut: string; nights: number };
  /** Référence courte du Dossier (8 caractères). */
  dossierRef: string;
  rooms: { name: string; guestCount: number; lines: SnapshotLine[] }[];
  totals: InvoiceTotals;
  /** Tout est réglé : date du dernier règlement (ISO) → « Acquittée le … ». NULL sinon. */
  paidAt: string | null;
  /** Avoir (issue 05) : numéro de la facture qu'il corrige (tout ou partie). */
  creditsNumber?: string;
  /** Avoir : motif affiché (« Remboursement du … », « Litige perdu », motif saisi par l'hôte). */
  creditReason?: string;
};

/** Taux en pourcentage → points de base entiers (5,5 % → 550), pour un calcul sans flottant. */
const bps = (rate: number) => Math.round(rate * 100);

/** Arrondi au centime, symétrique (un avoir a des montants négatifs). */
const roundHalfAway = (n: number) => Math.sign(n) * Math.round(Math.abs(n));

/**
 * Totaux d'une facture. Les prix sont stockés TTC : par taux, HT = TTC / (1 + taux) arrondi au
 * centime sur le total du taux (pas ligne à ligne), TVA = TTC − HT. Franchise : aucune TVA.
 * La taxe de séjour (`vatRate` NULL) est à part, hors TVA.
 */
export function invoiceTotals(lines: SnapshotLine[], regime: VatRegime): InvoiceTotals {
  let touristTaxCents = 0;
  let ttcCents = 0;
  const byBps = new Map<number, number>();
  for (const l of lines) {
    if (l.kind === "tax" || l.vatRate === null) {
      touristTaxCents += l.totalCents;
      continue;
    }
    ttcCents += l.totalCents;
    if (regime === "assujetti") byBps.set(bps(l.vatRate), (byBps.get(bps(l.vatRate)) ?? 0) + l.totalCents);
  }
  const byRate: RateTotal[] = [...byBps.entries()]
    .sort(([a], [b]) => a - b)
    .map(([b, ttc]) => {
      const ht = roundHalfAway((ttc * 10000) / (10000 + b));
      return { rate: b / 100, htCents: ht, vatCents: ttc - ht, ttcCents: ttc };
    });
  const vatCents = byRate.reduce((n, r) => n + r.vatCents, 0);
  return {
    byRate,
    htCents: ttcCents - vatCents,
    vatCents,
    ttcCents,
    touristTaxCents,
    totalCents: ttcCents + touristTaxCents,
  };
}

/** Année d'émission à l'heure de Paris (une facture émise le 1er janvier à 0 h 30 est de la nouvelle année). */
export function invoiceYear(issuedAt: Date): number {
  return Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric" }).format(issuedAt));
}

/** « F-2026-0001 » (facture) / « A-2026-0001 » (avoir) ; au-delà de 9999, le rang s'allonge. */
export function formatInvoiceNumber(kind: InvoiceKind, issuedAt: Date, seq: number): string {
  if (!Number.isInteger(seq) || seq < 1) throw new Error(`Rang de facture invalide : ${seq}`);
  return `${kind === "invoice" ? "F" : "A"}-${invoiceYear(issuedAt)}-${String(seq).padStart(4, "0")}`;
}

/** 12345 → « 123,45 € » (espace insécable fine remplacée par une espace simple : Helvetica WinAnsi). */
export function formatCents(cents: number): string {
  const s = (cents / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${s.replace(/[  ]/g, " ")} €`;
}
