# Infos vendeur, régime de TVA et taux par ligne

Status: done

## À faire
- `tenants` : `legal_address`, `vat_regime` (enum `franchise` | `assujetti`, NULL = non renseigné), `vat_number`, `invoicing_enabled` (bool, défaut true).
- Taux de TVA (pourcentage, défaut 10) sur l'hébergement (par tenant), chaque Extra et chaque Fee ; recopié sur les lignes de réservation (ADR-0010/0011 : lignes instantanées).
- Paramètres → Infos légales : nouveaux champs ; taux visibles seulement si assujetti ; interrupteur « Facturer avec DirectLoc ».
- Fonction pure `missingInvoicingFields(tenant)` (adresse, SIRET, raison sociale, régime ; n° TVA si assujetti).
- Carte tableau de bord « Complétez vos infos de facturation » si incomplet et facturation active.
- Sonde : `v2.core.accounts.retrieve(id, { include: ["identity"] })` en test ; si l'adresse est lisible, bouton « Reprendre depuis Stripe ». Sinon, noter ici et ne rien faire.

## Tests
Unitaire `missingInvoicingFields` (franchise sans n° TVA = complet, assujetti sans n° = incomplet). E2E : édition, taux 0 / 5.5 / 20 / valeurs invalides (-1, 101, abc), XSS dans l'adresse, carte tableau de bord affichée puis cachée, isolation tenant.

## Comments

- Migration `db/migrations/0035_invoicing_seller_vat.sql` : enum `vat_regime` ; `tenants` + `legal_address`, `vat_regime` (NULL = non renseigné), `vat_number`, `invoicing_enabled` (défaut true), `accommodation_vat_rate` (numeric 5,2, défaut 10) ; `extras.vat_rate` et `fees.vat_rate` (défaut 10, NOT NULL) ; `booking_lines.vat_rate` (nullable : NULL pour la taxe de séjour, hors champ TVA ; lignes existantes extra/fee mises à 10). Appliquée à `directloc` (drizzle) et `directloc_test` (psql).
- Module pur `lib/invoicing.ts` : `missingInvoicingFields` (raison sociale, SIRET, adresse du siège, régime ; n° de TVA si assujetti), `parseVatRate`, `formatVatRate`, `normalizeVatNumber`/`isVatNumber`, `FRANCHISE_MENTION`, `DEFAULT_VAT_RATE`. Action `lib/actions/invoicing.ts` (`saveInvoicingSettings`), section `components/admin/InvoicingSettingsSection.tsx` (formulaire à part dans l'onglet Documents légaux, au-dessus de l'identité légale ; raison sociale et SIRET restent dans « Identité légale »). Taux sur les Options/Frais : champ `vatRate` du formulaire, montré seulement si assujetti ; absent du POST = taux inchangé (10 à la création). Copie sur `booking_lines.vat_rate` dans `lib/booking-intake.ts` (lignes conservées : taux figé ; catalogue : taux courant). Carte `InvoicingNudge` du tableau de bord (`lib/queries/dashboard.ts` → `setup.invoicingMissing`), cachée si facturation coupée, infos complètes ou tenant démo.
- Décisions : les infos incomplètes s'enregistrent (brouillon), seule l'émission sera bloquée (issue 03/04) ; le n° de TVA est effacé en repassant en franchise ; n° normalisé (`FR12345678901`) ; l'ancien champ `touristTax.vat` (taxe en %, config JSON) reste distinct de `accommodation_vat_rate` : à unifier plus tard si voulu.
- Sonde Stripe : conclusion « pas de bouton ». La clé de `.env.local` est un placeholder (30 caractères, Stripe répond `invalid_v2_key`) et aucun tenant de dev n'a de compte connecté : pas pu tester un appel réel. D'après les types du SDK, `accounts.retrieve(id, { include: ["identity"] })` expose `identity.business_details.address` et `registered_name`, mais pas le n° de TVA, et rien ne prouve qu'un compte `dashboard: full` en renvoie le contenu à la plateforme. À retester avec une vraie clé test et un compte connecté ayant terminé son onboarding avant d'ajouter « Reprendre depuis Stripe ».
- Tests : `e2e/unit/invoicing.spec.ts` (12), `e2e/admin/invoicing-settings.spec.ts` (25), `e2e/mobile/invoicing-mobile.spec.ts` (1). Passés avec les specs voisines (legal-documents admin + mobile, parametres, extras, fees-tax, dashboard, a11y, empty-states) : 116 passés / 0 échec ; projet unit complet : 202 passés. `tsc --noEmit` et `eslint` sur les fichiers touchés : OK.
- Obsidian : `Tests de non-régression.md`, `Schema DB.md` mis à jour.
- « Reprendre depuis Stripe » ajouté (sonde réelle sandbox : comptes `express` renvoient `registered_name` et `address`, pas de n° TVA ni SIREN ; comptes `dashboard: full` non vérifiés, bouton absent s'ils sont vides). `lib/stripe-identity.ts` (best-effort, timeout 3 s), `formatStripeAddress`/`readStripeIdentity` dans `lib/invoicing.ts`, bouton dans `InvoicingSettingsSection` (raison sociale relayée à `LegalDocumentsSection` via `SettingsPageClient`). Tests : `e2e/admin/stripe-identity-prefill.spec.ts`, `e2e/mobile/stripe-identity-prefill-mobile.spec.ts`, 3 unitaires dans `e2e/unit/invoicing.spec.ts` ; faux Stripe étendu. Non lancés (serveur dev sur :3000). `tsc` et eslint OK.
