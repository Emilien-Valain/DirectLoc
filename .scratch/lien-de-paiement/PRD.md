# Lien de paiement envoyé depuis l'admin

Status: done

## Problème
Une réservation saisie par l'hôte (téléphone, fidèle) est créée `confirmed` et ne peut être réglée que sur place (« marquer réglé »). L'hôte n'a aucun moyen d'encaisser en ligne à l'avance : le paiement Stripe n'existe que depuis le site public (Checkout de 30 min, expiration = annulation).

La création d'un Dossier multi-chambres depuis l'admin existe déjà (`createDossierManual`, ADR-0012) : hors périmètre.

## Décisions (grilling du 2026-12-14)
1. Le formulaire « Nouvelle réservation » propose **Paiement : Sur place** (défaut, comportement actuel) **ou En ligne**. « Autre » (virement, ANCV) reste le bouton « marquer réglé » existant ; le moyen de paiement n'est pas enregistré (hors périmètre).
2. La fiche Dossier a **« Envoyer un lien de paiement »**, **« Copier le lien »** (SMS, WhatsApp) et **« Renvoyer le lien »**. Le choix « En ligne » à la création déclenche la même action.
3. Le Dossier reste `confirmed` (ADR-0003) : jamais annulé automatiquement. Badge « Lien envoyé, non payé » sur la fiche et dans la liste.
4. Lien `/payer/<token>` sans expiration : chaque clic ouvre une **nouvelle** Checkout Stripe (30 min). Token aléatoire non devinable, aucune connexion requise.
5. Montant = **total du Dossier, calculé au clic** (chambres non annulées, lignes comprises). L'email affiche le montant à l'envoi ; la page de paiement affiche le montant réel.
6. Proposé **seulement si rien n'a été payé en ligne** sur le Dossier (un seul paiement en ligne par Dossier ; le reste à payer ultérieur reste réglé sur place). Pas d'acompte.
7. Conditions : même mécanisme que le site public (mention + liens CGV / conditions d'annulation sous le bouton ; copie du texte + date sur le Dossier au paiement).
8. Lien caduc (Dossier payé, marqué réglé, ou entièrement annulé) : page claire « déjà réglée / annulée, contactez l'établissement », aucun paiement possible. Paiement arrivé quand même (Checkout ouverte juste avant) : alerte existante « payé après annulation », remboursement à la main.
9. Après paiement : email de confirmation habituel au voyageur (`sendBookingConfirmation`) + notification habituelle à l'hôte (`sendAdminNotification`) ; la fiche affiche « Payé en ligne ».
10. Stripe non connecté : option « En ligne » et boutons grisés, « Connectez Stripe pour encaisser en ligne → Paramètres ».
11. Pas de relance automatique.
12. Démo : Stripe en mode test, mêmes règles d'emails que le reste de la démo.
13. PostHog : `payment_link_sent`, `payment_link_paid`.

## Vocabulaire (CONTEXT.md)
- Nouveau terme **Lien de paiement** (« Payment link »).
- Amender **Balance due** : un Dossier saisi par l'admin peut être payé en ligne via le Lien de paiement tant que rien n'a été payé en ligne ; un reste à payer *après* un paiement en ligne reste réglé sur place.

## Issues
- `issues/01-payment-link-core.md` — token, page `/payer/<token>`, Checkout, webhook.
- `issues/02-payment-link-admin.md` — formulaire, fiche Dossier, email, badge.
