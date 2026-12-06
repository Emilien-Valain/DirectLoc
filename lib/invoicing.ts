// Infos du vendeur pour les factures (PRD facturation) : fonctions pures, sans base de données.

export const VAT_REGIMES = ["franchise", "assujetti"] as const;
export type VatRegime = (typeof VAT_REGIMES)[number];

export const VAT_REGIME_LABELS: Record<VatRegime, string> = {
  franchise: "Franchise en base de TVA (TVA non applicable)",
  assujetti: "Assujetti à la TVA",
};

/** Mention portée sur toute facture d'un vendeur en franchise. */
export const FRANCHISE_MENTION = "TVA non applicable, art. 293 B du CGI";

/** Taux appliqué par défaut à l'hébergement, aux Extras et aux Fees (hébergement : 10 % en France). */
export const DEFAULT_VAT_RATE = 10;

/** Ce que `missingInvoicingFields` lit d'un tenant. */
export type InvoicingSeller = {
  legalName?: string | null;
  siret?: string | null;
  legalAddress?: string | null;
  vatRegime?: VatRegime | null;
  vatNumber?: string | null;
};

const blank = (v: string | null | undefined) => !v || v.trim() === "";

/**
 * Informations de facturation encore à renseigner (libellés pour l'hôte), dans l'ordre du
 * formulaire. Vide = une facture peut être émise. Le n° de TVA n'est requis que pour un assujetti.
 */
export function missingInvoicingFields(t: InvoicingSeller): string[] {
  const missing: string[] = [];
  if (blank(t.legalName)) missing.push("raison sociale");
  if (blank(t.siret)) missing.push("SIRET");
  if (blank(t.legalAddress)) missing.push("adresse du siège");
  if (!t.vatRegime) missing.push("régime de TVA");
  else if (t.vatRegime === "assujetti" && blank(t.vatNumber)) missing.push("n° de TVA intracommunautaire");
  return missing;
}

/** « fr 12 345678901 » → « FR12345678901 » (espaces, points et tirets retirés). */
export function normalizeVatNumber(raw: string): string {
  return raw.replace(/[\s.-]+/g, "").toUpperCase();
}

/** Forme d'un n° de TVA intracommunautaire : 2 lettres de pays + 2 à 12 caractères alphanumériques. */
export function isVatNumber(v: string): boolean {
  return /^[A-Z]{2}[A-Z0-9]{2,12}$/.test(v);
}

/** Taux saisi (« 5,5 », « 20 ») → nombre entre 0 et 100 à 2 décimales ; null si invalide. */
export function parseVatRate(raw: string): number | null {
  const s = raw.trim();
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(s)) return null;
  const n = parseFloat(s.replace(",", "."));
  return n >= 0 && n <= 100 ? n : null;
}

/** Taux stocké (« 5.50 », « 10.00 ») → affichage français (« 5,5 », « 10 »). */
export function formatVatRate(rate: string | number): string {
  return String(Number(rate)).replace(".", ",");
}

/**
 * Facture au nom d'une société : colonnes du Dossier depuis la saisie validée.
 * Case décochée → tout à NULL (particulier, facturé au nom du voyageur).
 */
export function companyBillingColumns(d: {
  invoiceAsCompany?: string;
  billingCompany?: string;
  billingAddress?: string;
  billingVatNumber?: string;
}): { billingCompany: string | null; billingAddress: string | null; billingVatNumber: string | null } {
  if (d.invoiceAsCompany !== "on") return { billingCompany: null, billingAddress: null, billingVatNumber: null };
  return {
    billingCompany: d.billingCompany || null,
    billingAddress: d.billingAddress || null,
    billingVatNumber: normalizeVatNumber(d.billingVatNumber ?? "") || null,
  };
}

/** Adresse telle que Stripe la renvoie (`identity.business_details.address`). */
export type StripeAddress = {
  line1?: string | null;
  line2?: string | null;
  postal_code?: string | null;
  city?: string | null;
  town?: string | null;
};

/** Texte brut sur une ligne : espaces superposés réduits, longueur bornée (valeur venue de Stripe). */
const oneLine = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Adresse sur plusieurs lignes : rue, complément, « CP ville ». Vide si rien d'exploitable. */
export function formatStripeAddress(a: StripeAddress | null | undefined): string {
  if (!a) return "";
  const cityLine = [oneLine(a.postal_code, 20), oneLine(a.city || a.town, 100)].filter(Boolean).join(" ");
  return [oneLine(a.line1, 200), oneLine(a.line2, 200), cityLine].filter(Boolean).join("\n");
}

/** Ce que Stripe sait du vendeur, prêt à pré-remplir (NULL = rien d'utilisable). */
export type StripeIdentity = { legalName: string | null; address: string | null };

export function readStripeIdentity(
  details: { registered_name?: string | null; address?: StripeAddress | null } | null | undefined,
): StripeIdentity | null {
  if (!details) return null;
  const legalName = oneLine(details.registered_name, 200) || null;
  const address = formatStripeAddress(details.address) || null;
  return legalName || address ? { legalName, address } : null;
}
