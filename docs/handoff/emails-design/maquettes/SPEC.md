# Emails voyageur DirectLoc — maquettes par monde

Livrable du brief `docs/handoff/emails-design/BRIEF.md`. Canvas de revue : https://claude.ai/artifact/KZT22wnwZU66GnrtBCieki

## Contenu du zip

- `emails/*.html` : les 14 maquettes telles qu'elles partiraient (aucune police web, aucune ressource externe).
- `emails/*.txt` : leur version texte, produite par un port Python de `lib/email-text.ts#htmlToText`.
- `generateur/` : le script Python qui produit tout (structure commune `build.py`, mondes `worlds.py`, bornage OKLCH `colors.py`). Référence pour le portage TS dans `lib/email.ts` : un layout = une classe de `worlds.py`.

## Structure commune (ordre fixe)

0 préheader · 1 header du monde · 2 titre (sur-titre, « À vendredi, Claire. », phrase) · 3 récap libellé/valeur · 4 « Un mot de la maison » · 5 bouton (paiement, avis) · 6 « Pour venir » · 7 « Une question ? » (Reply-To) · 8 pied.
Aucun bloc sans donnée. Un seul bouton principal, et seulement dans Lien de paiement et Remerciement.

## Couleur de l'hôte par monde (à pré-calculer côté serveur, injectée en hex)

| Monde (clé) | Rôle | Borne | Défaut → hex email |
|---|---|---|---|
| La Plaque émaillée (`classic`) | émail des plaques (header | primaire L ≤ 0,42 ; secondaire L ≥ 0,85, C ≤ 0,04 puis 45 % vers #D3CDBF | émail des plaques (header, en-têtes de section, ligne total), L ≤ 0,42 → #1F3B7A ; secondaire = mur, 45 % vers Limestone → #D5D0C2 |
| Le Linge de maison (`boutique`) | rayure tissée + accent | primaire L ≤ 0,50 (foncé −0,1 L) ; secondaire L ≥ 0,85, C ≤ 0,04 puis 50 % vers #D6D4CC | rayure tissée + accent, L ≤ 0,50 → #AA3234 (titres et prix : −0,1 L → #880818) ; secondaire = lin, 50 % vers Flax → #DCD9D0 |
| L'Affiche touristique (`affiche`) | bandeau bas + encre | primaire L ≤ 0,36 ; secondaire L ≥ 0,80 | bandeau bas + encre, L ≤ 0,36 → #1F3B57 ; secondaire = ciel, L ≥ 0,80 → #F2B33D |
| Classique (`standard`) | marque : pastille | L ≤ 0,42 | marque : pastille, bandeau, bouton, prix, L ≤ 0,42 → #27593D (CSS du site ; le DESIGN.md dit 0,45) ; secondaire non utilisée |
| Le Carnet (`carnet`) | l'unique accent : ligne italique du titre | L ≤ 0,48, C ≤ 0,16 | l'unique accent : ligne italique du titre, numéros, prix total, bouton pilule, L ≤ 0,48, C ≤ 0,16 → #2F6B47 |
| Le Guide du parc (`guide`) | bande sous la barre noire | L ≤ 0,48, C ≤ 0,16 | bande sous la barre noire, numéros, chiffres clés, bouton, L ≤ 0,48, C ≤ 0,16 → #2F6B47 |
| Le Défilant (`defilant`) | ignorée | — | aucun : le fond Forest #2F6B47 et le Néon #D9FF5C sont fixes (comme sur le site, la couleur de l'hôte est ignorée) |
| La Carte postale (`postale`) | lettres du lieu | L ≤ 0,47, C ≤ 0,16 | lettres du lieu, prix total, signature, L ≤ 0,47, C ≤ 0,16 → #2D6945 ; Rouge timbre #C23B26 fixe pour le bouton et le cachet |

## Mesures (fichiers HTML)

| Maquette | Poids | Images | Liens |
|---|---|---|---|
| La Plaque émaillée · confirmation | 13.8 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| Le Linge de maison · confirmation | 15.2 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| L'Affiche touristique · confirmation | 13.9 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| Classique · confirmation | 13.5 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| Le Carnet · confirmation | 12.8 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| Le Guide du parc · confirmation | 12.3 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| Le Défilant · confirmation | 13.6 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| La Carte postale · confirmation | 14.5 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| Le Carnet · rappel | 12.6 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| Le Défilant · rappel | 13.5 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| Le Carnet · merci | 8.3 Ko | 0 | 3 (directloc.app, g.page, maison-tilleuls.fr) |
| Le Défilant · merci | 8.5 Ko | 0 | 3 (directloc.app, g.page, maison-tilleuls.fr) |
| Le Carnet · annulation | 8.3 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |
| Le Défilant · annulation | 8.9 Ko | 0 | 2 (directloc.app, maison-tilleuls.fr) |

Ressources externes : 0. Texte décoratif : aucun. Objets d'email : inchangés (`lib/email-kinds.ts` intact).

## Choix techniques

- `color-scheme: light only` + chaque texte sur une cellule à `bgcolor` explicite (lisible si Gmail inverse).
- Seul élément caché : le préheader. Bandes et filets = cellules vides colorées, jamais de texte.
- Boutons : cellule `bgcolor` + lien à padding (Outlook desktop : coins carrés, lisible).
- Capitales des mondes affiche via `text-transform`. Ombre de texte de la Carte postale ignorée par Gmail : lettres pleines accent.
- Pas de lien Google Maps (hors domaines autorisés), téléphone et email en texte, `format-detection` coupé.
- Écart à corriger : borne de Classique = 0,42 dans `standard.css`, 0,45 dans `DESIGN.md`.
