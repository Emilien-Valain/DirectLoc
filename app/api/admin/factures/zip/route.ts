import { headers } from "next/headers";
import { zipSync } from "fflate";
import { isDemoTenant } from "@/lib/demo";
import { getMonthDocuments, parseMonth } from "@/lib/invoice-ledger";
import { renderInvoicePdf } from "@/lib/invoice-pdf";

/** ZIP des PDF du mois (un fichier par numéro). 404 si le mois est vide, 403 pour l'hôtel démo. */
export async function GET(request: Request) {
  const tenantId = (await headers()).get("x-tenant-id");
  if (!tenantId) return new Response("Unauthorized", { status: 401 });
  if (await isDemoTenant(tenantId)) return new Response("Export indisponible sur l'hôtel de démonstration", { status: 403 });
  const month = parseMonth(new URL(request.url).searchParams.get("mois") ?? undefined);
  const docs = await getMonthDocuments(tenantId, month, false);
  if (docs.length === 0) return new Response("Aucun document ce mois-ci", { status: 404 });
  const files: Record<string, Uint8Array> = {};
  for (const d of docs) {
    const { bytes } = await renderInvoicePdf({ kind: d.kind, number: d.number, issuedAt: d.issuedAt, demo: d.demo, snapshot: d.snapshot });
    files[`${d.number}.pdf`] = bytes;
  }
  // Les PDF sont déjà compressés : stockage sans recompression.
  const zip = zipSync(files, { level: 0 });
  return new Response(Buffer.from(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="factures-${month.key}.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}
