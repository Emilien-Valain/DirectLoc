# Audit 2026-11

Source : 4e `/ponytail-audit` (2026-11-30), centré sur le code écrit depuis `audit-2026-10c` (Dossiers, remboursements, litiges, Réseau des Voisins, crons). Charge supposée : une instance Node (Coolify), quelques dizaines d'hôtels, trafic faible, mais site public et admin démo (`/essayer`) ouverts à tout internet.

Le point « paiement sans réservation » du rapport oral est **retiré** : si l'insert `payments` échoue, `redirect(session.url)` n'est jamais atteint, le voyageur ne voit jamais la page Stripe, et `cancelOrphanPending` libère la chambre après 1 h. Pas d'issue.

## Règles pour chaque agent (CLAUDE.md)
- Lire `AGENTS.md` : Next.js 16 diffère de tes connaissances. Consulter `node_modules/next/dist/docs/` avant de toucher routes ou server actions.
- Tests Playwright dans `/e2e/` : cas nominal + au moins un cas qui essaie de casser. Chaque test nettoie ses données (rejouable plusieurs fois de suite).
- Mettre à jour la spec Obsidian `Tests de non-régression.md` (+ la page Obsidian de la feature si son comportement change). Chemin réel du vault : `/home/richard/Documents/ObsidianVault/GitSync/PROJETS/Projet Booking Manager/` (celui de CLAUDE.md est périmé).
- Arrêter tout `next dev` sur :3000 avant `npm test` (Playwright lance son propre serveur sur :3001). Un seul runner E2E à la fois sur la machine (base `directloc_test` partagée) : ne pas lancer deux agents E2E en parallèle.
- Lancer d'abord le(s) spec(s) touché(s) : `npx playwright test e2e/admin/xxx.spec.ts`. Puis `npx tsc --noEmit` et `npx eslint <fichiers>`.
- Plus petit correctif qui marche. Pas de nouvelle couche ni dépendance.
- Ne PAS committer (l'humain committe). Ne jamais ajouter de co-auteur Claude.
- Fini : `Status: resolved — <une ligne>` en tête du fichier, notes sous `## Comments` (fichiers touchés, tests ajoutés, ce qui reste).

## Index (ordre de priorité)

| # | Groupe | Effort | Status | Issue |
|---|--------|--------|--------|-------|
| 01 | Must | ~45 min | resolved | `issues/01-ical-unbounded-download-demo.md` : n'importe qui peut faire tomber la plateforme via l'iCal de la démo |
| 02 | Must | ~1 h 30 | resolved | `issues/02-stripe-account-per-payment.md` : litiges et remboursements perdus après déconnexion/reconnexion Stripe |
| 03 | Should | ~1 h | resolved | `issues/03-merge-public-checkout-tail.md` : la fin des deux actions de réservation publique est copiée-collée |
| 04 | Nice | ~30 min | resolved | `issues/04-referral-counter-dedupe.md` : le compteur du réseau se gonfle à volonté |
| 05 | Nice | ~10 min | resolved | `issues/05-ical-source-uuid-500.md` : id malformé → 500 sur suppression/activation d'une source iCal |

## Parallélisme (ce qui peut tourner en même temps)

Le code peut être écrit en parallèle selon ces lots ; **les E2E, eux, se lancent un agent après l'autre**.

- **Lot A (indépendant)** : 01 + 05 touchent tous deux `lib/actions/ical-sources.ts` → **même agent**, 05 d'abord (10 min), puis 01.
- **Lot B (séquentiel)** : 02 puis 03. Les deux modifient l'insert `payments` de `lib/actions/bookings-public.ts` et `lib/actions/dossier-public.ts` ; 03 doit partir du code de 02. 02 ajoute une migration Drizzle.
- **Lot C (indépendant)** : 04 (`app/voisin/[slug]/route.ts`, `lib/network.ts`).

Ordre conseillé si un seul agent : 01 → 05 → 02 → 03 → 04.
