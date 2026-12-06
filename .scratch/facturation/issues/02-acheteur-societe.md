# Facture au nom d'une société

Status: done

## À faire
- `dossiers` : `billing_company`, `billing_address`, `billing_vat_number` (NULL = particulier).
- Formulaire public (une et plusieurs chambres) : case « Facture au nom d'une société » qui déplie les 3 champs (raison sociale + adresse requises si cochée).
- Fiche Dossier admin : édition de ces champs tant qu'aucune facture n'est émise ; verrouillés ensuite.

## Tests
E2E : case cochée sans raison sociale → erreur ; 500 caractères ; XSS ; édition admin puis verrouillage après émission (dépend de 03) ; mobile.

## Comments

- Migration `db/migrations/0036_dossier_billing_company.sql` : `dossiers.billing_company`, `billing_address`, `billing_vat_number` (NULL = particulier). Appliquée à `directloc` (drizzle) et `directloc_test` (psql).
- Saisie : `companyBillingFields` / `companyBillingIssues` / `companyBillingRefine` (`lib/validation.ts`, branchés sur `bookingPublicSchema` et `dossierPublicSchema`), `companyBillingColumns` (`lib/invoicing.ts`, case décochée = tout NULL, TVA normalisée), passées à `createDossier` par `createBookingPublic` et `createDossierPublic`. Limites : raison sociale 200, adresse 500, n° de TVA facultatif (même forme que le vendeur). Case dans `components/public/GuestFields.tsx` (partagé par les deux formulaires, devenu client).
- Admin : `lib/dossier-billing.ts` (`updateDossierBilling`, filtre tenant ; `dossierInvoiceIssued(tenantId, dossierId)` renvoie false : **à brancher en issue 03** sur la table des factures, `InvoiceLockedError` est déjà levée), action `saveDossierBilling` (`lib/actions/invoicing.ts`), `DossierBillingForm` (`components/admin/DossierForms.tsx`), carte « Facturation » sur `app/admin/dossiers/[id]/page.tsx` (le formulaire est remplacé par « Facture émise » dès que `dossierInvoiceIssued` est vrai). Modifiable aussi sur un Dossier annulé ou terminé. Les formulaires de saisie manuelle (admin) ne proposent pas la case : l'hôte passe par la fiche Dossier.
- Tests : `e2e/public/company-billing.spec.ts` (14), `e2e/admin/dossier-billing.spec.ts` (6 + 1 skip « issue 03 »), `e2e/unit/dossier-billing.spec.ts` (4), `e2e/mobile/dossier-billing-mobile.spec.ts` (1). Passés avec dossier-booking, booking-flow, guest-contact, templates, dossier-admin, dossier-mobile : 139 passés / 1 skip ; projet unit complet : 206 passés. `tsc --noEmit` et eslint : OK.
- Obsidian : `Tests de non-régression.md`, `Schema DB.md` mis à jour.
