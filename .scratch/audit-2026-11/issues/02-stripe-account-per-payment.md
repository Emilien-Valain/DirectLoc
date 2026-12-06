# Litiges et remboursements perdus après une déconnexion/reconnexion Stripe

Status: resolved — payments.stripe_account_id (migration 0033) ; webhooks, remboursements et litiges utilisent le compte du paiement, repli compte du tenant
Group: Must fix
Effort: ~1 h 30 (migration + 4 endroits + tests)
Fichiers : `db/schema.ts`, nouvelle migration `db/migrations/0033_*.sql`, `lib/checkout-lines.ts`, `lib/actions/bookings-public.ts`, `lib/actions/dossier-public.ts`, `lib/refund-sync.ts`, `lib/dossier-admin.ts`, `lib/disputes.ts`, tests dans `e2e/admin/`.
À faire AVANT l'issue 03 (mêmes fichiers).

## Problème

Paiements en direct charge : chaque paiement vit sur **le compte Stripe connecté de l'hôtel au moment du paiement**. Mais le code ne garde pas ce compte. Partout, il relit le compte **actuel** du tenant (`tenants.stripe_account_id`). Or ce compte change :
- « Déconnecter » (`DELETE /api/admin/stripe/connect`, `app/api/admin/stripe/connect/route.ts:L75-78`) met `stripe_account_id = NULL` ;
- se reconnecter ensuite crée un **nouveau** compte v2 (`POST /api/admin/stripe/connect`), donc un autre `acct_…`.

Conséquences concrètes :
1. **Litige ignoré** : `resolveEventPayment` (`lib/refund-sync.ts:L48-52`) exige `event.account === tenants.stripeAccountId`. Un `charge.dispute.created` sur un paiement de l'ancien compte est journalisé puis **ignoré** : pas de ligne `disputes`, pas d'email d'alerte, rien dans l'admin. Le délai de réponse à la banque passe et l'hôtel perd le litige sans le savoir.
2. **Remboursement fait dans Stripe ignoré** : même fonction, donc `charge.refunded` / `refund.*` de l'ancien compte sont perdus. L'admin affiche un montant remboursable faux, et le voyageur ne reçoit pas d'email.
3. **Rembourser depuis l'admin échoue** : `refundDossierPayment` (`lib/dossier-admin.ts:L416-430`) envoie le Refund au compte actuel. Stripe répond « No such payment_intent » (ou l'action est refusée si le tenant est déconnecté).
4. **Répondre ou accepter un litige échoue** : `stripeFor` (`lib/disputes.ts:L120-130`), même erreur.

L'audit 2026-10c#2 a déjà corrigé ce même défaut pour `checkout.session.completed` : le webhook ne regarde plus le compte actuel mais la ligne `payments`. Les chemins remboursement et litige n'ont pas suivi.

## Correctif attendu

### 1. Colonne `payments.stripe_account_id`
- `db/schema.ts`, table `payments` (`L424`) : `stripeAccountId: text("stripe_account_id"),` (nullable), avec un commentaire d'une ligne : « Compte connecté qui a encaissé (direct charge) ; null = démo (plateforme) ou paiement antérieur à la colonne. »
- `npm run db:generate`. Ajout de colonne seul, donc pas de prompt interactif. Si drizzle-kit pose une question sans TTY, voir la mémoire « drizzle generate without TTY ». Renommer le fichier généré en `0033_payments_stripe_account.sql` **et** mettre à jour le `tag` correspondant dans `db/migrations/meta/_journal.json` (les migrations récentes sont nommées à la main, par exemple `0032_network_reports`).
- Ajouter à la fin du SQL généré un backfill, séparé par `--> statement-breakpoint` :
  ```sql
  UPDATE "payments" p SET "stripe_account_id" = t."stripe_account_id"
  FROM "tenants" t
  WHERE p."tenant_id" = t."id" AND t."stripe_account_id" IS NOT NULL AND p."stripe_account_id" IS NULL;
  ```
  C'est la meilleure supposition pour les paiements existants : le compte actuel était celui du paiement si l'hôte ne s'est jamais reconnecté. Le noter en commentaire SQL.
- Appliquer sur la base de dev et la base de test : `npm run db:migrate`. Pour la base de test, vérifier comment `e2e/global-setup.ts` migre (sinon `DATABASE_URL=$TEST_DATABASE_URL npm run db:migrate`).

### 2. Écrire le compte à la création du paiement
`openCheckoutOrRollback` (`lib/checkout-lines.ts:L69`) sait déjà s'il s'agit de la démo et sur quel compte la session est créée. Lui faire renvoyer ce compte :
```ts
{ session, account: demo ? null : stripeAccountId! }
```
(mettre à jour le type de retour). Dans `lib/actions/bookings-public.ts` (~L208) et `lib/actions/dossier-public.ts` (~L246), ajouter `stripeAccountId: checkout.account` à l'insert `payments`.

### 3. Compte attendu = celui du paiement (repli : le compte actuel)
Une seule règle, appliquée partout : `compte du paiement = payments.stripeAccountId ?? tenants.stripeAccountId`. Le repli couvre les lignes anciennes non backfillées.

- `resolveEventPayment` (`lib/refund-sync.ts:L32-57`) : sélectionner aussi `paymentAccountId: payments.stripeAccountId`. Puis :
  ```ts
  const account = row.paymentAccountId ?? row.stripeAccountId;
  const sameAccount = demo ? !event.account : !!event.account && event.account === account;
  ```
  Mettre à jour le commentaire au-dessus : le compte de l'événement doit être celui **du paiement**, pas le compte actuel du tenant.
- `refundDossierPayment` / `refundablePayment` (`lib/dossier-admin.ts`) : `refundablePayment` sélectionne aussi `stripeAccountId: payments.stripeAccountId`. Dans `refundDossierPayment`, `const account = payment.stripeAccountId ?? tenant?.stripeAccountId`. Refuser (`DossierActionError`, message actuel) seulement si `!demo && !account`. Passer `stripeAccount: account` à `refunds.create`.
- `lib/disputes.ts` `stripeFor(tenantId)` → `stripeFor(tenantId, paymentId)` : lire `payments.stripeAccountId` (filtré par `paymentId` **et** `tenantId`), même repli, même refus. Mettre à jour ses appelants (`saveDisputeEvidence`, `acceptDispute`) avec `dispute.paymentId` (la ligne `disputes` a `paymentId`).
- Ne PAS toucher `sessionDossier` du webhook checkout : il ne regarde déjà plus le compte.

### Sécurité (ne pas régresser)
L'isolation entre hôtels repose sur `event.account` égal au compte rattaché au paiement. Elle reste vraie : le compte vient de notre propre ligne `payments`, écrite par ce serveur. Un autre hôtel (autre `acct_`) ne peut toujours pas agir sur ce paiement. Les tests d'isolation existants (`refund-webhook.spec.ts` « isolation entre comptes connectés », `e2e/unit/dispute-isolation.spec.ts`) doivent rester verts.

## Tests

Les specs insèrent leurs `payments` en SQL brut (par exemple `e2e/admin/refund-webhook.spec.ts:L85`, `e2e/admin/disputes.spec.ts:L112`, `e2e/admin/refunds.spec.ts:L78`) et utilisent le faux Stripe (`e2e/helpers/fake-stripe.ts`, qui note `stripeAccount` sur chaque appel).

1. `refund-webhook.spec.ts` : paiement inséré avec `stripe_account_id = 'acct_old_<stamp>'` pendant que le tenant a `MAIN_ACCOUNT`. Un `refund.created` envoyé avec `account: 'acct_old_<stamp>'` est **synchronisé** (ligne `refunds` créée, email voyageur capté). Le même événement avec `account: RIVAL_ACCOUNT` est **ignoré**.
2. `disputes.spec.ts` (ou `refund-webhook.spec.ts`) : même montage, `charge.dispute.created` de l'ancien compte → ligne `disputes` + email d'alerte admin.
3. `refunds.spec.ts` : paiement avec `stripe_account_id = 'acct_old_…'`, tenant reconnecté sur un autre compte. « Rembourser » depuis la fiche → `fake.refunds.at(-1).stripeAccount === 'acct_old_…'`.
4. Même chose, mais avec le tenant **déconnecté** (`stripe_account_id` du tenant à NULL) → le remboursement part quand même sur l'ancien compte. Restaurer le compte du tenant en `afterEach`, sinon les autres tests cassent : les specs sauvegardent déjà `mainAccountBefore`, réutiliser ce modèle.
5. Repli : paiement **sans** `stripe_account_id` (NULL) → comportement actuel inchangé (compte du tenant). Les tests existants le couvrent déjà puisqu'ils n'insèrent pas la colonne : vérifier qu'ils passent.
6. Flux public (`e2e/payment/direct-charge.spec.ts` ou `e2e/public/dossier-booking.spec.ts`) : après une réservation, `SELECT stripe_account_id FROM payments WHERE stripe_session_id = …` vaut le compte du tenant, et vaut NULL pour la démo.

Nettoyage : supprimer les lignes insérées, et remettre le compte Stripe des tenants comme avant.

## Docs
- Obsidian `Schema DB.md` : nouvelle colonne.
- Obsidian `Tests de non-régression.md` : les nouveaux cas.
- Si une page Obsidian décrit remboursements et litiges (PRD « Remboursements et litiges »), une phrase : le compte utilisé est celui du paiement.

## Acceptance
- Après une déconnexion ou reconnexion Stripe, un litige ou un remboursement sur un ancien paiement est synchronisé et alerté, et l'hôte peut rembourser ou répondre depuis l'admin.
- Un autre compte connecté ne peut toujours rien faire sur ces paiements.
- Migration appliquée, `tsc` vert, specs `refund-webhook`, `refunds`, `disputes`, `dispute-isolation`, `stripe-webhook`, `direct-charge` verts.

## Comments

Fichiers : `db/schema.ts`, `db/migrations/0033_payments_stripe_account.sql` (+ journal, snapshot 0033), `lib/checkout-lines.ts` (renvoie `account`), `lib/actions/bookings-public.ts`, `lib/actions/dossier-public.ts`, `lib/refund-sync.ts`, `lib/dossier-admin.ts`, `lib/disputes.ts` (`stripeFor(tenantId, paymentId)`).
Migration appliquée sur `directloc` (dev, `npm run db:migrate`) et sur `directloc_test` via psql (base non suivie par drizzle, `global-setup` ne migre pas). Nouvelle base de test ou prod : appliquer 0033.
Tests ajoutés : `refund-webhook.spec.ts` (ancien compte : courant/rival ignorés, ancien synchronisé), `disputes.spec.ts` (création + accepter hôtel déconnecté), `refunds.spec.ts` (reconnecté et déconnecté), `direct-charge.spec.ts` (colonne = compte tenant / NULL démo). Les 7 specs listés : 75 passés. tsc et eslint verts.
Restant : le flux multi-chambres (`dossier-public.ts`) n'a pas d'assertion directe sur la colonne (même code, couvert par tsc et le test une chambre). Obsidian : Schema DB, Tests de non-régression.
