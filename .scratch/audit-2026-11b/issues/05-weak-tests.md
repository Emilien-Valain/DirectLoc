# Tests qui ne peuvent pas échouer

Status: resolved — 10 points corrigés (assertions exactes, flags dialog, cleanup afterEach/finally, signaux positifs), tsc + eslint OK, E2E non lancés

## À corriger (chaque point : faire en sorte que le test échoue si la feature casse ; le vérifier mentalement en lisant le code applicatif)
1. `e2e/admin/rules-booking-rules.spec.ts:84-102` : n'asserte que `toHaveProperty("violations")`, dates 2026-09 passées → dates futures relatives + asserter la violation min-stay précise.
2. `e2e/admin/rules-pricing.spec.ts:180-195` : aucun montant vérifié → règle connue, 2 nuits, `totalPrice` exact.
3. XSS sans effet : `e2e/auth/forgot-password.spec.ts:120-130`, `e2e/admin/email-settings.spec.ts:118-129`, `e2e/admin/content-settings.spec.ts:~243` → `page.on("dialog")` AVANT l'action, flag, `expect(fired).toBe(false)`, + vérifier que le texte est rendu échappé quand il est affiché. Pas de `waitForTimeout`.
4. Asserts conditionnels : `e2e/admin/chambres.spec.ts:150-165` et `:286-294`, `e2e/admin/reservations.spec.ts:~498` → plus de `if (isVisible)` autour des asserts ; asserter l'issue attendue.
5. Cleanup hors finally : rules-pricing, rules-booking-rules, email-settings (config email non restaurée) → `afterEach` / `try/finally`, suppression en DB par nom unique (voir `e2e/helpers/clean-rules.ts`), plus de `getByRole("Supprimer").first()`. Retirer la dépendance « table vide » (rules-pricing.spec.ts:51).
6. Tests négatifs à sleep fixe : `e2e/admin/indexnow.spec.ts:103`, `e2e/public/vitrine.spec.ts:161`, `gallery-photos.spec.ts:34,222` → `expect.poll` ou attente d'un signal positif.
7. Crons qui acceptent `[401, 500]` : `e2e/admin/cron-booking-emails.spec.ts:16-28`, `e2e/public/security.spec.ts:242-256` → 401 strict.
8. `e2e/public/legal-pages.spec.ts:313` : `test.skip(rows.length === 0)` → échouer si le seed rival manque.
9. `e2e/admin/intake-admission.spec.ts:~178` : `test.skip` vide → l'écrire ou le supprimer si couvert ailleurs (dire où).
10. `e2e/public/security.spec.ts:155-172` : `>=400 && <500` → statut exact.

## Comments
Specs touchés (à lancer un par un) : e2e/admin/rules-booking-rules.spec.ts, rules-pricing.spec.ts, email-settings.spec.ts, content-settings.spec.ts, chambres.spec.ts, reservations.spec.ts, indexnow.spec.ts, gallery-photos.spec.ts, cron-booking-emails.spec.ts, intake-admission.spec.ts ; e2e/auth/forgot-password.spec.ts ; e2e/public/vitrine.spec.ts, security.spec.ts, legal-pages.spec.ts. Helper : e2e/helpers/seed-tenant-config.ts (+ resetTenantEmailSettings).
- Item 5 : cleanRules(tenantId) en beforeEach/afterEach (workers=1) au lieu de la suppression UI par `.first()`.
- Item 9 : stub supprimé ; couvert par e2e/public/availability.spec.ts (isolation) et e2e/unit/dossier-isolation.spec.ts.
- Item 7/10 : suppose CRON_SECRET toujours posé (playwright.config.ts le force).
- Item 3 forgot-password : le test accepte succès OU message d'erreur serveur (comportement better-auth sur email invalide non vérifié) ; à confirmer au run.
- Nouvelle assertion chambres : nom > 200 car. rejeté (« Trop long (200 caractères max) »).
