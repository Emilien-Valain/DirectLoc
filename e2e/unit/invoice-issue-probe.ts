/**
 * Sonde exécutée en sous-processus par `invoice-issue.spec.ts`, contre la DB de test.
 * Imprime une ligne JSON.
 *
 *   issue <tenant> <dossier> [<dossier>…]  → émissions lancées en même temps (Promise.all)
 *   pdf <tenant> <invoiceId>               → { found, sha, text } (rendu depuis l'instantané)
 *   billing <tenant> <dossier>             → "locked" | true | false (updateDossierBilling)
 */
const [cmd, tenantId, ...ids] = process.argv.slice(2);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
export {};

async function main() {
  const { issueInvoice, getInvoice } = await import("../../lib/invoices");
  let out: unknown;
  if (cmd === "issue") {
    const results = await Promise.all(ids.map((id) => issueInvoice(tenantId, id)));
    out = results.map((r) =>
      r.ok
        ? { ok: true, created: r.created, id: r.invoice.id, number: r.invoice.number, seq: r.invoice.seq, demo: r.invoice.demo }
        : { ok: false, reason: r.reason, ...(r.missing ? { missing: r.missing } : {}) },
    );
  } else if (cmd === "pdf") {
    const { createHash } = await import("node:crypto");
    const { renderInvoicePdf } = await import("../../lib/invoice-pdf");
    const { pdfText } = await import("../helpers/invoice");
    const inv = await getInvoice(tenantId, ids[0]);
    if (!inv) out = { found: false };
    else {
      const { bytes } = await renderInvoicePdf({ ...inv, snapshot: inv.snapshot as never });
      out = { found: true, sha: createHash("sha256").update(bytes).digest("hex"), text: pdfText(bytes) };
    }
  } else if (cmd === "billing") {
    const { updateDossierBilling, InvoiceLockedError } = await import("../../lib/dossier-billing");
    try {
      out = await updateDossierBilling(tenantId, ids[0], { billingCompany: "Après Coup SA", billingAddress: "9 rue Y", billingVatNumber: null });
    } catch (e) {
      out = e instanceof InvoiceLockedError ? "locked" : String(e);
    }
  }
  console.log(JSON.stringify(out));
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
