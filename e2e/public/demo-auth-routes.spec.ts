import { test, expect } from "@playwright/test";
import { Pool } from "pg";

/**
 * Spécification : Tests de non-régression > Démo — routes Better Auth interdites
 * Référence : .scratch/audit-2026-11b/issues/02-demo-list-sessions.md
 *
 * Le compte démo est partagé : list-sessions / revoke-* / update-user… → 403 ;
 * la session reste valide. Un compte normal garde list-sessions (200).
 */

const DEMO = "http://demo-tenant.localhost:3001";
const AUTH = `${DEMO}/api/auth`;
const DEMO_EMAIL = "demo@demo.local";
const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL ?? "admin@test.directloc";
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD ?? "password";

test.use({ extraHTTPHeaders: { "x-forwarded-for": `10.30.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` } });

let pool: Pool;
test.beforeAll(() => {
  pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
});
test.afterAll(async () => {
  await pool.query("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email = $1)", [DEMO_EMAIL]);
  await pool.end();
});

test.describe("Démo — routes d'auth partagées", () => {
  test("list-sessions et revoke-* → 403, session démo toujours valide", async ({ request }) => {
    const essayer = await request.get(`${DEMO}/essayer`);
    expect(essayer.ok()).toBe(true);

    expect((await request.get(`${AUTH}/list-sessions`)).status()).toBe(403);
    for (const p of ["revoke-sessions", "revoke-other-sessions", "revoke-session", "update-user", "change-password", "delete-user"]) {
      const res = await request.post(`${AUTH}/${p}`, { data: {}, headers: { origin: DEMO } });
      expect(res.status(), p).toBe(403);
    }

    const me = await request.get(`${AUTH}/get-session`);
    expect((await me.json())?.user?.email).toBe(DEMO_EMAIL);
  });

  test("compte normal : list-sessions → 200", async ({ request }) => {
    const base = "http://localhost:3001/api/auth";
    const signIn = await request.post(`${base}/sign-in/email`, { data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
    expect(signIn.ok()).toBe(true);
    expect((await request.get(`${base}/list-sessions`)).status()).toBe(200);
  });
});
