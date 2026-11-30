# La fin des deux actions de réservation publique est copiée-collée

Status: resolved — `startDossierCheckout` (lib/checkout-lines.ts) porte la fin commune des deux réservations publiques ; plus aucun `insert(payments)` dans `lib/actions/`.
Group: Should fix (lean / merge)
Effort: ~1 h
Fichiers : `lib/checkout-lines.ts`, `lib/actions/bookings-public.ts`, `lib/actions/dossier-public.ts`
Dépend de : issue 02 (qui ajoute `stripeAccountId` à l'insert `payments` des deux fichiers). Partir du code **après** 02.

## Problème

Deux server actions publiques créent une réservation payée en ligne :
- `createBookingPublic` (`lib/actions/bookings-public.ts`, 223 lignes) : une chambre (`components/public/BookingForm.tsx`) ;
- `createDossierPublic` (`lib/actions/dossier-public.ts`, 292 lignes) : plusieurs chambres (`components/public/DossierForm.tsx`).

Après l'admission, leur fin est la même, recopiée à la main : `MIN_STRIPE_AMOUNT`, la lecture du tenant (nom + compte Stripe), le calcul de `origin`, `browserDistinctId()`, `formatDate`, les paramètres de session Stripe (`mode`, `payment_method_types`, `customer_email`, `metadata { dossierId, tenantId, posthogDistinctId }`, `success_url` avec `shareQuery`, `expires_at`), `openCheckoutOrRollback`, l'insert `payments`, `captureServer("booking_submitted")` et `redirect(session.url!)`.

Elles ont déjà divergé : `formatDate` passe `timeZone: "UTC"` dans le Dossier (`dossier-public.ts:L45`) mais pas dans la version une chambre (`bookings-public.ts:~L164`). Toute correction sur le paiement (comme l'issue 02) doit être faite deux fois, et la prochaine risque d'être oubliée dans l'une des deux.

## Approche retenue : extraire la fin commune, garder les deux admissions

Ne PAS fusionner les deux actions en une seule. Les formulaires, les schémas (`bookingPublicSchema` avec `guestCount/childCount` contre `dossierPublicSchema` avec `adults/minors/plan`), les messages d'erreur et le retour `fieldErrors` / `goneState` diffèrent, et ce serait un chantier UX. On extrait seulement ce qui suit l'admission.

Dans `lib/checkout-lines.ts` (PAS dans un fichier `"use server"`, qui ne peut exporter que des fonctions async appelables par le client, voir l'audit 2026-10 #11), ajouter :

```ts
/** Montant minimum d'un paiement Stripe en euros. */
export const MIN_STRIPE_AMOUNT = 0.5;

/**
 * Fin commune des réservations publiques, une fois le Dossier admis (pending) : session
 * Stripe Checkout sur le compte du tenant, payment pending, événement PostHog. Rend l'URL
 * Stripe où rediriger, ou `{ error }` (message voyageur ; le Dossier a été retiré).
 */
export async function startDossierCheckout(opts: {
  tenantId: string;
  dossierId: string;
  total: number;
  guestEmail: string;
  /** Line items, une fois le nom de l'établissement et les dates formatées connus. */
  lineItems: (ctx: { hotelName: string; dates: string }) => LineItem[];
  checkIn: Date;
  checkOut: Date;
  /** Paramètres ajoutés à success_url (`&share=…`), "" sinon. */
  successQuery: string;
  /** Chemin + query de retour si le voyageur annule sur Stripe (ex. `/reserver/<id>?cancelled=true`). */
  cancelPath: string;
  /** Propriétés PostHog propres au flux (nights, rooms…). */
  analytics: Record<string, unknown>;
}): Promise<{ url: string } | { error: string }>
```

Elle contient : lecture du tenant, `origin` (depuis `headers()`, même expression qu'aujourd'hui), `browserDistinctId()`, `formatDate` **avec `timeZone: "UTC"`** (les dates domaine sont en UTC minuit, ADR-0005), les paramètres de session, `openCheckoutOrRollback`, l'insert `payments` (avec `stripeAccountId` de l'issue 02), `captureServer("booking_submitted", { surface: "tenant_site", tenant_id, amount_bucket: amountBucket(total), ...analytics }, distinctId)`, puis `return { url: session.url! }`.

Les deux actions gardent leur partie propre (validation, rate limit, `resolveVia`, `parseShare`, admission, messages d'erreur, repli à `MAX_STRIPE_LINE_ITEMS` du Dossier dans son callback `lineItems`), puis :
```ts
const res = await startDossierCheckout({ ... });
if ("error" in res) return { error: res.error, values };
redirect(res.url);
```
`redirect` reste dans l'action (fichier `"use server"`), pas dans `lib/`.

Supprimer des deux actions : `MIN_STRIPE_AMOUNT` local (importer celui de `checkout-lines`), les imports devenus inutiles (`payments`, `tenants`, `eq`, `CHECKOUT_TTL_MINUTES`, `Stripe`, `browserDistinctId`…). Vérifier avec `npx eslint lib/actions/bookings-public.ts lib/actions/dossier-public.ts lib/checkout-lines.ts`.

À garder identique, octet par octet si possible (des tests le lisent dans le faux Stripe) :
- noms et descriptions des line items de chaque flux (`e2e/helpers/fake-stripe.ts` `lineItems()` est lu par les specs extras, fees-tax, dossier) ;
- `cancel_url` : une chambre → `/reserver/${roomId}?cancelled=true` ; Dossier → `/reserver/chambres?${back}` ;
- `metadata` (`dossierId`, `tenantId`, `posthogDistinctId`) : lue par le webhook ;
- les propriétés PostHog : une chambre `{ nights }`, Dossier `{ nights, rooms }` (`e2e/analytics/posthog.spec.ts` peut les vérifier).

Seul changement de comportement voulu : la date de la description Stripe du flux une chambre devient formatée en UTC.

## Résultat attendu
Environ -60 à -80 lignes au total. Une seule fonction écrit `payments` pour les réservations publiques.

## Tests
Pas de nouveau comportement, donc pas de nouveau test obligatoire, mais les specs existantes doivent passer sans modification :
`npx playwright test e2e/public/booking-flow.spec.ts e2e/public/booking-journey.spec.ts e2e/public/dossier-booking.spec.ts e2e/public/extras.spec.ts e2e/public/fees-tax.spec.ts e2e/payment/direct-charge.spec.ts e2e/payment/stripe-webhook.spec.ts e2e/admin/demo-guards.spec.ts e2e/public/network-share.spec.ts`
Plus `npm run test:analytics` si l'environnement le permet (sinon le noter dans Comments).

Ajouter un seul test de non-régression de la divergence : dans `direct-charge.spec.ts` (ou `booking-flow.spec.ts`), pour une réservation une chambre, la description du line item hébergement contient la date d'arrivée attendue (par exemple « 10 juillet »), même si le webServer tourne avec `TZ=America/New_York`. Si changer la TZ du webServer est trop lourd, vérifier seulement le texte de la description et le noter.

## Docs
Aucun changement fonctionnel. Une ligne dans Obsidian `Architecture.md` seulement si un passage y décrit les deux flux de paiement séparément.

## Acceptance
- Les deux actions appellent `startDossierCheckout`, et il n'y a plus d'`insert(payments)` dans `lib/actions/`.
- `grep -rn "MIN_STRIPE_AMOUNT = " lib` donne une seule définition.
- Specs ci-dessus vertes, `tsc` et `eslint` verts.

## Comments

- Fichiers : `lib/checkout-lines.ts` (+ `MIN_STRIPE_AMOUNT`, `startDossierCheckout`), `lib/actions/bookings-public.ts`, `lib/actions/dossier-public.ts`, `e2e/payment/direct-charge.spec.ts`.
- `git diff --stat` des 3 fichiers (cumul avec l'issue 02) : +135 / -139, soit -4 lignes nettes ; les actions perdent ~-85 lignes (87 + 101 modifiées), le helper en ajoute ~85. Le gain est la source unique du paiement, pas le volume (le -60/-80 attendu comptait mal le helper documenté).
- `stripeAccountId: checkout.account` (issue 02) conservé dans le helper ; `redirect` reste dans les actions.
- Seul changement de comportement : date de la description Stripe du flux une chambre formatée en UTC.
- Test ajouté : dans `direct-charge.spec.ts` (cas nominal), la description du line item contient « jour mois → jour mois » du séjour en UTC. Le TZ du webServer n'a pas été changé (trop intrusif pour les autres specs) : seul le texte est vérifié.
- Résultats : les 9 specs de l'issue 106 passed / 1 skipped ; `npm run test:analytics` 17 passed / 1 skipped ; `tsc` et `eslint` verts.
- Obsidian : `Architecture.md` ne décrit pas les deux flux séparément, rien à changer.
