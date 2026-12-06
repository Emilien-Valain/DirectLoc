# Page Factures, exports, conservation

Status: done
Dépend de : 03

## À faire
- `/admin/factures` : liste factures + avoirs, filtre par mois (`?mois=2026-12`, valeur invalide → mois courant), liens PDF.
- Export CSV du mois (numéro, date, client, HT/TVA/TTC par taux, taxe de séjour) et ZIP des PDF.
- Démo exclue des exports.
- Conservation : la suppression d'un tenant ne supprime pas ses factures (pas de `ON DELETE CASCADE`), à documenter dans `Déploiement.md`.

## Tests
E2E : filtre, querystring malformé, CSV (en-têtes, montants), ZIP non vide, accès sans session → `/login`, isolation tenant, mobile.

## Comments

## Comments

- Page `app/admin/factures/page.tsx` (entrée « Factures » de la navigation, icône `Invoices`) : documents du mois sur la date d'émission **à l'heure de Paris** (comparaison SQL `AT TIME ZONE 'Europe/Paris'`), factures puis avoirs par rang ; colonnes numéro, date, client (société, voyageur dessous), TTC, statut (Émise / Acquittée / Annulée / « Avoir sur F-… »), liens Dossier et PDF ; totaux HT, TVA par taux, taxe de séjour, TTC (avoirs déduits) ; mois précédent/suivant (suivant plafonné au mois courant) ; état vide. `?mois=` invalide ou absent → mois courant (`parseMonth`, `lib/invoice-ledger.ts`).
- CSV `GET /api/admin/factures/csv?mois=` : `;`, virgule décimale, BOM, CRLF ; colonnes numéro, type, date, facture d'origine, client, n° TVA client, HT, TVA, puis HT/TVA pour 0 / 5,5 / 10 / 20 % (plus tout autre taux présent dans le mois : colonnes dynamiques en plus des quatre fixes), taxe de séjour, TTC (= HT + TVA + taxe). Les cellules texte commençant par `= + - @` (ou tab/CR) sont préfixées d'une apostrophe ; les nombres négatifs (avoirs) ne le sont pas.
- ZIP `GET /api/admin/factures/zip?mois=` : un PDF par numéro (`F-2026-0001.pdf`, `A-…`), 404 si mois vide. Dépendance : **`fflate@0.4.9`** (zip pur JS, ~30 ko, sans dépendance, déjà installée en transitif via `posthog-js` ; ajoutée explicitement dans `package.json` plutôt que d'en introduire une nouvelle, niveau 0 : les PDF sont déjà compressés).
- Démo : la page n'affiche que les factures `demo = true` (mention SPÉCIMEN, sans boutons) ; les routes d'export répondent 403 au tenant démo et ne lisent jamais que `demo = false`.
- Conservation : FK sans cascade confirmées (un `DELETE FROM tenants` d'un tenant facturé échoue en 23503, testé). Aucun chemin de suppression de tenant dans l'app ni `scripts/` (seuls des tests suppriment des tenants jetables, sans factures). Documenté dans `Déploiement.md` (« Conservation des factures »).
- Tests : `e2e/admin/invoices-page.spec.ts` (12 : liste, navigation + frontière de mois Paris, querystrings malformées, mois vide, CSV, ZIP, sans session, isolation tenant, XSS, démo, conservation), `e2e/mobile/invoices-page-mobile.spec.ts` (1). Passés avec a11y, mobile-layout, polish, empty-states, auth/login, mobile/admin-app, invoice-pdf, dossier-billing ; `tsc --noEmit` et eslint OK. Obsidian : `Tests de non-régression.md`, `Déploiement.md`.

**2026-12-06 : lien « Dossier » (ADR-0012)** : pour un Dossier d'UNE réservation (annulées comprises, comme `dossierSizes`), le lien de chaque ligne mène à la fiche Réservation `/admin/reservations/<id>` ; fiche Dossier seulement pour 2+ réservations (ou Dossier sans réservation). `singleBookingIds` ajouté dans `lib/queries/dossiers.ts`. Tests : `e2e/admin/reservation-refund-and-invoice-links.spec.ts`, `e2e/mobile/reservation-refund-mobile.spec.ts`.
