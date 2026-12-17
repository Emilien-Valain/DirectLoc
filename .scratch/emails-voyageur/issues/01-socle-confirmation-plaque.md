# Socle `lib/email/` + confirmation dans le monde Plaque

Status: done

Voir `../PRD.md` (décisions 2, 3, 4, 5/14, 15, 16, 17, 18, 19, 21, 23, invariants). Référence visuelle : `docs/handoff/emails-design/maquettes/emails/confirmation-plaque.html`, code de référence `maquettes/generateur/` (`colors.py`, `build.py`, classe `Plaque` et `World` de `worlds.py`).

## À faire
- `lib/email/colors.ts` : port de `colors.py` (hex ↔ OKLCH, `bound`, `mix`, `contrast`).
- `lib/email/world.ts` : type `EmailWorld` (couleurs fixes, règles de la couleur de l'hôte en données, piles de polices, slots) + monde de base avec les défauts.
- `lib/email/worlds/plaque.ts` + registre `Record<TemplateName, EmailWorld>` : en attendant l'issue 03, les 7 autres clés pointent vers Plaque (le typage reste exhaustif).
- `lib/email/content.ts` : modèle de blocs indépendant du monde ; ici le type `confirmation` seulement (1 et N chambres, options, « Offert »).
- `lib/email/build.ts` : `renderGuestEmail(kind, world, data) → { subject, html, text }`, aucun nom de monde dedans. Préheader, `<head>` (color-scheme light only, media query 620 px), structure commune.
- Données nouvelles dans `DossierEmailData` : `checkInTime`, `checkOutTime`, `accessLines`, ville (`townName`), URL du site (domaine perso sinon `slug.directloc.app`), email du compte de l'hôte (Reply-To de secours). Les charger là où les données sont construites (`lib/queries/bookings.ts` et appelants).
- Titre « À {jour}, {prénom}. » (≤ 7 jours : jour seul ; sinon jour + date).
- Messages de l'hôte : chaîne actuelle inchangée + `nl2br`.
- Reply-To : `config.email ?? email du compte` ; « Une question ? Répondez simplement à cet email… ».
- `sendBookingConfirmation` passe par `renderGuestEmail` ; les 9 autres emails voyageur restent sur l'ancien layout jusqu'à l'issue 02.
- `scripts/render-emails.ts` : écrit les exemples (ici : confirmation × Plaque, 1 et 2 chambres) dans un dossier ignoré par git.

## Tests
Unitaires (`e2e/unit/`, projet `unit`) :
- `colors` : `bound` reproduit les hex de la SPEC (Plaque défaut → #1F3B7A, mur → #D5D0C2) ; couleur claire bornée ; contraste texte/fond ≥ 4,5:1.
- confirmation Plaque : objet = `guestSubject.confirmation` ; 0 `<link>`/`@import`/`@font-face`/`<svg>`/`<script>` ; < 100 Ko ; ≤ 1 `<img>` ; version texte contient chaque ligne du récap en « Libellé : valeur » et aucune ligne ne commence ni ne finit par « : ».
- Messages : `{prenom}`, `{lits}`, `{wifi}` remplis ; 2 chambres avec infos différentes (chaque message de chambre voit les siennes) ; message multi-lignes → `<br>` ; variable inconnue laissée telle quelle ; `<script>alert(1)</script>` échappé.
- Bornes : ville absente → pas de ligne ; logo absent ; pas de `config.email` → Reply-To = compte, aucun email affiché ; arrivée à J+3 vs J+60 (titre).
E2E : les tests qui lisent la confirmation (`e2e/helpers/mail-body.ts` et appelants) mis à jour et verts.

## Comments

- 2026-12-17 — fait.
  - `lib/email/` : `colors.ts`, `html.ts`, `format.ts`, `types.ts`, `messages.ts`, `content.ts`, `world.ts` (`defineWorld`, monde de base, `heroBand`), `worlds/plaque.ts` et `worlds/index.ts` (registre typé : les 8 clés pointent vers la Plaque jusqu'à l'issue 03), puis `build.ts` (`renderGuestEmail`).
  - `sendBookingConfirmation` passe par le nouveau rendu. Reply-To = `config.email`, sinon le premier compte de l'hôte (`loadEmailContext` charge aussi `tenants.domain` → `siteDomain` et `hostAccountEmail`).
  - `townName`, `placeLine` et `initials` déplacés dans `lib/place.ts`, réexportés par le site.
  - `scripts/render-emails.ts` → `.email-samples/` (ignoré par git).
- Écarts assumés avec les maquettes : l'heure d'arrivée est affichée telle que l'hôte l'a saisie (« à partir de 16:00 »). Une adresse saisie sur plusieurs lignes passe sur une seule ligne dans le pied.
- La confirmation salue par le prénom : le nom complet n'apparaît plus. `email-bounces.spec.ts` est adapté (aucune balise du nom n'est interprétée).
- Tests :
  - unitaires `email-worlds` : 15 ;
  - suite unitaire complète : 321 tests verts, plus `email-bounces` vert après l'adaptation ;
  - E2E `dossier-emails`, `resend-webhook`, `confirmation` et `dossier-booking` : 45/45 ;
  - Obsidian mis à jour.
