import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import path from "node:path";
import { Pool } from "pg";

/**
 * « À partir de X €/nuit » : `getMinPricesPerNight` (1 requête de règles pour tout le tenant)
 * doit donner exactement le même prix que `getMinPricePerNight` (2 requêtes par chambre) :
 * sans règle, règle globale, règle ciblée sur une autre chambre, promo, prix fixe.
 * Tenant jetable créé puis supprimé : ne touche pas aux données des autres tests.
 */
const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const STAMP = randomUUID().slice(0, 8);
let tenantId = "";

test.afterAll(async () => {
  if (tenantId) {
    await pool.query("DELETE FROM pricing_rules WHERE tenant_id = $1", [tenantId]);
    await pool.query("DELETE FROM rooms WHERE tenant_id = $1", [tenantId]);
    await pool.query("DELETE FROM properties WHERE tenant_id = $1", [tenantId]);
    await pool.query("DELETE FROM tenants WHERE id = $1", [tenantId]);
  }
  await pool.end();
});

test("prix mini en lot = prix mini par chambre (règles globale, ciblée, promo, aucune)", async () => {
  tenantId = (
    await pool.query("INSERT INTO tenants (slug, name) VALUES ($1, 'Min prices') RETURNING id", [`minprices-${STAMP}`])
  ).rows[0].id;
  const propertyId = (
    await pool.query("INSERT INTO properties (tenant_id, name) VALUES ($1, 'P') RETURNING id", [tenantId])
  ).rows[0].id;
  const room = async (name: string, price: string) =>
    (
      await pool.query(
        "INSERT INTO rooms (tenant_id, property_id, name, slug, price_per_night) VALUES ($1, $2, $3, $3, $4) RETURNING id",
        [tenantId, propertyId, name, price],
      )
    ).rows[0].id as string;
  const plain = await room("plain", "100.00");
  const promo = await room("promo", "120.00");
  const other = await room("other", "80.00");
  await room("zero", "0.00");
  const rule = (name: string, roomIds: string[], fixed: string | null, pct: string | null, priority: number, active = true) =>
    pool.query(
      `INSERT INTO pricing_rules (tenant_id, room_ids, name, fixed_price, percentage_modifier, priority, active)
       VALUES ($1, $2::uuid[], $3, $4, $5, $6, $7)`,
      [tenantId, roomIds, name, fixed, pct, priority, active],
    );
  await rule("globale -10%", [], null, "-10.00", 1);
  await rule("promo ciblée", [promo], "70.00", null, 5);
  await rule("hausse autre chambre", [other], null, "50.00", 9);
  await rule("inactive", [plain], "1.00", null, 99, false);

  const { stdout } = await promisify(execFile)("npx", ["tsx", path.join(__dirname, "min-prices-probe.ts"), tenantId], {
    encoding: "utf8",
    timeout: 45_000,
    env: { ...process.env, DEMO_TENANT_SLUG: "" },
  });
  const res = JSON.parse(stdout.trim().split("\n").pop()!) as Record<string, { single: number; batch: number }>;
  for (const [name, v] of Object.entries(res)) expect(v.batch, name).toBe(v.single);
  expect(Object.keys(res).sort()).toEqual(["other", "plain", "promo", "zero"]);
  expect(res.plain.batch).toBe(90); // la règle ciblée sur une autre chambre ne fuit pas
  expect(res.promo.batch).toBe(70);
  expect(res.zero.batch).toBe(0);
});
