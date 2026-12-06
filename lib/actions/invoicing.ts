"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { db } from "@/lib/db";
import { tenants } from "@/db/schema";
import { companyBillingFields, companyBillingRefine, safeParseFormData, type FormResult } from "@/lib/validation";
import { VAT_REGIMES, companyBillingColumns, isVatNumber, normalizeVatNumber, parseVatRate } from "@/lib/invoicing";
import { sendInvoiceEmail } from "@/lib/email";
import { loadDossierEmailContext } from "@/lib/queries/bookings";
import { getDossierInvoice, invoiceAttachment, issueInvoice, type InvoiceRow, type IssueRefusal } from "@/lib/invoices";
import { isUuid } from "@/lib/validation";
import { bookings } from "@/db/schema";
import { and, inArray } from "drizzle-orm";
import { InvoiceLockedError, updateDossierBilling } from "@/lib/dossier-billing";
import { CREDIT_REASON_MAX, cancelDossierInvoice, issueManualCreditNote, type CreditRefusal } from "@/lib/credit-notes";
import { parseRefundAmount } from "@/lib/refund-amounts";
import { formatCents } from "@/lib/invoice-snapshot";

const invoicingSchema = z.object({
  legalAddress: z
    .string()
    .trim()
    .max(500, "Adresse trop longue (500 caractères max)")
    .transform((v) => v.replace(/\r\n?/g, "\n")),
  vatRegime: z.enum(["", ...VAT_REGIMES], { message: "Choisissez un régime de TVA" }),
  // Champ absent tant que le régime n'est pas « assujetti ».
  vatNumber: z
    .string()
    .max(40, "N° de TVA trop long")
    .optional()
    .transform((v) => normalizeVatNumber(v ?? ""))
    .refine((v) => v === "" || isVatNumber(v), "N° de TVA invalide (ex : FR12345678901)"),
  accommodationVatRate: z
    .string()
    .optional()
    .refine((v) => v === undefined || v.trim() === "" || parseVatRate(v) !== null, "Taux de TVA : un pourcentage de 0 à 100 (ex : 10)"),
  // Case à cocher : absente du formulaire = décochée.
  invoicingEnabled: z.string().optional(),
});

/**
 * Paramètres → Documents légaux → Facturation : identité du vendeur pour les factures,
 * régime de TVA et interrupteur « Facturer avec DirectLoc ». Des infos incomplètes
 * s'enregistrent : la carte du tableau de bord réclame le reste, aucune facture ne part avant.
 */
export async function saveInvoicingSettings(formData: FormData): Promise<FormResult> {
  const { tenantId } = await requireSession();

  const parsed = safeParseFormData(invoicingSchema, formData);
  if ("error" in parsed) return parsed;
  const { data } = parsed;

  const rate = data.accommodationVatRate?.trim();
  await db
    .update(tenants)
    .set({
      legalAddress: data.legalAddress || null,
      vatRegime: data.vatRegime || null,
      // Un n° de TVA n'a de sens que pour un assujetti.
      vatNumber: data.vatRegime === "assujetti" && data.vatNumber ? data.vatNumber : null,
      invoicingEnabled: data.invoicingEnabled === "on",
      // Taux d'hébergement : seul un assujetti le saisit ; vide = inchangé.
      ...(rate ? { accommodationVatRate: (parseVatRate(rate) as number).toFixed(2) } : {}),
    })
    .where(eq(tenants.id, tenantId));

  revalidatePath("/admin", "layout");
}

export type DossierBillingState = {
  error: string;
  fieldErrors?: Record<string, string>;
  values: Record<string, string>;
} | null;

const dossierBillingSchema = z.object(companyBillingFields).superRefine(companyBillingRefine);

/**
 * Fiche Dossier : destinataire de la facture (société ou particulier). Refusé quand une facture
 * est déjà émise ; décocher la case remet la facture au nom du voyageur.
 */
export async function saveDossierBilling(
  dossierId: string,
  returnBookingId: string | undefined,
  _prev: DossierBillingState,
  formData: FormData,
): Promise<DossierBillingState> {
  const { tenantId } = await requireSession();
  const values: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") values[k] = v;

  const parsed = safeParseFormData(dossierBillingSchema, formData);
  if ("error" in parsed) return { ...parsed, values };

  try {
    const ok = await updateDossierBilling(tenantId, dossierId, companyBillingColumns(parsed.data));
    if (!ok) return { error: "Dossier introuvable.", values };
  } catch (e) {
    if (e instanceof InvoiceLockedError) return { error: e.message, values };
    throw e;
  }
  revalidateInvoicePages(dossierId);
  // Dossier d'une chambre : l'hôte était sur la fiche Réservation, il y revient.
  redirect(
    returnBookingId && isUuid(returnBookingId)
      ? `/admin/reservations/${returnBookingId}?facturation=1`
      : `/admin/dossiers/${dossierId}?facturation=1`,
  );
}

/** La facturation s'affiche sur la fiche Dossier et, pour un Dossier d'une chambre, sur la fiche Réservation. */
function revalidateInvoicePages(dossierId: string) {
  revalidatePath(`/admin/dossiers/${dossierId}`);
  revalidatePath("/admin/reservations/[id]", "page");
}

export type InvoiceActionResult = { error: string } | { ok: true };

const REFUSALS: Record<IssueRefusal, string> = {
  not_found: "Dossier introuvable.",
  disabled: "La facturation DirectLoc est désactivée dans vos paramètres.",
  incomplete: "Complétez d'abord vos informations de facturation (Paramètres).",
  ota: "Les réservations Airbnb et Booking sont facturées par la plateforme.",
  no_room: "Aucune chambre confirmée à facturer dans ce Dossier.",
  refunded: "Séjour entièrement remboursé avant l'émission : rien à facturer (montant net 0 €).",
};

/**
 * Envoie le PDF d'une facture au voyageur (adresse du snapshot, sinon celle du Dossier).
 * `"no-email"` : aucune adresse ; lève si l'envoi échoue (la facture reste émise).
 */
async function emailInvoiceToGuest(tenantId: string, dossierId: string, invoice: InvoiceRow): Promise<"sent" | "no-email"> {
  const ids = (
    await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.dossierId, dossierId), eq(bookings.tenantId, tenantId), inArray(bookings.status, ["confirmed", "completed"])))
  ).map((r) => r.id);
  const ctx = await loadDossierEmailContext(ids.length ? ids : (await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.dossierId, dossierId))).map((r) => r.id), tenantId);
  const to = invoice.snapshot.buyer.email ?? ctx?.emailData.guestEmail;
  if (!ctx || !to?.trim()) return "no-email";
  await sendInvoiceEmail(
    { guestName: invoice.snapshot.buyer.guestName, guestEmail: to, hotelName: ctx.emailData.hotelName, config: ctx.emailData.config, tenantId },
    await invoiceAttachment(invoice),
  );
  return "sent";
}

/**
 * Fiche Dossier / Réservation : « Émettre maintenant ». Irréversible ; idempotent (une facture existante est conservée).
 * Case « Envoyer la facture par email » (cochée par défaut) : la facture part aussitôt au voyageur. Retour sur la fiche
 * avec `?facture=envoyee|sans-email` (échec d'envoi : la facture reste émise, « Renvoyer par email » reste possible).
 * Le cron n'a pas de marqueur « envoyée » : il joint encore la facture au remerciement (inoffensif).
 */
export async function issueInvoiceNow(dossierId: string, returnBookingId: string | undefined, form?: FormData): Promise<InvoiceActionResult> {
  const { tenantId } = await requireSession();
  const res = await issueInvoice(tenantId, dossierId);
  if (!res.ok) return { error: REFUSALS[res.reason] };
  revalidateInvoicePages(dossierId);
  revalidatePath("/admin/dossiers");
  // Formulaire absent (appel direct) ou case présente = envoi ; case décochée = champ absent.
  let flash = "";
  if (!form || form.get("sendEmail") === "on") {
    try {
      if ((await emailInvoiceToGuest(tenantId, dossierId, res.invoice)) === "sent") flash = "?facture=envoyee";
    } catch (e) {
      console.error("[invoice] envoi à l'émission échoué:", e);
      flash = "?facture=sans-email";
    }
  }
  const back = returnBookingId && isUuid(returnBookingId) ? `/admin/reservations/${returnBookingId}` : `/admin/dossiers/${dossierId}`;
  redirect(`${back}${flash}`);
}

/** Fiche Dossier : « Renvoyer par email » la facture déjà émise au voyageur (PDF en pièce jointe). */
export async function resendInvoice(dossierId: string): Promise<InvoiceActionResult> {
  const { tenantId } = await requireSession();
  if (!isUuid(dossierId)) return { error: REFUSALS.not_found };
  const invoice = await getDossierInvoice(tenantId, dossierId);
  if (!invoice) return { error: "Aucune facture émise pour ce Dossier." };
  try {
    if ((await emailInvoiceToGuest(tenantId, dossierId, invoice)) === "no-email")
      return { error: "Le voyageur n'a pas d'adresse email : téléchargez la facture pour la lui transmettre." };
  } catch (e) {
    console.error("[invoice] renvoi échoué:", e);
    return { error: "L'email n'a pas pu partir. Réessayez dans un instant." };
  }
  return { ok: true };
}

const CREDIT_REFUSALS: Record<CreditRefusal, string> = {
  not_found: "Dossier introuvable.",
  no_invoice: "Aucune facture en vigueur pour ce Dossier.",
  invalid_amount: "Montant invalide : un montant en euros supérieur à 0 (ex : 25,50).",
  over_remaining: "C'est plus que ce qui reste à créditer sur la facture.",
  nothing_left: "Cette facture est déjà entièrement créditée.",
};

const creditError = (r: { reason: CreditRefusal; remainingCents?: number }) =>
  r.reason === "over_remaining" && r.remainingCents !== undefined
    ? `${CREDIT_REFUSALS.over_remaining} Au plus ${formatCents(r.remainingCents)}.`
    : CREDIT_REFUSALS[r.reason];

/** Fiche Dossier : « Émettre un avoir » (montant libre ≤ facturé − déjà crédité, motif obligatoire). Envoyé au voyageur. */
export async function issueCreditNoteAction(dossierId: string, form?: FormData): Promise<InvoiceActionResult> {
  const { tenantId } = await requireSession();
  const amount = parseRefundAmount(form?.get("amount"));
  const reason = String(form?.get("reason") ?? "").trim();
  if (amount === null) return { error: CREDIT_REFUSALS.invalid_amount };
  if (!reason) return { error: "Indiquez le motif de l'avoir (il figure sur le document)." };
  if (reason.length > CREDIT_REASON_MAX) return { error: `Motif trop long (${CREDIT_REASON_MAX} caractères max).` };
  const res = await issueManualCreditNote(tenantId, dossierId, amount, reason);
  if (!res.ok) return { error: creditError(res) };
  revalidateInvoicePages(dossierId);
  return { ok: true };
}

/** Fiche Dossier : « Annuler la facture » = avoir de tout le restant ; « Émettre maintenant » redevient possible. */
export async function cancelInvoiceAction(dossierId: string, form?: FormData): Promise<InvoiceActionResult> {
  const { tenantId } = await requireSession();
  const reason = String(form?.get("reason") ?? "").trim();
  if (reason.length > CREDIT_REASON_MAX) return { error: `Motif trop long (${CREDIT_REASON_MAX} caractères max).` };
  const res = await cancelDossierInvoice(tenantId, dossierId, reason);
  if (!res.ok) return { error: creditError(res) };
  revalidateInvoicePages(dossierId);
  return { ok: true };
}
