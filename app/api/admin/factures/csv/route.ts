import { headers } from "next/headers";
import { isDemoTenant } from "@/lib/demo";
import { buildCsv, getMonthDocuments, parseMonth } from "@/lib/invoice-ledger";

/** Export CSV du mois (`?mois=AAAA-MM`, invalide → mois courant). Jamais pour l'hôtel démo (SPÉCIMENS). */
export async function GET(request: Request) {
  // Le proxy gère l'auth et injecte x-tenant-id.
  const tenantId = (await headers()).get("x-tenant-id");
  if (!tenantId) return new Response("Unauthorized", { status: 401 });
  if (await isDemoTenant(tenantId)) return new Response("Export indisponible sur l'hôtel de démonstration", { status: 403 });
  const month = parseMonth(new URL(request.url).searchParams.get("mois") ?? undefined);
  const docs = await getMonthDocuments(tenantId, month, false);
  return new Response(buildCsv(docs), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="factures-${month.key}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
