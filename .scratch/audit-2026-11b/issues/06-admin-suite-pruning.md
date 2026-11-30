# Élagage de la suite admin

Status: resolved — phase 2 appliquée : 441 → 360 tests déclarés (−81), 11 278 → 10 512 lignes ; projet admin 364/365 puis le seul échec (causé par l'élagage) corrigé et revérifié ; 1 test gardé contre le plan ; détail dans 06-plan.md § Appliqué

## Problème
`e2e/admin/` = 45 specs, ~11 300 lignes, ~10 min de pre-push. L'humain pense qu'il y a trop de tests. Objectif : garder la même protection avec moins de tests.

## Attendu (phase 1 : analyse, aucune suppression)
Pour chaque spec admin : ce qu'il protège, doublons avec d'autres specs (admin, mobile, public, unit), tests purement cosmétiques (couleur, texte statique), tests qui ne peuvent pas échouer. Produire `issues/06-plan.md` : tableau spec → garder / fusionner dans X / supprimer tests (noms) / remplacer par un unit test, avec la raison et le gain estimé (lignes, secondes). Ne jamais proposer de retirer le seul test d'un cas d'erreur, d'isolation multi-tenant, d'XSS ou d'accès non authentifié.
Phase 2 (après accord humain) : appliquer.

## Comments
- Specs touchés : reservations, reservation-edit, admin-errors, rules-pricing, rule-resolution, content-settings, gallery-photos, email-settings, parametres, polish, rules-booking-rules, rules-manual-blocks, chambres, intake-admission, extras, fees-tax, dashboard, favicon, cron-booking-emails, email-reminder.
- `npx playwright test --project=admin --retries=0` : 364 passés, 1 échec (reservation-edit, causé par l'élagage) corrigé ; reservation-edit relancé seul 26/26. Durée mesurée 11,3 min.
- Vault mis à jour : `Tests de non-régression.md` (sections réservations, chambres, admission, 404, finitions, paramètres, règles, emails, favicon, contenu, galerie, cron, Extras, Frais/taxe).
- Rien n'est commité.
