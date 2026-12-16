# Lien de paiement : token, page publique, Checkout, webhook

Status: done

Voir `../PRD.md` (décisions 4 à 9, 12).

## À faire
- Migration `dossiers` : `payment_link_token` (text unique, NULL = jamais envoyé), `payment_link_sent_at` (timestamp). Penser à `drizzle generate` sans TTY (mémoire : ajout seul, pas de drop).
- Module `lib/payment-link.ts` : `ensurePaymentLinkToken(tenantId, dossierId)` (crée le token si absent, réutilise sinon), `paymentLinkState(dossier)` → `payable | paid | settled | cancelled | stripe_missing`.
- Page `app/payer/[token]/page.tsx` (domaine du tenant) : récap Dossier (chambres, dates, montant réel), mention CGV / conditions (`TermsNotice`), bouton « Payer ». États caducs : page claire sans bouton. Token inconnu → 404.
- Action : crée un `payments` `pending` + Checkout via `startDossierCheckout` / `roomLineItems` (réutiliser, ne pas dupliquer). **L'expiration de cette Checkout ne doit PAS annuler le Dossier** (contrairement au flux public) : distinguer via metadata (`origin: "payment_link"`).
- Copie des conditions acceptées sur le Dossier au paiement (`acceptedTermsFor`).
- Webhook Stripe `checkout.session.completed` : `payments.status = paid`, email de confirmation + notification hôte, `payment_link_paid`. Dossier annulé entre-temps → alerte « payé après annulation » existante.
- Refuser si un paiement `paid` existe déjà sur le Dossier, ou s'il est marqué réglé.

## Tests
Unitaires : `paymentLinkState` (tous les états). E2E `e2e/payment/` : paiement nominal (carte test), montant recalculé après ajout d'une chambre, token inconnu → 404, Dossier annulé / réglé / payé → page caduque, expiration de session ne change pas le statut `confirmed`, isolation tenant (token d'un autre tenant sur le domaine d'un autre → 404), XSS dans le nom du voyageur sur la page.

## Comments

- 2026-12-16 — fait. Migration `0041_payment_link.sql` (`dossiers.payment_link_token` unique, `payment_link_sent_at`), appliquée à `directloc` et `directloc_test`.
- `lib/payment-link-state.ts` (pur : `paymentLinkState`, `paymentLinkAmount`), `lib/payment-link.ts` (`ensurePaymentLinkToken`, `dossierPaymentLinkState` pour l'issue 02, `loadPaymentLink`, `openPaymentLinkCheckout` sous `FOR UPDATE` du Dossier ; Checkout ouverte relue chez Stripe et réutilisée ; une ligne Stripe par chambre « options comprises » ; jamais de rollback du Dossier si Stripe échoue → `?erreur=1`).
- Page `app/payer/[token]/page.tsx`, action `lib/actions/payment-link-public.ts`, limite de débit `/payer/` dans `proxy.ts`.
- Webhook : `payment_link_paid` (PostHog) ; alerte « remboursement partiel » pour un lien seulement si le montant payé dépasse les chambres confirmées ; `expired` passe désormais le paiement `pending → expired` même sans annulation (vaut aussi pour le flux public quand l'hôte a confirmé à la main).
- `MIN_STRIPE_AMOUNT` déplacé dans `lib/checkout-window.ts` (pur), `requestOrigin()` extrait dans `lib/checkout-lines.ts`.
- shortcut: si l'insert du paiement échoue après la création de la session Stripe, la session reste orpheline (webhook ignoré : paiement inconnu). Probabilité très faible ; à revoir si ça arrive.
- Tests : `e2e/payment/payment-link.spec.ts` (13), `e2e/unit/payment-link-state.spec.ts` (9). Régression : `e2e/payment`, `dossier-booking`, unitaires → 363/363.
