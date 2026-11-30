# Pages publiques : requêtes en trop

Status: open
Fichiers : `lib/pricing.ts:32-50` (getMinPricePerNight), `app/page.tsx:33`, `app/chambres/page.tsx:27`, `app/chambres/[slug]/page.tsx:64-79`, `lib/demo.ts` (isDemoTenant), `components/public/PublicLayout.tsx:81`, `lib/seo.ts:50`

## Problème
1. `getMinPricePerNight` fait 2 requêtes par chambre, appelée en boucle sur chaque page publique (N+1). Sur `/chambres/[slug]`, les prix des autres chambres sont calculés deux fois (`others` puis `all` pour le template carnet).
2. `isDemoTenant(tenantId)` refait une requête `tenants` alors que le tenant est déjà chargé, 2 fois par rendu public.

## Correctif attendu
1. Une variante qui prend toutes les chambres du tenant : charger les règles une fois, calculer en mémoire. Sur `[slug]`, calculer une fois et dériver.
2. `isDemoTenant` enveloppé dans `cache()` de React (dédup par requête) ou comparaison du slug déjà connu. Pas de cache inter-requêtes (pas de `use cache`) : hors périmètre.
Résultat identique au centime : même prix affichés.

## Tests
Unit (`e2e/unit/`) : prix mini multi-chambres = ancien calcul (règle tarifaire, chambre sans règle, prix 0 refusé déjà). E2E existants sur les pages chambres doivent rester verts.
