# Bornes de couleur : une seule vérité entre site et emails

Status: done

Dépend de 03. Voir `../PRD.md` (décisions 12, 20).

## À faire
- Test unitaire : lire `components/public/templates/*.css`, extraire les bornes appliquées à `--color-primary` / `--color-secondary` (`min(l, X)`, `min(c, Y)`, `max(l, Z)`, mélanges `color-mix` vers une teinte du monde) et vérifier qu'elles égalent les règles déclarées dans les mondes email.
- Le test doit nommer le monde et la borne en écart dans son message d'échec.
- Corriger `DESIGN.md` : borne Classique 0,42.

## Tests
Le test lui-même ; le faire échouer une fois en changeant une borne email pour vérifier qu'il attrape la dérive, puis remettre.

## Comments

- 2026-12-17 — fait.
  - Chaque `HostColorRule` nomme sa variable CSS du site (`siteVar`). Le test la lit dans `<tpl>.css` et compare les bornes et le mélange. En cas d'échec, il nomme le monde, la couleur, le fichier et la variable. Vérifié avec une dérive volontaire (Carnet `cMax` 0,17), puis remis.
  - En plus de ce que l'issue demandait, j'ai supprimé un doublon : les couleurs par défaut passent de `PublicLayout` (`WORLDS`) à `lib/site-templates.ts` (`SITE_TEMPLATES`), lu par le site et par les emails. Le `fallback` des règles email est supprimé, et la table indique aussi le fichier CSS du template au test.
  - `DESIGN.md` : borne de Classique à 0,42 ; les références à `WORLDS` pointent vers `SITE_TEMPLATES`. La recette « nouveau monde » inclut maintenant son monde email.
  - Tests : `email-worlds` 33/33 verts, `public/templates` 63/63 verts.
