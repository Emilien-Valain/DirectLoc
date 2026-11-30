# Limites de débit : recherche publique et IPv6

Status: resolved — `/reserver/chambres` limité (60/min) ; clé IP normalisée /64 partagée proxy + actions
Fichiers : `proxy.ts:100-130` (rate limit existant pour /api, /essayer, /voisin), `lib/actions/bookings-public.ts:59`, `lib/actions/dossier-public.ts:66`

## Problème
1. `/reserver/chambres` (page, pas /api) n'est pas limitée ; chaque requête fait ~3 requêtes SQL par chambre (`lib/holds.ts`), plus règles/prix → un robot peut saturer le pool (10 connexions).
2. Limite « 5 réservations / 10 min » comptée par IP complète : en IPv6 un bot tourne dans son /64.

## Correctif attendu
1. Ajouter `/reserver/chambres` à la règle de limite du proxy (même mécanisme que /essayer, seuil généreux : un humain qui change de dates ne doit pas être bloqué).
2. Une fonction unique qui normalise la clé IP (IPv6 → préfixe /64), utilisée par le proxy et les deux actions.

## Tests
Unit sur la normalisation (IPv4 inchangée, deux IPv6 du même /64 → même clé, IPv4-mapped `::ffff:1.2.3.4` → IPv4). E2E : N+1 requêtes rapides sur /reserver/chambres → 429 (si faisable sans casser les autres specs ; sinon le noter).


## Comments
- Touché : `lib/rate-limit.ts` (`ipRateKey`, `clientRateKey`), `proxy.ts`, `lib/actions/{bookings-public,dossier-public,callback}.ts`.
- Tests : `e2e/unit/rate-key.spec.ts` (unit, passent) ; `e2e/public/search-rate-limit.spec.ts` (E2E, non lancé).
- À lancer : `npx playwright test e2e/public/search-rate-limit.spec.ts`
