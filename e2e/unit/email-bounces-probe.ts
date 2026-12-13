/**
 * Sonde exécutée en sous-processus par `email-bounces.spec.ts` : appelle la logique de
 * `lib/email-bounces.ts` (ce qu'appellent les server actions après la session) au nom du tenant A.
 * Argument unique : JSON { tenantA, confirmed, pending, rivalBounce, ownBounces: {kind: id}, pastDossier, hotel }.
 * Imprime en JSON le résultat de chaque appel.
 */
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
export {};

type Input = {
  tenantA: string;
  confirmed: string;
  pending: string;
  rival: string;
  rivalBounce: string;
  unknown: string;
  ownBounces: Record<string, string>;
  dismissBounce: string;
  pastDossier: string;
  hotel: string;
};

async function main() {
  const input = JSON.parse(process.argv[2]) as Input;
  const lib = await import("../../lib/email-bounces");
  const { guestSubject } = await import("../../lib/email-kinds");
  const { issueInvoice } = await import("../../lib/invoices");
  const { issueManualCreditNote } = await import("../../lib/credit-notes");
  const { tenantA } = input;
  const out: Record<string, unknown> = {};

  // « Renvoyer la confirmation » (carte Voyageur).
  out.confRival = await lib.resendConfirmation(tenantA, input.rival);
  out.confPending = await lib.resendConfirmation(tenantA, input.pending);
  out.confUnknown = await lib.resendConfirmation(tenantA, input.unknown);
  out.confNotUuid = await lib.resendConfirmation(tenantA, "pas-un-uuid' OR 1=1 --");

  // Isolation des refus : un refus d'un autre tenant = introuvable, rien n'est envoyé ni supprimé.
  out.resendRival = await lib.resendBounce(tenantA, input.rivalBounce);
  out.dismissRival = await lib.dismissBounce(tenantA, input.rivalBounce);
  out.resendNotUuid = await lib.resendBounce(tenantA, "x' OR 1=1 --");
  out.dismissOwn = await lib.dismissBounce(tenantA, input.dismissBounce);
  out.dismissAgain = await lib.dismissBounce(tenantA, input.dismissBounce);

  // Un renvoi par type d'email.
  for (const [kind, id] of Object.entries(input.ownBounces)) out[`resend_${kind}`] = await lib.resendBounce(tenantA, id);

  // Facture puis avoir d'un séjour passé : émis ici, refus enregistré avec le vrai numéro, renvoyé.
  const issued = await issueInvoice(tenantA, input.pastDossier);
  if (!issued.ok) throw new Error(`facture non émise : ${issued.reason}`);
  await lib.recordBounce(tenantA, input.pastDossier, {
    kind: "invoice",
    subject: guestSubject.invoice(issued.invoice.number, input.hotel),
    reason: "550 test",
    transient: true,
  });
  const credit = await issueManualCreditNote(tenantA, input.pastDossier, 1000, "Geste commercial");
  if (!("creditNote" in credit)) throw new Error("avoir non émis");
  await lib.recordBounce(tenantA, input.pastDossier, {
    kind: "credit_note",
    subject: guestSubject.credit_note(credit.creditNote.number, input.hotel),
    reason: "550 test",
    transient: true,
  });
  const past = await lib.getDossierBounces(tenantA, input.pastDossier);
  out.invoiceNumber = issued.invoice.number;
  out.creditNumber = credit.creditNote.number;
  for (const b of past) if (b.kind === "invoice" || b.kind === "credit_note") out[`resend_${b.kind}`] = await lib.resendBounce(tenantA, b.id);

  // Même email refusé deux fois : une seule ligne, mise à jour.
  await lib.recordBounce(tenantA, input.confirmed, { kind: "reminder", subject: "Rappel : votre séjour demain — X", reason: "first", transient: true });
  await lib.recordBounce(tenantA, input.confirmed, { kind: "reminder", subject: "Rappel : votre séjour demain — X", reason: "second", transient: false });
  out.dedupe = (await lib.getDossierBounces(tenantA, input.confirmed)).filter((b) => b.kind === "reminder").map((b) => ({ reason: b.reason, transient: b.transient }));

  console.log(JSON.stringify(out));
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
