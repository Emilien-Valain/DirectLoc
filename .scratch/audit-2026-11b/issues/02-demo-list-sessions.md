# Démo : list-sessions / revoke-sessions ouverts au compte partagé

Status: resolved — hook before Better Auth : 403 sur list/revoke-sessions, update-user, change-*, delete-user… pour le compte démo
Fichiers : `lib/auth.ts` (plugin demoSession, config betterAuth), `lib/demo.ts`

## Problème
Tous les visiteurs de `/essayer` partagent le même user démo. Les routes Better Auth par défaut `/api/auth/list-sessions` (renvoie ipAddress, userAgent, token des autres sessions) et `/api/auth/revoke-sessions` / `revoke-other-sessions` / `revoke-session` restent accessibles → fuite d'IP (RGPD) et déconnexion de toute la démo. Vérifier aussi `/update-user`, `/change-password`, `/change-email`, `/delete-user`.

## Correctif attendu
Hook `before` Better Auth (voir docs dans node_modules/better-auth) qui renvoie 403 sur ces chemins quand la session est celle de `demoUserEmail()`. Alternative complémentaire : ne pas stocker IP/UA pour les sessions démo.

## Tests
E2E : `/essayer` puis GET `/api/auth/list-sessions` → 403 ; POST revoke-sessions → 403 et session encore valide. Compte normal : list-sessions toujours 200.


## Comments
- Touché : `lib/auth.ts` (hook `before` sur le plugin demoSession, `getSessionFromCtx`), `lib/demo.ts` (`isDemoForbiddenAuthPath`).
- Tests : `e2e/public/demo-auth-routes.spec.ts` (E2E, non lancé).
- À lancer : `npx playwright test e2e/public/demo-auth-routes.spec.ts`
