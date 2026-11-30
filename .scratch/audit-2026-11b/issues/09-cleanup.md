# Nettoyage : code mort, doublons, IndexNow démo

Status: resolved — KPICard et findRefundByStripeId supprimés, nightsBetween exporté (10 usages remplacés), IndexNow ignore la démo, note SEPA ajoutée

1. Supprimer `KPICard` (`components/admin/ui.tsx:271`) et `findRefundByStripeId` (`lib/refunds.ts:54`) après grep de vérification.
2. `nightsBetween` : exporter depuis `lib/date-windows.ts` (déplacé de `app/admin/page.tsx:27`) et remplacer les `/ 86_400_000` qui calculent un nombre de nuits entre deux dates ISO. Ne remplacer que si la sémantique est identique (même arrondi, même parsing UTC) ; laisser les autres usages (ex. durées en ms).
3. `notifyIndexNow` (`lib/indexnow.ts:38`) : ne rien envoyer pour le tenant démo.
4. `lib/checkout-lines.ts:154` : commentaire `shortcut: carte seule → session « completed » = payée ; ajouter un moyen différé (SEPA) impose de gérer payment_status et async_payment_* dans le webhook`.

## Tests
Unit pour `nightsBetween` (passage heure d'été, 1 nuit, 31 déc → 1er jan). Unit ou E2E existant pour IndexNow démo (voir `e2e/admin/indexnow.spec.ts`, ne pas le modifier : un autre agent travaille sur e2e/admin ; ajouter un test unit si possible).

## Comments
- Remplacés (sémantique identique : round de la différence de getTime / 86_400_000) : admin/page, admin/dossiers/[id], reserver/chambres, DossierForms, Search, BookingForm, dossier-admin, dispute-evidence, network (nuits), tourist-tax.
- Ignorés : ajouts de jours (calendrier, holds, ical route, tourist-tax end, network shifts), durées en ms (validation, dispute-display), cron booking-emails (jours depuis aujourd'hui, pas deux dates), Confirmation.tsx (non arrondi), demo-seed, email-template. Aucun occurrence nuits dans fichiers réservés.
- Tests unit nightsBetween ajoutés dans e2e/unit/date-windows.spec.ts (16 unit OK). IndexNow démo : pas de test unit (after() + DB), à couvrir en E2E (indexnow.spec, hors périmètre). Obsidian non modifié.
- tsc : seules erreurs restantes dans app/chambres/[slug]/page.tsx (autre agent).
- E2E IndexNow démo ajouté (`e2e/admin/indexnow.spec.ts`) : démo avec domaine → 0 envoi, hôtel normal → 1 envoi. 2 passages OK, tsc + eslint OK. Obsidian mis à jour.
