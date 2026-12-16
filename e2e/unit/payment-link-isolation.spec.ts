import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

/**
 * Spécification : Tests de non-régression > Paiement > Lien de paiement (isolation).
 * Les arguments des server actions sont chiffrés par Next : on teste la logique appelée après la
 * session (`lib/payment-link.ts`, tenant explicite) via une sonde tsx, comme dossier-isolation.
 * Le tenant A ne crée ni token ni email sur un Dossier du tenant B, et n'en voit rien.
 */

const ctx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8")) as {
  tenantId: string;
  rivalTenantId: string;
  rivalRoomId: string;
};
const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const EMAIL = `lien-isolation-${Date.now().toString(36)}@example.com`;

test.afterAll(async () => {
  await pool.query("DELETE FROM bookings WHERE guest_email = $1", [EMAIL]);
  await pool.query("DELETE FROM dossiers WHERE guest_email = $1", [EMAIL]);
  await pool.end();
});

test("lien de paiement : un Dossier d'un autre tenant reste intact et invisible", async () => {
  test.setTimeout(60_000);
  const { rows } = await pool.query(
    `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email, payment_link_sent_at)
     VALUES ($1, '2036-04-10', '2036-04-12', 'Rival Lien', $2, now()) RETURNING id`,
    [ctx.rivalTenantId, EMAIL],
  );
  const dossierB = rows[0].id as string;
  await pool.query(
    `INSERT INTO bookings (tenant_id, dossier_id, room_id, check_in, check_out, total_price, status, guest_name, guest_email, guest_count, source)
     VALUES ($1, $2, $3, '2036-04-10', '2036-04-12', '200.00', 'confirmed', 'Rival Lien', $4, 1, 'manual')`,
    [ctx.rivalTenantId, dossierB, ctx.rivalRoomId, EMAIL],
  );

  const out = execFileSync("npx", ["tsx", path.join(__dirname, "payment-link-isolation-probe.ts"), ctx.tenantId, dossierB], {
    encoding: "utf8",
    timeout: 45_000,
  });
  const r = JSON.parse(out.trim().split("\n").pop()!);
  expect(r.email).toEqual({ ok: { error: "Dossier introuvable." } });
  expect(r.copy).toEqual({ ok: { error: "Dossier introuvable." } });
  expect(r.panel).toEqual({ ok: null });
  expect(r.state).toEqual({ ok: null });
  expect(r.awaiting).toEqual({ ok: [] });

  const [after] = (await pool.query("SELECT payment_link_token FROM dossiers WHERE id = $1", [dossierB])).rows;
  expect(after.payment_link_token).toBeNull();
});
