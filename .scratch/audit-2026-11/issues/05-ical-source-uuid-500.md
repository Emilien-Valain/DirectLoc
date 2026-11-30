# Id malformé → 500 sur suppression/activation d'une source iCal

Status: resolved — toggle/delete iCal ignorent un sourceId non-UUID (isUuid), plus de 500
Group: Nice to have
Effort: ~10 min
Fichiers : `lib/actions/ical-sources.ts`, `e2e/admin/admin-errors.spec.ts` (ou `e2e/admin/ical-sync.spec.ts`)
Même agent que l'issue 01, à faire **avant** elle (même fichier).

## Problème

`deleteIcalSource` (`lib/actions/ical-sources.ts:L41`) et `toggleIcalSource` (`L65`) lisent `sourceId` depuis le formulaire et le passent tel quel à Postgres. Seul un `sourceId` vide est refusé. Une valeur qui n'est pas un UUID (par exemple `abc`, via un champ caché modifié) fait lever Postgres (`invalid input syntax for type uuid`) : la server action plante et l'admin voit une page d'erreur 500.

La règle du projet (CLAUDE.md, « Paramètres invalides ») est : jamais de 500 sur un id invalide. Le même défaut a déjà été corrigé ailleurs (audit 2026-10 #06 et 2026-10b #06) avec `isUuid`.

## Correctif attendu

Dans les deux fonctions, remplacer le contrôle `if (!sourceId) throw …` par :
```ts
const sourceId = formData.get("sourceId");
if (typeof sourceId !== "string" || !isUuid(sourceId)) return;
```
(`isUuid` vient de `@/lib/validation`.) Un id inconnu ou malformé ne fait rien, comme un id valide d'un autre tenant aujourd'hui (le filtre `tenantId` ne touche aucune ligne). Vérifier que les composants appelants (`components/admin/IcalSourcesSection.tsx`) ne dépendent pas de l'exception levée.

## Tests
Les server actions se testent mal en HTTP brut. Choisir l'une de ces options, dans l'ordre de préférence :
1. Dans `e2e/admin/ical-sync.spec.ts` : sur la page Paramètres, modifier en JS la valeur du champ caché `sourceId` d'un formulaire de suppression (`page.evaluate`) en `"pas-un-uuid"`, soumettre → pas de page d'erreur (aucun texte de `app/admin/error.tsx` visible), et la source réelle est toujours en base.
2. Même chose avec un UUID valide inexistant → rien ne change, pas d'erreur.
Nettoyer la source créée par le test.

## Docs
Obsidian `Tests de non-régression.md` : une ligne dans la section iCal.

## Acceptance
- Un `sourceId` malformé ou inconnu ne produit jamais de 500, et rien n'est supprimé ou modifié.

## Comments
Fichiers : `lib/actions/ical-sources.ts` (garde `isUuid` dans `deleteIcalSource` et `toggleIcalSource`, retour silencieux ; l'UI n'attendait pas l'exception).
Test ajouté : `e2e/admin/ical-sync.spec.ts` (« sourceId malformé ou inconnu ») : champ caché du formulaire Activer/Désactiver modifié en `pas-un-uuid` puis UUID inconnu, pas de page d'erreur, source inchangée. Attention : attendre l'hydratation (networkidle) avant de modifier le champ, sinon React le réinitialise.
Résultat : vert. Docs Obsidian mises à jour. Rien de reste.
