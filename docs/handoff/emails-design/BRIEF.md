# Brief design — emails voyageur de DirectLoc

## Contexte en 3 lignes

DirectLoc est une plateforme de réservation directe en marque blanche pour de petits hébergeurs indépendants (chambres d'hôtes, petits hôtels). Chaque hôte a son propre site public, qui suit l'un des **8 templates** (« mondes ») décrits dans `DESIGN-site.md`. Les emails envoyés au voyageur partent au nom de l'hôte. Aujourd'hui, ils ne ressemblent pas du tout à son site.

**Objectif :** quand un voyageur reçoit un email, il doit reconnaître le site sur lequel il vient de réserver. Même typo (ou un équivalent sûr), mêmes couleurs, même ton visuel, même « objet » signature (la plaque émaillée, la carte postale, le carnet…).

## Fichiers joints

| Fichier | Contenu |
|---|---|
| `BRIEF.md` | ce document |
| `DESIGN-site.md` | le design system complet : admin + les 8 mondes du site public (couleurs, typo, ombres, composants). **Section « Public guest-site worlds » et « Public templates » = la référence.** |
| `actuels/*.html` | les 11 emails voyageur **tels qu'ils partent aujourd'hui**, rendus avec des données réalistes (2 chambres, options, messages de l'hôte). Ouvrir dans un navigateur. |

## Ce qui ne va pas aujourd'hui

1. **Un seul layout pour les 8 templates.** Le champ `template` de l'hôte est ignoré. Un hôte en « Défilant » (vert forêt + néon, Anton géant) reçoit le même email qu'un hôte en « Carnet » (magazine serif).
2. **Typo fantôme.** Le layout demande `Cormorant Garamond`, qui n'est jamais chargée : tout tombe en Georgia.
3. **Couleurs de l'hôte appliquées brutes.** Sur le site, elles sont bornées en luminosité (OKLCH) avant de porter du texte. Dans l'email, non : une couleur claire donne un titre illisible et un bouton « Laisser un avis » blanc sur jaune pâle.
4. **Boutons incohérents.** « Payer ma réservation » est noir `#1a1a1a` arrondi 8 px ; « Laisser un avis » prend la couleur de l'hôte, angles droits.
5. **Pauvre en contenu utile.** Pas de lien vers le site, pas d'heure d'arrivée, pas de photo, pas d'accès, alors que l'hôte les a déjà saisis.
6. **Rouge « danger » codé en dur** (`#b42318`) dans les annulations, sans rapport avec le monde.

## Les emails à designer

Tous partent depuis `reservations@send.directloc.app`, avec le nom de l'hôte comme expéditeur et son email en Reply-To. Une version texte brut est générée automatiquement depuis le HTML.

| # | Email | Objet | Contenu spécifique |
|---|---|---|---|
| 1 | Confirmation | `Confirmation de réservation — {hôtel}` | récap avec prix (1 ou N chambres, options), message de l'hôte, message par chambre |
| 2 | Modification | `Votre réservation a été modifiée — {hôtel}` | nouveau récap, « Total du séjour », ligne « Une question ? » |
| 3 | Lien de paiement | `Votre réservation à régler en ligne — {hôtel}` | récap, **bouton principal « Payer ma réservation »**, lien de secours |
| 4 | Annulation | `Réservation annulée — {hôtel}` | chambres + dates, motif (par l'hôte / paiement non finalisé) |
| 5 | Annulation partielle | `Annulation partielle de votre réservation — {hôtel}` | chambres annulées / maintenues, nouveau total |
| 6 | Remboursement | `Remboursement de {montant} € …` | montant, délai bancaire |
| 7 | Rappel avant arrivée | `Rappel : votre séjour dans 2 jours — {hôtel}` | séjour sans prix, message de rappel de l'hôte (codes, parking), adresse |
| 8 | Remerciement | `Merci pour votre séjour — {hôtel}` | facture en PJ (mention), message de l'hôte, **bouton « Laisser un avis »** |
| 9 | Facture | `Votre facture {n°} — {hôtel}` | court, PDF en PJ |
| 10 | Avoir | `Votre avoir {n°} — {hôtel}` | court, PDF en PJ |

Les emails 1, 7 et 8 sont les plus vus : ce sont eux qui doivent porter le plus le monde. 9 et 10 peuvent rester sobres.

**Hors périmètre (pour l'instant) :** les emails envoyés **à l'hôte** (nouvelle réservation, alertes litige / iCal / email refusé, bilan réseau) et à l'équipe DirectLoc. Ils devraient plutôt suivre le design de l'admin (forest + terracotta, Plus Jakarta Sans). À confirmer — voir « Questions ouvertes ».

## Données disponibles pour chaque email

Tout est optionnel sauf le nom de l'établissement. **Règle du site à garder : aucun bloc sans donnée.** Pas de texte d'exemple, pas de bloc vide.

**De l'hôte (config du tenant) :**
- `hotelName`, `template` (l'un des 8), `primaryColor`, `secondaryColor`
- `logoUrl` (sinon : initiales, comme sur le site), `heroPhoto.url`, `galleryPhotos[]`
- `address`, `city`, `phone`, `email`, `googleMapsUrl`
- `checkInTime`, `checkOutTime`, `accessLines[]` (« Gare de Dinan : 10 min »)
- `footerTagline`, `reviewUrl`
- domaine du site (`maison-tilleuls.fr` ou `slug.directloc.app`)
- messages libres de l'hôte : confirmation, rappel, après séjour, et un par chambre (texte multi-lignes, avec variables `{prenom}`, `{chambre}`…)

**Du séjour :** nom + prénom du voyageur, dates, nuits, et par chambre : nom, nombre de personnes, prix, options (libellé, quantité, prix unitaire, total ; total 0 = « Offert »), total. Pour le paiement : l'URL. Pour la facture : le numéro.

## Contraintes email (non négociables)

- **Tables + styles inline.** Pas de CSS variables, pas d'`oklch()`, pas de `:has`, pas de `clip-path`, pas de grid / flex fiables. Un `<style>` dans le `<head>` est accepté pour le responsive et le dark mode, mais le rendu doit tenir sans lui (Gmail le supprime parfois).
- **Largeur 600 px**, une colonne sur mobile.
- **Aucune police web** (voir « Délivrabilité »). Pour chaque monde, donner **une pile de polices système qui garde le caractère** (ex. Anton / League Gothic → `Impact, 'Arial Narrow', 'Helvetica Neue Condensed', sans-serif` ; Instrument Serif → `Georgia, 'Times New Roman', serif`).
- **Texte en image interdit** pour le contenu (titres compris), sauf le logo de l'hôte avec `alt`. Les gros titres affiches doivent donc tenir en texte vivant, en police système.
- **Couleurs de l'hôte :** le serveur peut pré-calculer la version bornée (même règle OKLCH que le site) et l'injecter en hex. Indiquer pour chaque monde quel rôle prend la couleur et sa borne (reprendre le tableau de `DESIGN-site.md`).
- **Boutons « bulletproof »** (lien avec padding, ou VML pour Outlook), contraste ≥ 4,5:1.
- **Dark mode :** Apple Mail et Gmail inversent les couleurs. Le design doit rester lisible inversé, ou fournir des styles `prefers-color-scheme: dark`.
- **Images :** URL absolues, hébergées par nous. Souvent bloquées par défaut : l'email doit rester compréhensible sans elles.
- **Montants** en chiffres tabulaires, format `345,00 €`. Langue : français uniquement.
- **Pied de page :** coordonnées de l'hôte, puis « Propulsé par DirectLoc » en petit (on le garde, discret).

## Délivrabilité — prioritaire sur l'esthétique

Le 13/12/2026, La Poste (`@laposte.net`) a refusé une confirmation de réservation comme spam (`550 5.7.1 LPN007_510`, « Likely unsolicited email »), alors que le DNS (DKIM, SPF, DMARC) était correct. La cause était donc **le contenu** (ou la réputation de l'IP). Depuis :
- l'import Google Fonts a été retiré ;
- l'expéditeur est passé de `noreply@` à `reservations@` ;
- chaque email part avec une version texte ;
- chaque refus est remonté à l'hôte, qui peut renvoyer l'email depuis l'admin.

**Le nouveau design ne doit pas revenir en arrière.** Un email beau mais refusé, c'est un voyageur sans confirmation.

**Règles fermes :**
1. **Zéro ressource externe hors images** : pas de `<link>`, pas d'`@import`, pas d'`@font-face` (Google Fonts compris), pas de CSS distant. Le caractère d'un monde passe par **la couleur, la casse, la graisse, l'interlettrage, les filets, la structure**, pas par la police.
2. **Objets d'email inchangés.** Le webhook de refus reconnaît le type d'email par son objet (`lib/email-kinds.ts`). Si vous proposez un autre objet, signalez-le explicitement : il faudra changer le code avec.
3. **Expéditeur fixe** : `« {Établissement} via DirectLoc » <reservations@send.directloc.app>`, avec l'email de l'hôte en Reply-To. Pas modifiable par le design.
4. **La version texte est générée depuis le HTML.** Elle convertit une ligne de tableau en `Libellé : valeur`, un lien en `texte (url)` et un `<li>` en `- `. Conséquences :
   - le récap doit rester un tableau libellé / valeur ;
   - aucune info ne doit exister seulement en image, en CSS (`::before`, fond) ou en couleur ;
   - **pas de texte décoratif dans le HTML** (bandeau défilant répété, « DIRECT DIRECT DIRECT », numéros géants purement graphiques) : il pollue la version texte et ressemble à du spam ;
   - les **capitales des mondes affiche** (Plaque, Affiche, Défilant, Postale) se font en `text-transform: uppercase`, jamais en capitales dans le texte source.
5. **Surtout du texte, peu d'images** : au plus le logo + une photo, avec dimensions et `alt`, servies par nous (URL absolue). Pas d'email fait d'une grande image. L'email doit rester complet images bloquées.
6. **Pas de texte caché ou invisible** : même couleur que le fond, police ≤ 2 px, `display:none` (sauf un préheader court et honnête). C'est un signal de spam classique. Attention aux effets « tampon » ou « filigrane ».
7. **Peu de liens, des liens honnêtes** :
   - pas de raccourcisseur ni de tracking ;
   - le texte visible d'un lien qui ressemble à une URL doit être cette URL ;
   - les liens vont vers le site de l'hôte, `directloc.app` ou le lien d'avis de l'hôte ;
   - un seul bouton principal par email.
8. **Ton transactionnel, pas promotionnel** :
   - pas de « !!! » ni de titres entièrement en capitales dans le texte ;
   - pas de gros « OFFERT » ou « GRATUIT », pas de rouge promo clignotant ;
   - pas de bannière marketing (« Réservez à nouveau -10 % ») ;
   - les emails d'annulation ou de remboursement restent sobres.
9. **HTML simple et léger** :
   - pas de JS, pas de formulaire, pas d'iframe, vidéo ni SVG inline (Gmail le retire) ;
   - HTML final **< 100 Ko** (au-delà, Gmail coupe l'email) ;
   - `lang="fr"`, `charset utf-8`, structure valide.

**Validation prévue côté code :** chaque maquette retenue passera par mail-tester (score visé ≥ 9/10) et par un envoi réel vers une boîte `@laposte.net`, Gmail et Outlook. Elle sera aussi relue en version texte.

## Ce qu'on attend en retour

1. **Une structure commune** des emails (header, bloc titre, récap de séjour, encadré message de l'hôte, bouton, bloc pratique, footer), avec les variantes 1 chambre / N chambres.
2. **Pour chacun des 8 mondes**, la déclinaison de cette structure : palette email (hex fixes + rôle de la couleur de l'hôte et sa borne), typo + pile de secours, traitement du header (comment évoquer la plaque, la carte postale, le bandeau du Guide…), style du récap, du bouton, de l'encadré message.
3. **Maquettes HTML** de l'email **Confirmation (2 chambres)** dans les 8 mondes, puis **Rappel** et **Remerciement** dans au moins 2 mondes contrastés (ex. Carnet et Défilant). Mêmes données que `actuels/02-confirmation-2-chambres.html`.
4. **Le traitement des emails « négatifs »** (annulation, remboursement) : quelle couleur à la place du rouge codé en dur, par monde.
5. Pour chaque maquette, une **note de délivrabilité** : nombre d'images, de liens et poids du HTML, et confirmation qu'elle n'utilise aucune ressource externe ni texte décoratif.
6. Les propositions de **contenu ajouté** (lien vers le site, heure d'arrivée, photo, accès…) avec le comportement quand la donnée manque.

L'intégration sera faite ensuite côté code (`lib/email.ts`, un layout par monde).

## Questions ouvertes

- Emails envoyés à l'hôte : style admin DirectLoc, ou style de son monde ?
- Photo de l'hôte en en-tête de la confirmation : oui (plus chaleureux) ou non (images bloquées, poids) ?
- Faut-il un seul bouton « Voir ma réservation » sur le site ? (Aujourd'hui aucune page de suivi n'existe : à ne proposer que comme idée.)
