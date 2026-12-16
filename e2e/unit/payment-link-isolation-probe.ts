/**
 * Sonde exécutée en sous-processus par `payment-link-isolation.spec.ts` : le tenant A demande le
 * Lien de paiement (email, copie) et sa carte admin pour un Dossier du tenant B.
 * Imprime en JSON le résultat de chaque appel.
 *
 * Usage : tsx payment-link-isolation-probe.ts <tenantA> <dossierB>
 */
const [tenantA, dossierB] = process.argv.slice(2);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
export {};

async function main() {
  const lib = await import("../../lib/payment-link");
  const run = async (f: () => Promise<unknown>) => {
    try {
      return { ok: await f() };
    } catch (e) {
      return { error: `${(e as Error).name}: ${(e as Error).message}` };
    }
  };
  const out = {
    email: await run(() => lib.sharePaymentLink(tenantA, dossierB, { email: true, surface: "dossier" })),
    copy: await run(() => lib.sharePaymentLink(tenantA, dossierB, { email: false, surface: "dossier" })),
    panel: await run(() => lib.paymentLinkPanel(tenantA, dossierB)),
    state: await run(() => lib.dossierPaymentLinkState(tenantA, dossierB)),
    awaiting: await run(async () => [...(await lib.dossiersAwaitingLinkPayment(tenantA, [dossierB]))]),
  };
  console.log(JSON.stringify(out));
  process.exit(0);
}
main();
