# Les 7 autres mondes

Status: done

Dépend de 01 (02 souhaitable pour tester tous les types). Voir `../PRD.md` (décisions 3, 4, 12, 15, 17) et le tableau « Couleur de l'hôte par monde » de `maquettes/SPEC.md`.

## À faire
Un fichier `lib/email/worlds/<monde>.ts` par monde, en ne surchargeant que ce qui diffère du monde de base : Linge (`boutique`), Affiche, Classique (`standard`, borne 0,42), Carnet, Guide, Défilant (couleur de l'hôte ignorée), Carte postale (`postale`). Remplacer les renvois vers Plaque du registre.
- Logo à la place des initiales dans Linge et Classique.
- Carte postale : `greeting()` + ville, repli sur le nom de l'établissement ; cachet « Arrivée / date » sans « : » orphelin dans la version texte.
- Carnet : sur-titre d'annulation sans « : » orphelin.
- Affiche : la zone « bandeau » (titre et récap sur fond bandeau) se déclare dans le monde, pas dans `build.ts`.
- Si un monde a besoin d'un comportement que le socle ne permet pas, ajouter un slot au monde de base (jamais un `if monde === …` dans `build.ts`).

## Tests
Unitaires : boucle sur tous les mondes × tous les types (objet, ressources externes, poids, images, boutons, texte). Couleur de l'hôte : défaut de chaque monde → hex de la SPEC ; couleur très claire et très saturée → contraste ≥ 4,5:1 des textes posés dessus ; Défilant identique quelle que soit la couleur. Clé de template inconnue → Plaque. Ville avec article (« Le Mans », « Les Epesses », « Angers ») dans la Carte postale.

## Comments

- 2026-12-17 — fait.
  - Un fichier par monde dans `lib/email/worlds/` ; chacun ne surcharge que ce qui diffère du monde de base. `build.ts` n'a pas changé : aucun monde n'y est nommé.
  - Affiche : le bandeau qui porte le titre et le récap se déclare dans le monde (`heroBand` + `contentCell(zone)`).
  - Défilant : `hostColors: {}`, donc la couleur de l'hôte est ignorée.
- Pas de « : » orphelin : le lieu de la Carte postale (à côté du cachet) et le sur-titre du Carnet (à côté du filet) sont en `th`. `htmlToText` reste inchangé (décision 7).
- Logo (`logoImg` dans `html.ts`) : https seulement, sinon les initiales.
- Ville : sans ville, aucune ligne (Linge, Affiche, Classique, Guide, Défilant). La Carte postale prend le nom de l'établissement et ne le répète pas dessous.
- Tests :
  - unitaires : `email-worlds`, 7 nouveaux, 32 au total ;
  - E2E : les 151 tests des emails sont verts ;
  - captures des 7 confirmations conformes aux maquettes.
