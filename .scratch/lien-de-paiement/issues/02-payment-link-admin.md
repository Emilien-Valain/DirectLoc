# Lien de paiement : formulaire, fiche Dossier, email

Status: done

Dépend de 01. Voir `../PRD.md` (décisions 1 à 3, 10, 11, 13).

## À faire
- `ManualBookingForm` : choix « Paiement : Sur place (défaut) / En ligne ». « En ligne » grisé si Stripe non connecté (lien vers Paramètres). Une et plusieurs chambres (`createBookingManual` + `createDossierManual`).
- Fiche Dossier : bloc « Paiement en ligne » avec « Envoyer le lien » / « Renvoyer le lien » / « Copier le lien », masqué si un paiement en ligne existe ou si marqué réglé ; badge « Lien envoyé, non payé » (fiche + liste des réservations).
- Email `sendPaymentLink` (`lib/email.ts`) : récap réservation, montant à l'envoi, bouton « Payer en ligne ». Expéditeur `reservations@`. Rebonds : nouveau type dans `emailBounces` + renvoi depuis la fiche.
- PostHog `payment_link_sent` (surface `create` | `dossier`).
- Docs : CONTEXT.md (Lien de paiement, Balance due), Obsidian (`Tests de non-régression.md`, doc paiement concernée).

## Tests
E2E `e2e/admin/` : création « En ligne » une chambre et multi-chambres → email envoyé + badge ; création « Sur place » → aucun email (non-régression) ; renvoyer / copier depuis la fiche ; boutons absents après paiement ou « marquer réglé » ; Stripe non connecté → option grisée ; action d'envoi sur Dossier d'un autre tenant → 404 ; accès non authentifié → `/login`. `e2e/mobile/` : bouton « Copier le lien » utilisable.

## Comments

- 2026-12-16 — fait. `sharePaymentLink` / `paymentLinkPanel` / `dossiersAwaitingLinkPayment` / `stripeReady` dans `lib/payment-link.ts` ; action `lib/actions/payment-link.ts` ; carte `components/admin/PaymentLinkPanel.tsx` (fiche Dossier ; fiche réservation si une seule chambre) ; champ « Paiement » dans `ManualBookingForm` (`PaymentChoiceField`), envoi après enregistrement (`paymentLinkOnCreate`, `lib/actions/bookings.ts`) ; marque « Lien envoyé » dans la liste ; email `sendPaymentLinkEmail`, type `payment_link` (objet, rebonds, renvoi).
- Fiche réservation manuelle : un paiement de lien non abouti n'affiche plus « Paiement non abouti » à la place de « Marquer réglé ».
- « Copier » note aussi la date d'envoi (le lien est partagé par SMS). Démo : aucun email ne part (règle générale), le bandeau dit « envoyé ».
- Tests : admin 8, unitaire isolation 1, mobile 1, `email-kinds` mis à jour. Régression ciblée (dossier-admin, reservations, reservation-edit, dossier-emails, resend-webhook, network-manual-entry, intake-admission, demo-guards, a11y, dossier-mobile, tous les unitaires) : 421/421 après correction d'une course dans le test mobile.
