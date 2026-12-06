/**
 * Sonde exécutée en sous-processus par `credit-note-issue.spec.ts`, contre la DB de test.
 * Imprime une ligne JSON. Les commandes à plusieurs ids les lancent en même temps (Promise.all).
 *
 *   issue <tenant> <dossier>                     → issueInvoice
 *   refund <tenant> <refundId> [<refundId>…]     → creditRefund
 *   dispute <tenant> <disputeId> [<disputeId>…]  → creditLostDispute
 *   manual <tenant> <dossier> <cents>[,<cents>…] → issueManualCreditNote (motif « Geste »)
 *   cancel <tenant> <dossier>                    → cancelDossierInvoice
 *   pdf <tenant> <invoiceId>                     → texte du PDF
 */
const [cmd, tenantId, ...ids] = process.argv.slice(2);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.SMTP_HOST = "127.0.0.1";
process.env.SMTP_PORT = "9"; // aucun email ne part d'ici (l'envoi est best-effort)
export {};

type R = { ok: boolean; reason?: string; remainingCents?: number; created?: boolean; creditNote?: { number: string; seq: number; demo: boolean; id: string } };
const short = (r: R) =>
  r.ok
    ? { ok: true, created: r.created, number: r.creditNote!.number, seq: r.creditNote!.seq, demo: r.creditNote!.demo, id: r.creditNote!.id }
    : { ok: false, reason: r.reason, ...(r.remainingCents !== undefined ? { remainingCents: r.remainingCents } : {}) };

async function main() {
  const cn = await import("../../lib/credit-notes");
  let out: unknown;
  if (cmd === "issue") {
    const { issueInvoice } = await import("../../lib/invoices");
    const r = await issueInvoice(tenantId, ids[0]);
    out = r.ok ? { ok: true, created: r.created, number: r.invoice.number, id: r.invoice.id } : { ok: false, reason: r.reason };
  } else if (cmd === "refund") {
    out = (await Promise.all(ids.map((id) => cn.creditRefund(tenantId, id)))).map(short);
  } else if (cmd === "dispute") {
    out = (await Promise.all(ids.map((id) => cn.creditLostDispute(tenantId, id)))).map(short);
  } else if (cmd === "manual") {
    out = (await Promise.all(ids[1].split(",").map((c) => cn.issueManualCreditNote(tenantId, ids[0], Number(c), "Geste")))).map(short);
  } else if (cmd === "cancel") {
    out = short(await cn.cancelDossierInvoice(tenantId, ids[0], ""));
  } else if (cmd === "pdf") {
    const { getInvoice, invoiceAttachment } = await import("../../lib/invoices");
    const { pdfText } = await import("../helpers/invoice");
    const inv = await getInvoice(tenantId, ids[0]);
    out = inv ? pdfText((await invoiceAttachment(inv)).bytes) : null;
  }
  console.log(JSON.stringify(out));
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
