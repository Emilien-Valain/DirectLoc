import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { dossiers, invoices } from "@/db/schema";
import { isUuid } from "@/lib/validation";
import { activeInvoiceOf, getDossierInvoice } from "@/lib/invoices";

/**
 * Facture au nom d'une société sur un Dossier (issue Facturation 02) : modifiable par l'hôte
 * tant qu'aucune facture n'est émise ; ensuite la facture en porte un instantané (ADR-0014).
 */

/** Une facture en vigueur est-elle émise pour ce Dossier (table `invoices`, ADR-0014) ? Annulée par avoir : non. */
export async function dossierInvoiceIssued(tenantId: string, dossierId: string): Promise<boolean> {
  return !!(await getDossierInvoice(tenantId, dossierId));
}

export type BillingValues = {
  billingCompany: string | null;
  billingAddress: string | null;
  billingVatNumber: string | null;
};

export class InvoiceLockedError extends Error {
  constructor() {
    super("Une facture est déjà émise pour ce Dossier : son destinataire ne change plus.");
    this.name = "InvoiceLockedError";
  }
}

/**
 * Remplace le destinataire de la facture ; false si le Dossier n'est pas celui du tenant.
 * Verrou du Dossier, comme `issueInvoice` : une émission simultanée passe avant ou après, jamais entre.
 */
export async function updateDossierBilling(tenantId: string, dossierId: string, values: BillingValues): Promise<boolean> {
  if (!isUuid(dossierId)) return false;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: dossiers.id })
      .from(dossiers)
      .where(and(eq(dossiers.id, dossierId), eq(dossiers.tenantId, tenantId)))
      .for("update");
    if (!row) return false;
    const [issued] = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(activeInvoiceOf(tenantId, dossierId));
    if (issued) throw new InvoiceLockedError();
    await tx.update(dossiers).set({ ...values, updatedAt: new Date() }).where(eq(dossiers.id, dossierId));
    return true;
  });
}
