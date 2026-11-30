import { test, expect } from "@playwright/test";

/**
 * Spécification : Tests de non-régression > Limite de débit /reserver/chambres
 * Référence : .scratch/audit-2026-11b/issues/04-rate-limit-search-ipv6.md
 * 60 requêtes / min / IP (clé /64 en IPv6) ; la 61e → 429. IP propre au spec.
 */
const HOST = "http://demo-tenant.localhost:3001";

test("/reserver/chambres : au-delà de 60 requêtes/min → 429, sans toucher aux autres IP", async ({ playwright }) => {
  const rnd = () => Math.floor(Math.random() * 250);
  const ip6 = `2001:db8:${rnd().toString(16)}:${rnd().toString(16)}`;
  const ctx = await playwright.request.newContext({ extraHTTPHeaders: { "x-forwarded-for": `${ip6}::1` } });
  let limited = 0;
  for (let i = 0; i < 62; i++) {
    // Une autre adresse du même /64 partage le compteur.
    const res = await ctx.get(`${HOST}/reserver/chambres`, {
      headers: { "x-forwarded-for": `${ip6}::${(i % 9) + 1}` },
      maxRedirects: 0,
    });
    if (res.status() === 429) limited++;
    else expect(res.status()).toBeLessThan(500);
  }
  expect(limited).toBeGreaterThanOrEqual(1);
  const other = await ctx.get(`${HOST}/reserver/chambres`, { headers: { "x-forwarded-for": `10.40.${rnd()}.${rnd()}` }, maxRedirects: 0 });
  expect(other.status()).not.toBe(429);
  await ctx.dispose();
});
