# Le compteur du Réseau des Voisins se gonfle à volonté

Status: resolved — `recordReferral` ignore un renvoi identique depuis moins de 10 min ; 3 tests ajoutés, 1 test adapté, specs réseau vertes.
Group: Nice to have
Effort: ~30 min
Fichiers : `lib/network.ts` (`recordReferral`), `e2e/public/network-referral.spec.ts`

## Problème

`GET /voisin/<slug>?checkIn&checkOut&adults…` (`app/voisin/[slug]/route.ts:L42`) écrit une ligne `referrals` à **chaque** appel. Le proxy limite seulement à 20 appels par minute et par IP (`proxy.ts`, règle `voisin`). N'importe qui (un bot, ou un hôte qui veut gonfler ses chiffres) peut appeler l'URL en boucle, et chaque appel compte comme un renvoi.

Ces lignes alimentent `networkCounts` (`lib/network.ts`, « envoyés / reçus ») affiché dans l'admin, et le bilan mensuel envoyé par email (`app/api/cron/network-report`). Exemple : un script qui appelle 20 fois par minute pendant une heure donne 1 200 « renvois envoyés » faux.

Il n'y a pas d'argent en jeu : seulement la crédibilité des chiffres du réseau.

## Correctif attendu

Dans `recordReferral` (`lib/network.ts`) : ne pas insérer si un renvoi **identique** existe déjà depuis moins de 10 minutes. Identique = même `fromTenantId`, `toTenantId`, `checkIn`, `checkOut`, `guestCount`, `kind`, et même `fromDossierId` (comparer `IS NULL` quand il est null : utiliser `isNull()` de drizzle, pas `eq(col, null)`).

```ts
/** Un même clic répété (rechargement, bot) ne compte qu'une fois par fenêtre. */
const REFERRAL_DEDUPE_MINUTES = 10;
```
Requête `select 1 … where … and created_at > now() - interval '10 minutes' limit 1` ; si une ligne est trouvée, `return`. La redirection vers le Voisin se fait quand même (la route ne change pas).

Choix assumé : on n'utilise pas d'index unique ni de verrou. Deux clics à la même milliseconde peuvent encore créer deux lignes, ce qui est acceptable. Le noter avec un commentaire `// shortcut: …` qui nomme la limite.

Ne pas stocker l'IP (pas de donnée personnelle dans `referrals`, voir ADR-0013).

## Avant de coder
Lire `e2e/public/network-referral.spec.ts` et `e2e/public/network-share.spec.ts`. Certains tests cliquent peut-être plusieurs fois avec les **mêmes** paramètres et attendent plusieurs lignes (par exemple `L278` lit les renvois triés par `created_at`). Si c'est le cas, adapter ces tests (paramètres différents par clic) plutôt que d'affaiblir la règle. Le dire dans Comments.

## Tests (`e2e/public/network-referral.spec.ts`)
1. Deux `GET /voisin/<slug>` identiques à la suite → les deux redirigent (302), une seule ligne `referrals`.
2. Même chose avec un `guestCount` différent (ou d'autres dates) → deux lignes.
3. Une ligne identique insérée en SQL avec `created_at = now() - interval '11 minutes'`, puis un clic → une nouvelle ligne (la fenêtre expire bien).
Nettoyage : le spec supprime déjà ses `referrals` (`L59`) ; vérifier que les nouveaux cas sont couverts.

## Docs
- Obsidian `Tests de non-régression.md` : les 3 cas.
- Page Obsidian du Réseau des Voisins (si elle existe) : « un clic identique répété en moins de 10 min compte une fois ».

## Acceptance
- Le même clic répété ne compte qu'une fois par période de 10 min, la redirection marche toujours, specs réseau vertes.

## Comments
- Fichiers : `lib/network.ts` (constante `REFERRAL_DEDUPE_MINUTES`, requête de dédoublonnage avant l'insert, `isNull()` si pas de `fromDossierId`), `e2e/public/network-referral.spec.ts` (3 tests ajoutés), `e2e/payment/network-notifications.spec.ts` (test `/voisin partagé` adapté), `Tests de non-régression.md` (Obsidian).
- Tests adaptés : `e2e/payment/network-notifications.spec.ts` « /voisin partagé » faisait 5 clics identiques sauf le `dossier` ; le dédoublonnage les réduit à une ligne. Chaque clic a maintenant `adults = 2 + i`. Les autres specs réseau cliquent avec des paramètres distincts (pas de changement).
- Résultats : `network-referral`, `network-share`, `network-notifications`, `network-report`, `network-counter` : 26/26 verts. `tsc --noEmit` OK. ESLint : 0 erreur ; 1 warning préexistant hors périmètre (`searchUrl` inutilisé, `network-referral.spec.ts` L96).
- Non fait : pas de page Obsidian dédiée au Réseau des Voisins (seules `Plan de développement.md` et `Ajout Post MVP.md` le mentionnent) ; rien à mettre à jour sur ce point. Pas de test de concurrence (limite assumée, `shortcut:`). Pas de vérification que les 3 nouveaux tests échouent sans le correctif.
