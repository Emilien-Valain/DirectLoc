# An Invoice is an immutable snapshot, numbered per tenant, corrected only by a Credit note

A [[invoice|Invoice]] is issued in the [[tenant]]'s name (the seller), one per [[dossier|Dossier]], when the stay ends. At issue we copy everything it shows — seller and buyer identities, lines, VAT rates, totals per rate, tourist tax, paid status — into the invoice row, and every later rendering of the PDF reads that copy only. The Dossier may change afterwards (refund, late correction); the Invoice never does. A change after issue produces a [[credit-note|Credit note]] that cancels all or part of it.

Numbers come from one gap-free sequence per tenant, per kind and per demo flag (`F-YYYY-NNNN`, `A-YYYY-NNNN`), taken inside the issuing transaction from a counter row (`invoice_counters`) incremented by `INSERT … ON CONFLICT DO UPDATE … RETURNING`: the row stays locked until commit, and a rollback gives the number back. The issuing transaction first locks the Dossier row (`SELECT … FOR UPDATE`), so two concurrent issues for one Dossier run one after the other and the second returns the first's invoice; a partial unique index (one *in force* invoice per Dossier: `kind = invoice AND cancelled_at IS NULL`) and a unique `(tenant, number)` back this up. Invoices are never deleted, not even with their tenant (10-year legal retention): their foreign keys have no cascade. The demo tenant has its own sequence and a « SPÉCIMEN » watermark; its invoices, which have no legal value, are wiped with it at each demo reset.

The sequence is **continuous across years**: the year in the number is the issue year (Europe/Paris), but the rank does not restart on 1 January (F-2026-0412 is followed by F-2027-0413). French law accepts both, and a continuous counter avoids a per-year counter row and the "which year?" race at midnight on 31 December.

Stored prices (accommodation, Extras, Fees) are VAT-inclusive. Totals are computed in integer cents: per VAT rate, HT = TTC / (1 + rate) rounded to the cent on the rate's total (not line by line), VAT = TTC − HT, so HT + VAT always equals what the guest was charged. Lines show TTC amounts and their rate. A seller under *franchise en base* shows no VAT and the art. 293 B mention. The tourist tax is a separate line, outside VAT. « Acquittée le … » is printed only when the Dossier money logic (`dossierMoney`: online payment net of refunds and lost disputes, or rooms marked paid on site) shows nothing left to pay.

## Credit notes

A Credit note (`kind = credit_note`, `A-YYYY-NNNN`, its own sequence) always points to the invoice it corrects (`credits_invoice_id`; a CHECK constraint forbids an invoice with a parent or a refund link, a credit note without a parent). It is issued under the same Dossier lock, never for more than *billed − already credited*. Its snapshot copies seller, buyer and stay from the invoice and carries **negative** amounts (usual French accounting practice: invoice + credit notes = net revenue): the amount is split across the invoice's VAT rates and its tourist tax in proportion to what is left on each (largest remainder, so the parts add up to the cent and crediting the whole rest reverses each rate exactly); the HT of each part is computed as HT(cumulative credited) − HT(previously credited), so successive credit notes never drift from the invoice's VAT by rounding.

- **Automatic**: when a Refund becomes *succeeded* (app or Stripe dashboard, via webhook) or a Dispute is *lost* (the bank took the money back, counted as refunded) **after** the invoice was issued. One credit note per movement, enforced by unique partial indexes on `refund_id` / `dispute_id` (a replayed webhook returns the existing one). Capped at what is left (a refund of an overpayment credits only the rest). A refund made before issue produces no credit note: it is already on the invoice (see *Refunds before issue* below).
- **Manual**: free amount ≤ remaining with a mandatory reason, or « Annuler la facture » = credit note of the whole rest.
- The credit note that brings the remaining to zero sets `invoices.cancelled_at` on the invoice — the only column of an issued invoice that ever changes; its snapshot stays frozen. The Dossier may then receive a new invoice (next `F-` number), which the partial unique index allows.
- Sent to the guest by email with its PDF when there is an address (never from the demo tenant).

## Refunds before issue

A Refund (non-failed, `created_at` ≤ issue time) or a lost Dispute (`closed_at` ≤ issue time) that predates the invoice is a price reduction acquired at the date of the sale: French law puts it **on the invoice itself** (art. L441-9 Code de commerce: « toute réduction de prix acquise à la date de la vente … directement liée à cette opération »; the VAT base is net of rebates, art. 267 CGI). The invoice therefore carries a last section « Remise » with negative lines `kind = discount`, « Remise (geste commercial) », one per VAT rate, the amount split across rates in proportion to what each rate bills (largest remainder, exact to the cent — the same `splitCredit` as credit notes); the tourist tax is reduced only by what exceeds the services (a full refund), since it is owed per night and person, not on the price. Totals per rate are then computed on the net, so a later credit note's « remaining » is the net per rate and cancelling it reverses the invoice's VAT exactly. Movements after issue still give credit notes: the boundary is the same timestamp on both sides, so each movement is counted exactly once.

Only the part of those movements that is a rebate on what is billed is deducted (`preIssueDiscountCents`, pure): a cancelled room is already off the invoice, so money returned for it must not be deducted twice.
- A movement linked to a cancelled room (`refunds.booking_id`) first returns that room's price; only an excess over it is a rebate. A cancellation fee kept by the hotel never absorbs a later gesture.
- The remaining overpayment (paid online − due, minus the cancelled rooms already returned by a linked movement) absorbs the other movements first: refunding a cancelled room without linking it, or a price drop, is not deducted.
- The rest is the rebate, capped at the invoice total.

« Acquittée » keeps reading `dossierMoney`, which counts the same refunds and lost disputes: paid 254 €, refunded a 30 € gesture → invoice 224 €, nothing left to pay, « Acquittée ».

**Fully refunded before issue (net 0): no invoice** (`issueInvoice` refuses with `refunded`, no number consumed; the Dossier card says so). An invoice at 0 € would carry no amount to collect nor VAT, could not be cancelled (a credit note needs something left to credit) and would be mailed to the guest as « votre facture : 0 € ». If money is later charged again, « Émettre maintenant » issues it then.

Known limit: a refund still *pending* at issue is deducted (as `dossierMoney` counts it); if Stripe later fails it, the invoice is understated — fix by « Annuler la facture » then « Émettre maintenant », which recomputes without the failed refund.

## Rejected alternatives

- *Credit note for a refund made before issue* — the invoice would show a price that was never the sale price, and a credit note must refer to an invoice issued before the reduction; L441-9 wants the reduction on the invoice.
- *Deduct every refund not linked to a cancelled room* (link-only rule) — a cancelled room refunded without the link, or a price drop refunded, would be deducted twice; hence the overpayment absorption above.
- *Invoice at 0 € when everything was refunded* — see above.

- *Drop the one-invoice-per-Dossier index and rely on the application lock only* to allow re-issue after cancellation — the lock is enough today, but the partial index on `cancelled_at IS NULL` keeps a database-level guarantee for any future code path.
- *Positive amounts on credit notes* — also legal, but every export and sum would have to flip the sign by kind.

- *Render the PDF live from the Dossier* (like the confirmation PDF) — the same invoice number would show different amounts over time, which French law forbids.
- *Edit or delete an issued invoice* — breaks the gap-free sequence; corrections must be traceable.
- *`max(number) + 1`* — two concurrent issues (cron and « Émettre maintenant ») would get the same number.
- *Issue at payment* — extras, modifications and partial cancellations before departure would each need a credit note.
