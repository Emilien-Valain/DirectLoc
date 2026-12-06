/**
 * Sonde exécutée en sous-processus par `dossier-billing.spec.ts` : `updateDossierBilling`
 * (la logique que la server action appelle après la session) au nom du tenant A, sur un Dossier
 * du tenant A puis sur celui du tenant B. Imprime `{ own, rival, badId, issued }` en JSON.
 *
 * Usage : tsx dossier-billing-probe.ts <tenantA> <dossierA> <dossierB>
 */
const [tenantA, dossierA, dossierB] = process.argv.slice(2);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
export {};

async function main() {
  const lib = await import("../../lib/dossier-billing");
  const values = { billingCompany: "Acme SAS", billingAddress: "1 rue X, 75001 Paris", billingVatNumber: null };
  const out = {
    own: await lib.updateDossierBilling(tenantA, dossierA, values),
    rival: await lib.updateDossierBilling(tenantA, dossierB, values),
    badId: await lib.updateDossierBilling(tenantA, "pas-un-uuid", values),
    issued: await lib.dossierInvoiceIssued(tenantA, dossierA),
  };
  console.log(JSON.stringify(out));
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
