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

## Comments

- 2026-12-17 — partie documentation faite :
  - ADR-0015 « A guest email world is a configuration » ;
  - `DESIGN.md` § « Guest emails » (couleurs, polices, structure, règles de délivrabilité) ;
  - Obsidian : `Phase 9 — Emails & Récupération.md` § 9.1b et `Tests de non-régression.md` (issues 01 à 04) ;
  - issue séparée `.scratch/emails-hote/issues/01-style-admin.md` (décision 9).
- `CONTEXT.md` reste inchangé : « monde email » est un terme de conception, pas un mot du domaine. Il est défini dans l'ADR et dans `DESIGN.md`.
- Relecture : la version texte des 10 types a été relue dans la Plaque. Pour les autres mondes, le test « aucune ligne ne commence ni ne finit par « : » » couvre les 80 combinaisons.
- `scripts/send-all-emails.ts <adresse> mondes[:carnet,…]` envoie la confirmation dans chaque monde, avec le nom du monde dans le nom de l'établissement. J'ai vérifié le script contre un SMTP fermé : rien n'est parti.
- **Reste, partie humaine :**
  1. mail-tester : une adresse par monde (`… <adresse-mail-tester> mondes:carnet`), objectif ≥ 9/10 ;
  2. envoi réel des 8 vers une boîte `@laposte.net`, une Gmail et une Outlook : arrivée en boîte de réception, rendu correct, lisible avec les images bloquées ;
  3. puis `Status: done`, et le push (le hook pre-push lance la suite E2E complète).
