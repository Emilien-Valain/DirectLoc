# Validation de délivrabilité et documentation

Status: ready-for-human

Dépend de 02 et 03. Voir `../PRD.md` (décisions 10, 11, 9) et `docs/handoff/emails-design/BRIEF.md` (« Délivrabilité »).

## À faire
- `scripts/render-emails.ts` : les 80 exemples ; relire la version texte de chacun.
- mail-tester : au moins la confirmation de chaque monde, score ≥ 9/10. Envoi réel (hors démo) vers une boîte `@laposte.net`, Gmail et Outlook : arrive en boîte de réception, rendu correct, lisible images bloquées. **Action humaine : choix des boîtes, envoi depuis un environnement autorisé.**
- Docs :
  - ADR `docs/adr/` « Un monde email = une configuration » (pourquoi pas de `if monde`, registre typé, contenu une fois).
  - `DESIGN.md` : section emails par monde (rôle de la couleur, bornes, piles de polices, règles de délivrabilité).
  - Obsidian : `Tests de non-régression.md` (tests des issues 01–04) et la doc emails / Resend concernée.
  - `CONTEXT.md` si un terme nouveau apparaît (« monde email »).
- Ouvrir l'issue séparée « emails hôte au style admin » (décision 9).

## Tests
Suite complète (pre-push) verte.
