import { headers } from "next/headers";
import { getInvoice } from "@/lib/invoices";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import type { InvoiceSnapshot } from "@/lib/invoice-snapshot";
import { pdfResponse } from "@/lib/reservation-pdf";

/** PDF d'une facture ou d'un avoir, rendu depuis son instantané (ADR-0014). 404 hors du tenant. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  // Le proxy gère l'auth et injecte x-tenant-id.
  const tenantId = (await headers()).get("x-tenant-id");
  if (!tenantId) return new Response("Unauthorized", { status: 401 });
  const invoice = await getInvoice(tenantId, id);
  if (!invoice) return new Response("Not found", { status: 404 });
  return pdfResponse(await renderInvoicePdf({ ...invoice, snapshot: invoice.snapshot as InvoiceSnapshot }));
}
