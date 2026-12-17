# Bornes de couleur : une seule vérité entre site et emails

Status: ready-for-agent

Dépend de 03. Voir `../PRD.md` (décisions 12, 20).

## À faire
- Test unitaire : lire `components/public/templates/*.css`, extraire les bornes appliquées à `--color-primary` / `--color-secondary` (`min(l, X)`, `min(c, Y)`, `max(l, Z)`, mélanges `color-mix` vers une teinte du monde) et vérifier qu'elles égalent les règles déclarées dans les mondes email.
- Le test doit nommer le monde et la borne en écart dans son message d'échec.
- Corriger `DESIGN.md` : borne Classique 0,42.

## Tests
Le test lui-même ; le faire échouer une fois en changeant une borne email pour vérifier qu'il attrape la dérive, puis remettre.
