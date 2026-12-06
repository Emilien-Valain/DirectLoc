import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { invoices } from "@/db/schema";
import type { InvoiceSnapshot } from "@/lib/invoice-snapshot";
import { formatCents } from "@/lib/invoice-snapshot";

/**
 * Page « Factures » (issue Facturation 06) : factures et avoirs d'un mois (date d'émission, heure
 * de Paris), totaux du mois, export CSV. Les fonctions pures (mois, CSV) ne lisent pas la base.
 */

export type LedgerDoc = {
  id: string;
  kind: "invoice" | "credit_note";
  number: string;
  issuedAt: Date;
  dossierId: string;
  cancelledAt: Date | null;
  demo: boolean;
  snapshot: InvoiceSnapshot;
};

export type MonthKey = { year: number; month: number; key: string };

const pad = (n: number) => String(n).padStart(2, "0");
const monthKey = (year: number, month: number): MonthKey => ({ year, month, key: `${year}-${pad(month)}` });

/** Mois courant à l'heure de Paris. */
export function currentMonth(now: Date = new Date()): MonthKey {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" })
    .format(now)
    .split("-");
  return monthKey(Number(parts[0]), Number(parts[1]));
}

/** `?mois=2026-12` ; toute autre valeur (absente, mal formée, 2026-13, hors 2000-2100) donne le mois courant. */
export function parseMonth(raw: string | string[] | undefined, now: Date = new Date()): MonthKey {
  const m = typeof raw === "string" ? /^(\d{4})-(\d{2})$/.exec(raw) : null;
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) return monthKey(year, month);
  }
  return currentMonth(now);
}

export function shiftMonth(m: MonthKey, delta: number): MonthKey {
  const idx = m.year * 12 + (m.month - 1) + delta;
  return monthKey(Math.floor(idx / 12), (idx % 12) + 1);
}

export function monthLabel(m: MonthKey): string {
  const s = new Date(Date.UTC(m.year, m.month - 1, 15)).toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Documents émis dans le mois (Paris), factures puis avoirs, par rang. `demo` : les SPÉCIMENS (page démo) ou les vraies. */
export async function getMonthDocuments(tenantId: string, m: MonthKey, demo: boolean): Promise<LedgerDoc[]> {
  const next = shiftMonth(m, 1);
  const rows = await db
    .select({
      id: invoices.id,
      kind: invoices.kind,
      number: invoices.number,
      issuedAt: invoices.issuedAt,
      dossierId: invoices.dossierId,
      cancelledAt: invoices.cancelledAt,
      demo: invoices.demo,
      snapshot: invoices.snapshot,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.tenantId, tenantId),
        eq(invoices.demo, demo),
        sql`(${invoices.issuedAt} AT TIME ZONE 'Europe/Paris') >= ${`${m.key}-01`}::timestamp`,
        sql`(${invoices.issuedAt} AT TIME ZONE 'Europe/Paris') < ${`${next.key}-01`}::timestamp`,
      ),
    )
    .orderBy(asc(invoices.kind), asc(invoices.seq));
  return rows as LedgerDoc[];
}

export function clientName(d: LedgerDoc): string {
  return d.snapshot.buyer.name;
}

/** Statut affiché : « Annulée », « Avoir sur F-… », « Acquittée », sinon « Émise ». */
export function docStatus(d: LedgerDoc): string {
  if (d.kind === "credit_note") return `Avoir sur ${d.snapshot.creditsNumber ?? "—"}`;
  if (d.cancelledAt) return "Annulée";
  return d.snapshot.paidAt ? "Acquittée" : "Émise";
}

export type MonthTotals = {
  htCents: number;
  /** Par taux, du plus petit au plus grand ; vide si tout est en franchise. */
  byRate: { rate: number; htCents: number; vatCents: number }[];
  vatCents: number;
  touristTaxCents: number;
  /** HT + TVA + taxe de séjour (avoirs en négatif). */
  totalCents: number;
};

export function monthTotals(docs: Pick<LedgerDoc, "snapshot">[]): MonthTotals {
  const by = new Map<number, { rate: number; htCents: number; vatCents: number }>();
  let ht = 0;
  let vat = 0;
  let tax = 0;
  let total = 0;
  for (const { snapshot: s } of docs) {
    ht += s.totals.htCents;
    vat += s.totals.vatCents;
    tax += s.totals.touristTaxCents;
    total += s.totals.totalCents;
    for (const r of s.totals.byRate) {
      const cur = by.get(r.rate) ?? { rate: r.rate, htCents: 0, vatCents: 0 };
      cur.htCents += r.htCents;
      cur.vatCents += r.vatCents;
      by.set(r.rate, cur);
    }
  }
  return {
    htCents: ht,
    byRate: [...by.values()].sort((a, b) => a.rate - b.rate),
    vatCents: vat,
    touristTaxCents: tax,
    totalCents: total,
  };
}

/** « 5,5 % » (virgule, sans zéros inutiles). */
export const rateLabel = (rate: number) => `${String(rate).replace(".", ",")} %`;

export { formatCents };

// ── CSV ──────────────────────────────────────────────────────────────────────

const BASE_RATES = [0, 5.5, 10, 20];

/** 1234 → « 12,34 » ; −500 → « -5,00 » (nombre, jamais préfixé : ce n'est pas un texte saisi). */
export const csvAmount = (cents: number) => `${cents < 0 ? "-" : ""}${(Math.abs(cents) / 100).toFixed(2).replace(".", ",")}`;

/**
 * Cellule texte : protège contre l'injection de formule (Excel exécute `=…`, `+…`, `-…`, `@…`,
 * ou une tabulation / retour chariot en tête) en préfixant d'une apostrophe, puis met entre
 * guillemets si la cellule contient `;`, `"` ou un saut de ligne.
 */
export function csvText(v: string | null | undefined): string {
  let s = (v ?? "").replace(/\r?\n/g, " ").trim();
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const parisDate = (d: Date) =>
  new Date(d).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Paris" });

/**
 * CSV du mois : `;`, décimales à virgule, BOM UTF-8 (Excel français), CRLF. Une ligne par document ;
 * colonnes HT / TVA pour chaque taux (0, 5,5, 10, 20 % toujours présents, puis tout autre taux
 * rencontré), taxe de séjour hors TVA, TTC = HT + TVA + taxe de séjour. Avoirs en négatif.
 */
export function buildCsv(docs: LedgerDoc[]): string {
  const extra = new Set<number>();
  for (const d of docs) for (const r of d.snapshot.totals.byRate) if (!BASE_RATES.includes(r.rate)) extra.add(r.rate);
  const rates = [...BASE_RATES, ...[...extra].sort((a, b) => a - b)];
  const header = [
    "Numéro",
    "Type",
    "Date",
    "Facture d'origine",
    "Client",
    "N° TVA client",
    "HT",
    "TVA",
    ...rates.flatMap((r) => [`HT ${rateLabel(r)}`, `TVA ${rateLabel(r)}`]),
    "Taxe de séjour",
    "TTC",
  ];
  const lines = [header.map(csvText).join(";")];
  for (const d of docs) {
    const t = d.snapshot.totals;
    const byRate = new Map(t.byRate.map((r) => [r.rate, r]));
    lines.push(
      [
        csvText(d.number),
        d.kind === "invoice" ? "Facture" : "Avoir",
        parisDate(d.issuedAt),
        csvText(d.snapshot.creditsNumber),
        csvText(clientName(d)),
        csvText(d.snapshot.buyer.vatNumber),
        csvAmount(t.htCents),
        csvAmount(t.vatCents),
        ...rates.flatMap((r) => {
          const x = byRate.get(r);
          return x ? [csvAmount(x.htCents), csvAmount(x.vatCents)] : ["", ""];
        }),
        csvAmount(t.touristTaxCents),
        csvAmount(t.totalCents),
      ].join(";"),
    );
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}
