# Les 9 autres emails voyageur sur le nouveau socle

Status: done

Dépend de 01. Voir `../PRD.md` (décisions 1, 6, 7, 8, 16, 23). Références : `maquettes/emails/{rappel,merci,annulation}-carnet.html` ; les autres types sont dérivés de la structure commune.

## À faire
Décrire dans `lib/email/content.ts`, puis brancher le `sendXxx` correspondant sur `renderGuestEmail` :
- `modification` (`sendDossierModification`, et `sendBookingModification` s'il est encore appelé ; sinon le supprimer) : récap, « Total du séjour ».
- `payment_link` : récap « Montant à régler », bouton principal « Payer ma réservation », lien de secours en texte = l'URL, phrase « montant à jour ».
- `cancellation` : variantes `admin` et `payment_expired` (décision 8).
- `partial_cancellation` : chambres annulées / maintenues, nouveau total ; couleur « négative » = `bad` du monde.
- `refund` : montant, délai bancaire.
- `reminder` : récap sans prix, message de rappel + messages de chambre, « Pour venir » (adresse, accès, téléphone).
- `thank_you` : facture en PJ si présente, message après séjour, bouton « Laisser un avis » si `reviewUrl`.
- `invoice`, `credit_note` : courts, PJ.
- Décision 6 : « Total payé » seulement si le Dossier a été payé en ligne, sinon « Total du séjour » (trouver le signal existant : paiement Stripe du Dossier).
- Supprimer `renderEmailLayout` des chemins voyageur ; il reste pour les emails hôte (décision 9).

## Tests
Unitaires : pour chaque type (× Plaque) les mêmes contrôles que l'issue 01 (objet = `guestSubject`, aucune ressource externe, < 100 Ko, ≤ 1 image, ≤ 1 bouton principal, texte sans « : » orphelin). Annulation : `admin` vs `payment_expired` (texte et motif). Total : payé en ligne vs saisie admin « Sur place ». Rappel et remerciement : messages de l'hôte avec variables. Remerciement sans `reviewUrl` → pas de bouton ; sans facture → pas de mention.
E2E : `e2e/admin/dossier-emails.spec.ts`, `invoice-emission.spec.ts`, `resend-webhook.spec.ts` et tous ceux qui lisent un email voyageur, mis à jour et verts. Renvoi depuis l'admin (`lib/actions/dossier-emails.ts`, `lib/email-bounces.ts`) : même rendu.

## Comments

- 2026-12-17 — fait.
  - `content.ts` décrit les 10 types d'email ; `build.ts` les associe à leur objet (`guestSubject`, toujours la seule source).
  - Les `sendXxx` de `lib/email.ts` deviennent de simples fonctions d'envoi (`sendGuestEmail`). `sendBookingModification` passe par `asDossier` (Dossier d'une chambre).
  - Supprimés : `renderQuestionLine`, `renderCustomMessage`, `renderDossierSummary`, `renderStayTable` et leur test.
  - `lib/email.ts` passe de 1 208 à environ 740 lignes. `renderEmailLayout` reste pour les emails envoyés à l'hôte.
- « Total payé » : `loadDossierEmailContext` renseigne `paidOnline` (paiement `paid` ou `refunded`). Le webhook enregistre le paiement avant d'envoyer la confirmation.
- Le remboursement, la facture et l'avoir reçoivent maintenant toutes les données du Dossier (domaine du site, compte de l'hôte).
- `guestReplyTo` est dans `build.ts`, pur et testé.
- Une chambre sans prix ni nombre de personnes s'affiche sur une seule cellule (sinon « : » orphelin dans la version texte).
- Tests :
  - unitaires : `email-worlds` (10 nouveaux), `email-bounces` et `refund-isolation` verts ;
  - E2E : 151 tests liés aux emails verts (dossier-emails, email-reminder, room-info, extras, payment-link, invoice-emission, resend-webhook, disputes, stripe-webhook, cron-booking-emails, dossier-admin, reservation-edit) ;
  - Obsidian mis à jour.
