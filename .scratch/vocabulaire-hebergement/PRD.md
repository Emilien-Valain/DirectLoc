# Vocabulaire par hébergement

Status: ready-for-agent

Décidé le 2026-12-17 (grilling). Problème : les templates publics parlent de « la maison » et de « chambres ». Pour Appart Alma (une résidence de studios et appartements), ces mots ne décrivent pas la réalité. Aujourd'hui, le vocabulaire d'Alma est codé en dur sur son domaine (`lib/stay-copy.ts`) ; « La maison » est codé en dur dans tous les templates et dans les emails.

## Décisions

1. **Réglage explicite** dans Paramètres, section du site public, à côté du template : deux listes déroulantes avec aperçu en direct.
   - **Lieu** : la maison (défaut), la résidence, le domaine, le gîte, l'hôtel.
   - **Unité** : chambres, logements, gîtes, studios et appartements (singulier « logement »), appartements. Si rien n'est choisi, la devinette actuelle (noms des unités) décide.
   - Liste fermée : les accords (genre, nombre, article) sont écrits une fois par préréglage.
2. **Stockage** : clés dans le JSON `config` du tenant, sans migration. La partie vocabulaire du cas particulier sur le domaine Alma disparaît de `stay-copy.ts`. Alma est réglée à la main en production : la résidence + studios et appartements.
3. **Périmètre** : le site public (menu, titres, « La maison en bref », « en images »…) et les textes fixes des emails voyageur. Les URLs `/chambres` et `#la-maison` ne changent pas.
4. **Emails** :
   - `{chambre}` est conservé et l'alias `{logement}` est ajouté (les deux donnent le nom de l'unité).
   - L'aide des variables montre des exemples tirés des vraies données de l'hôte.
   - Un bouton **Aperçu** affiche l'email fini.
   - Dans la section emails de l'admin, « chambre » devient « logement ».

## Hors périmètre (tâches séparées)

- Le reste du cas particulier Alma (Puy du Fou, ville, titre SEO) : à déplacer dans la config.
- Le mot « chambre » dans le reste de l'admin.

## Comments
