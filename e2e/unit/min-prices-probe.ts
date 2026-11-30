/**
 * Sonde de `min-prices.spec.ts` : imprime en JSON, pour un tenant, `getMinPricePerNight`
 * (ancien calcul par chambre) et `getMinPricesPerNight` (lot) pour chaque chambre.
 * Usage : tsx min-prices-probe.ts <tenantId>
 */
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
export {};

async function main() {
  const { getMinPricePerNight, getMinPricesPerNight } = await import("../../lib/pricing");
  const { db } = await import("../../lib/db");
  const { rooms } = await import("../../db/schema");
  const { eq } = await import("drizzle-orm");
  const tenantId = process.argv[2];
  const list = await db.select().from(rooms).where(eq(rooms.tenantId, tenantId));
  const batch = await getMinPricesPerNight(list, tenantId);
  const out: Record<string, { single: number; batch: number | undefined }> = {};
  for (const r of list) out[r.name] = { single: await getMinPricePerNight(r.id, tenantId), batch: batch.get(r.id) };
  console.log(JSON.stringify(out));
  process.exit(0);
}
main();
