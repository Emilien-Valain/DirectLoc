# Facture : table, numérotation, instantané, PDF

Status: done
Dépend de : 01, 02

## À faire
- Table `invoices` : `tenant_id`, `dossier_id` (unique hors avoirs), `kind` (`invoice` | `credit_note`), `number`, `credits_invoice_id`, `issued_at`, `snapshot` (jsonb : vendeur, acheteur, lignes avec taux, totaux par taux, taxe de séjour, statut acquitté), `demo` (bool).
- Séquence par tenant et par kind, continue, attribuée dans la transaction d'émission (verrou sur une ligne compteur, pas de `max()+1` concurrent). Format `F-AAAA-NNNN` / `A-AAAA-NNNN`.
- `issueInvoice(tenantId, dossierId)` : refuse si facturation désactivée, infos incomplètes, déjà émise, aucune chambre confirmée/terminée, réservation OTA. Idempotent.
- Rendu PDF depuis l'instantané seul (réutiliser la mise en page de `lib/reservation-pdf.ts`) ; mentions : franchise 293 B ou TVA par taux, taxe de séjour hors TVA, « Acquittée le … » si soldé.
- Démo : séquence propre, filigrane « SPÉCIMEN ».
- ADR-0014, termes `Invoice` / `Credit note` dans `CONTEXT.md`.

## Tests
Unitaires : calcul des totaux par taux (arrondis au centime, 0 €, mix 10/20 %, franchise), format du numéro (1er janvier, 31 décembre, passage d'année). E2E : émission concurrente (2 appels → 1 facture, numéros sans trou), modification du Dossier après émission → PDF inchangé, isolation tenant sur le téléchargement, UUID inexistant → 404.

## Comments

- Migration `db/migrations/0037_invoices.sql` : enum `invoice_kind` (`invoice` | `credit_note`) ; table `invoices` (`tenant_id`, `dossier_id`, `kind`, `number`, `seq`, `credits_invoice_id` → invoices, `issued_at` timestamptz, `snapshot` jsonb, `demo`), FK **sans cascade** (conservation), uniques `(tenant_id, number)` et `(dossier_id) WHERE kind = 'invoice'` ; table `invoice_counters` (PK `tenant_id, kind, demo`, `last`). Appliquée à `directloc` (drizzle) et `directloc_test` (psql).
- Numérotation : compteur incrémenté par `INSERT … ON CONFLICT DO UPDATE SET last = last + 1 RETURNING` dans la transaction d'émission (verrou de ligne jusqu'au commit, rollback = rang rendu). La transaction verrouille d'abord le Dossier (`FOR UPDATE`) : deux émissions simultanées → une facture. Séquence **continue** d'une année sur l'autre (l'année du numéro = année d'émission à Paris) : justifié dans ADR-0014 (mis à jour).
- API pour les issues 04/05/06 :
  - `issueInvoice(tenantId, dossierId, now = new Date()): Promise<IssueResult>` (`lib/invoices.ts`) — `{ ok: true, invoice: InvoiceRow, created: boolean }` ou `{ ok: false, reason: "not_found" | "disabled" | "incomplete" | "ota" | "no_room", missing?: string[] }`. Idempotent (facture existante renvoyée avec `created: false`, même si la facturation a été coupée depuis). Seules les chambres `confirmed` / `completed` sont facturées ; OTA = une réservation dont `source` ∉ {direct, manual}.
  - `nextInvoiceSeq(tx, tenantId, kind, demo)` (même module) pour les avoirs ; `formatInvoiceNumber(kind, issuedAt, seq)`, `invoiceTotals(lines, regime)`, `invoiceYear`, `formatCents` et le type `InvoiceSnapshot` dans `lib/invoice-snapshot.ts` (pur).
  - `getInvoice(tenantId, id)` (undefined si id invalide / autre tenant), `getDossierInvoice(tenantId, dossierId)`.
  - `renderInvoicePdf({ kind, number, issuedAt, demo, snapshot }): Promise<{ bytes, filename }>` (`lib/invoice-pdf.ts`, pur, aucune lecture DB ; déterministe : dates du document = `issuedAt`) ; `filename` = `facture-F-2026-0001.pdf` / `avoir-…`. Prévu pour les avoirs : titre « AVOIR », `snapshot.creditsNumber` → « Annule la facture … », « Montant de l'avoir », montants négatifs acceptés.
  - Route `GET /api/admin/invoices/[id]/pdf` (session via proxy, 404 si id invalide / inconnu / autre tenant, 401 sans session).
  - Instantané (`InvoiceSnapshot`, version 1) : `seller` {name (raison sociale), tradeName, legalForm, siret, address, vatRegime, vatNumber, email, phone}, `buyer` {name, company (bool), guestName, address, vatNumber, email, country}, `stay` {checkIn, checkOut (AAAA-MM-JJ), nights}, `dossierRef`, `rooms[]` {name, guestCount, lines[] {kind accommodation|extra|fee|tax, label, quantity, unitPriceCents, totalCents (TTC), vatRate (null = taxe), exempt?}}, `totals` {byRate[] {rate, htCents, vatCents, ttcCents}, htCents, vatCents, ttcCents, touristTaxCents, totalCents}, `paidAt` (ISO ou null), `creditsNumber?`.
- Calculs : prix stockés TTC (hébergement = `total_price` − Σ lignes ; taux de l'hébergement = `tenants.accommodation_vat_rate` lu à l'émission ; Extras/Fees = `booking_lines.vat_rate` figé, 10 si NULL). Par taux : HT = round(TTC / (1 + taux)) sur le total du taux, TVA = TTC − HT. Franchise : aucune TVA. Lignes affichées en TTC avec leur taux (pas de PU HT par ligne : il ne retomberait pas juste au centime).
- « Acquittée le … » : `dossierMoney` (remboursements + litiges perdus) ; réglée sur place (`settled`) → dernier `bookings.paid_at` ; sinon payé en ligne sans reste → date du paiement (`payments.created_at`, faute de date d'encaissement). Total 0 € → jamais « acquittée ».
- `dossierInvoiceIssued` branché sur `invoices` ; `updateDossierBilling` verrouille désormais le Dossier dans une transaction (une émission simultanée passe avant ou après, jamais entre). Réinitialisation démo (`lib/demo-seed.ts`) : factures et compteur démo effacés (aucune valeur légale). `deleteOrphanDossiers` (helper E2E) garde les Dossiers facturés.
- Non fait ici (issues suivantes) : action serveur / boutons « Émettre maintenant », « Télécharger », « Renvoyer » (04 ; la carte « Facture émise » de la fiche Dossier n'a pas encore de lien PDF), émission par le cron, avoirs (05 ; aucune contrainte CHECK kind ↔ credits_invoice_id : à ajouter avec eux si voulu), page Factures (06). Mentions B2B (pénalités de retard, indemnité de 40 €) non portées.
- Tests : `e2e/unit/invoice.spec.ts` (15), `e2e/unit/invoice-issue.spec.ts` (5, sonde `invoice-issue-probe.ts`, concurrence réelle sur la DB de test), `e2e/admin/invoice-pdf.spec.ts` (3), test « après émission » activé dans `e2e/admin/dossier-billing.spec.ts`. Helper `e2e/helpers/invoice.ts` (`pdfText` : extraction du texte des PDF pdf-lib ; `sampleSnapshot`). Passés : projet unit complet 226, dossier-billing admin/unit/mobile + invoice-pdf 15, demo-reset/demo-guards/dossier-admin 19. `tsc --noEmit` et eslint : OK.
- Obsidian : `Tests de non-régression.md`, `Schema DB.md` mis à jour.
