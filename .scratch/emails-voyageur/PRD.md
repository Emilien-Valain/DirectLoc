# Emails voyageur aux couleurs du site de l'hôte

Status: ready-for-agent

## Problème

Les 10 emails voyageur partent avec un layout unique (`renderEmailLayout`, `lib/email.ts`), qui ignore le template du site de l'hôte et applique ses couleurs sans les borner. Le voyageur ne reconnaît pas le site où il a réservé.

## Solution

Un layout email par monde du site (8 templates), dessiné par Claude Design : maquettes, SPEC et générateur Python dans `docs/handoff/emails-design/maquettes/`, brief dans `docs/handoff/emails-design/BRIEF.md`. Les règles de délivrabilité du brief priment (aucune ressource externe, objets inchangés, version texte propre, 0 ou 1 image).

## Décisions (session de grilling du 2026-12-17)

### Périmètre
1. Les 10 types d'email × les 8 mondes. Les combinaisons non maquettées (6 types, et 6 mondes hors confirmation) sont dérivées de la structure commune, sans repasser par Claude Design.
9. Emails envoyés à l'hôte et réinitialisation du mot de passe : hors périmètre, ancien layout conservé (issue séparée « emails hôte au style admin »).
13. Maquettes archivées dans `docs/handoff/emails-design/maquettes/` : référence visuelle, non exécutée.

### Architecture
2. Portage TS du générateur dans `lib/email/` : `colors.ts` (bornage OKLCH → hex), `build.ts` (structure commune), `worlds/*.ts` (un fichier par monde). Les `sendXxx` de `lib/email.ts` gardent leur signature. Pas de Python dans le code.
15. **Un monde = une configuration.** Objet `EmailWorld` : couleurs fixes, règles de la couleur de l'hôte (rôle, bornes L/C) en données, piles de polices, et « slots » de rendu (en-tête, pied, sur-titre, titre, titre de section, styles du récap, encadré message, bouton) avec des défauts dans un monde de base ; un monde ne surcharge que ce qui diffère. `build.ts` ne nomme aucun monde (pas d'équivalent des `isinstance` de `build.py`). Ajouter un monde = ajouter un fichier. Objectif : à terme beaucoup plus de templates ou de réglages de personnalisation.
16. **Contenu une seule fois.** Chaque type d'email est une description de blocs indépendante du monde (préheader, titre, récap, message de l'hôte, bloc pratique, bouton, question). Rendu = type × monde. Les `sendXxx` ne font plus qu'envoyer. `guestSubject` (`lib/email-kinds.ts`) reste la seule source des objets.
17. Registre `Record<TemplateName, EmailWorld>` : un template du site sans monde email casse `tsc`. Clé inconnue → Plaque (comme `PublicLayout`).
18. `renderGuestEmail(kind, world, data) → { subject, html, text }`, pur. `scripts/render-emails.ts` produit les 80 exemples dans un dossier ignoré par git (mail-tester, revue, futur aperçu admin — l'aperçu admin n'est pas dans ce lot).

### Contenu
3. Logo : remplace les initiales dans Linge et Classique, comme sur le site ; ignoré ailleurs.
21. Pas de photo de l'hôte.
4. Ville : `townName(config)` (`components/public/Site.tsx`) et `greeting()` (`lib/place.ts`) pour « Bons baisers de/du/des/d' ». Sans ville : Carte postale → nom de l'établissement, autres mondes → pas de ligne.
5/14. Reply-To = `config.email`, sinon l'email du compte de l'hôte. « Répondez simplement à cet email » est donc toujours vrai. Seul `config.email` est affiché dans le pied, jamais l'email du compte.
6. « Total du séjour » au lieu de « Total payé » quand le Dossier n'a pas été payé en ligne.
8. Annulation `payment_expired` : texte propre (« Le paiement n'a pas été finalisé dans le délai… »), motif « Paiement non finalisé ». « {hôtel} a annulé » seulement pour `admin`.
19. Titre « À {jour}, {prénom}. » : jour seul si l'arrivée est dans 7 jours ou moins, sinon jour + date (« À vendredi 14 mai, Claire. »).
23. Messages de l'hôte (confirmation, rappel, après séjour, message par chambre) : remplis par la chaîne actuelle, inchangée (`fillTemplate` + `emailVariables` + `generalContext` + `roomInfoVariables` : `{prenom}`, `{lits}`, `{wifi}`, `{code_acces}`, infos libres…), puis échappés **avec retours à la ligne conservés** (`nl2br`) dans « Un mot de la maison ». Les maquettes perdent les retours à la ligne : ne pas les copier sur ce point.

### Qualité
7. Version texte : pas de « : » orphelin (« Réservation annulée : », « : Arrivée » dans les maquettes) ; corrigé dans le markup, `htmlToText` inchangé.
11. Tests unitaires par type × monde ; bornage couleur (valeurs de référence du Python) ; E2E existants sur le contenu des emails mis à jour ; Obsidian `Tests de non-régression.md`.
12. Borne Classique = 0,42 (`standard.css`) ; corriger `DESIGN.md` (0,45).
20. Anti-dérive : un test lit les `min(l, X)` / `min(c, Y)` / `max(l, Z)` des `components/public/templates/*.css` et vérifie qu'ils égalent les bornes des mondes email.
10. Bascule des 8 mondes d'un coup, sans flag, après validation : mail-tester ≥ 9/10 par monde et envoi réel `@laposte.net`, Gmail, Outlook.

## Invariants (ne pas casser)
- Objets des emails : `guestSubject` inchangé (le webhook Resend classe les refus par objet).
- Expéditeur `« {Établissement} via DirectLoc » <reservations@send.directloc.app>`, version texte via `htmlToText`.
- Aucune police web, aucune ressource externe, aucun SVG, aucun texte caché hors préheader, HTML < 100 Ko, au plus 1 image.
- Aucun bloc sans donnée.
- Démo : aucun email ne part (`sendEmail`).

## Découpage
1. `issues/01-socle-confirmation-plaque.md`
2. `issues/02-tous-les-emails.md`
3. `issues/03-sept-mondes.md`
4. `issues/04-anti-derive-couleurs.md`
5. `issues/05-delivrabilite-docs.md`
