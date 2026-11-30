# Tenant sans Stripe Connect encaisse sur le compte plateforme

Status: resolved — tenant sans compte connecté ne peut plus encaisser (lib/checkout-lines.ts:90, commit 4456605) [triage 2026-11-30]

`lib/actions/bookings-public.ts:187` : sans `stripeAccountId`, la session Checkout est créée sur le compte plateforme → l'argent du voyageur arrive chez l'opérateur.

## Question

Voulu (ton propre hôtel, sans Connect) ou à bloquer (réservation en ligne refusée tant que l'hôtel n'est pas connecté / `charges_enabled`) ?

## Comments
