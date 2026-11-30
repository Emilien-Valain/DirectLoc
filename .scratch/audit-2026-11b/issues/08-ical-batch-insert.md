# Synchro iCal : un INSERT par événement

Status: resolved — upsert par lots de 500 (`excluded.*`), même clé de conflit, garde-fous intacts
Fichiers : `lib/ical-sync.ts:121-140`, `:199`

## Problème
Jusqu'à 5 000 `await db.insert` séquentiels par source, sources traitées en série (cron + bouton « synchroniser »).

## Correctif attendu
Insert par lots (~500) avec `onConflictDoUpdate` et `sql\`excluded.<col>\`` dans `set`, même clé de conflit qu'aujourd'hui. Même résultat en base (suppression des événements disparus, mise à jour des modifiés). Garder les garde-fous existants (2 Mo, 5 000 événements, SSRF).

## Tests
E2E `e2e/admin/ical-sync.spec.ts` doit rester vert ; ajouter si absent : un flux avec un événement modifié puis resynchronisé → mis à jour, pas dupliqué ; un événement retiré du flux → bloc supprimé.

## Comments
- Fichier : `lib/ical-sync.ts` (import `sql`, const `ICAL_INSERT_BATCH`). Dédoublonnage par uid dans le lot (dernier gagne) car Postgres refuse deux fois la même clé dans un INSERT ... ON CONFLICT ; suppression des disparus inchangée.
- tsc + eslint OK. Pas de test ajouté (logique liée à la DB).
- E2E à lancer ensuite : `e2e/admin/ical-sync.spec.ts`. Cas à ajouter (non fait, fichier occupé) : flux avec 2 VEVENT de même UID (pas d'erreur, dernier retenu) ; événement modifié puis resynchronisé → mis à jour sans doublon ; événement retiré → bloc supprimé ; flux > 500 événements (ex. 1 200) → tous insérés.
- E2E ajoutés (`e2e/admin/ical-sync.spec.ts`, bloc « upsert par lots ») : UID dupliqué (dernier gagne), modifié → mis à jour, retiré → supprimé, 650 événements → 650 blocs. 2 passages OK, tsc + eslint OK. Obsidian mis à jour.
