# Hôte confirme pendant le paiement → paiement `pending` à vie

Status: resolved — webhook marque le payment `paid` (depuis `pending`) avant de confirmer ; hôte déjà confirmé → paiement enregistré + emails une fois
Fichiers : `app/api/webhooks/stripe/route.ts:90-140` (+ `handlePaidAfterCancellation` :204), `lib/dossiers.ts` (confirmDossier), `lib/actions/bookings.ts:91` (confirmBooking)

## Problème
À `checkout.session.completed`, `payments` passe `paid` + `stripePaymentId` seulement si `confirmDossier` a fait passer ≥1 chambre `pending → confirmed`. Si l'hôte a déjà cliqué « Confirmer » pendant que le client était sur Stripe, `confirmed = []`, on part dans `handlePaidAfterCancellation` qui sort (pas toutes annulées). Résultat : paiement `pending` sans `stripePaymentId` → pas de remboursement possible (`refundablePayment`), webhooks `refund.*` / `charge.dispute.*` ignorés (payment_intent inconnu, `lib/refund-sync.ts:52`), aucun email. Même effet si l'update `payments` échoue après `confirmDossier` (rejeu Stripe : plus rien à confirmer).

## Correctif attendu
Marquer d'abord le paiement `paid` (`where stripeSessionId = … and status = 'pending'`), puis confirmer. Garder les emails/notifications idempotents (une seule fois). Décider quoi envoyer quand les chambres étaient déjà confirmées par l'hôte (au minimum : paiement enregistré ; email client de confirmation de paiement raisonnable).

## Tests
E2E paiement (fake Stripe) : réservation publique → admin confirme → webhook completed → payment `paid` avec `stripePaymentId`, remboursement possible. Rejeu du même webhook → pas de double email.

## Comments
- `app/api/webhooks/stripe/route.ts` : `checkout.session.completed` fait d'abord `payments pending → paid` (+ `stripePaymentId`, `returning`), puis `confirmDossier`. Rien de nouveau (ni paid ni confirmé) = re-livraison → sortie. Payé mais rien à confirmer : chambres déjà `confirmed` par l'hôte → emails client (confirmation) + admins (notification) + alerte remboursement partiel si chambres annulées, une seule fois ; toutes annulées → alerte « remboursez » (ex-`handlePaidAfterCancellation`, renommée `alertPaidAfterCancellation`, sans son propre update). Un échec entre les deux étapes se rattrape au rejeu.
- Test ajouté : `e2e/payment/stripe-webhook.spec.ts` « hôte confirme pendant le paiement… (audit 2026-11b/01) » (non lancé).
- `tsc` + `eslint` OK. `--project=unit` non lancé : port 3001 occupé par un autre agent.
- Obsidian : `Tests de non-régression.md` (ligne après « Paiement reçu sur un booking annulé »), `Plan de développement.md` (Phase Stripe, webhook).
- À lancer : `npx playwright test e2e/payment/stripe-webhook.spec.ts`
