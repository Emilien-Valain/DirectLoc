# Les 9 autres emails voyageur sur le nouveau socle

Status: ready-for-agent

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
