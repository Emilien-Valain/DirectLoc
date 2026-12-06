# Audit 2026-11b

Source : 5e audit (2026-11-30) — 4 agents lecture seule (tests admin/auth/mobile, tests public/paiement/unit + couverture, sécurité, perf/redondance). Points graves revérifiés dans le code.

## Règles pour chaque agent
Identiques à `.scratch/audit-2026-11/README.md` (Next 16 : lire `node_modules/next/dist/docs/` ; vault Obsidian réel : `/home/richard/Documents/ObsidianVault/GitSync/PROJETS/Projet Booking Manager/` ; ne pas committer ; `Status: resolved — …` en tête + `## Comments`).
**Spécifique à ce lot : aucun agent ne lance Playwright E2E** (base `directloc_test` partagée). Seulement `npx tsc --noEmit`, `npx eslint <fichiers>` et `npx playwright test --project=unit`. Les specs E2E touchés sont listés dans `## Comments` et lancés ensuite un par un.

## Index

| # | Groupe | Status | Issue |
|---|--------|--------|-------|
| 01 | Must | resolved | `issues/01-webhook-paid-after-host-confirm.md` : hôte confirme pendant le paiement → paiement `pending` à vie |
| 02 | Must | resolved | `issues/02-demo-list-sessions.md` : démo, IP des autres visiteurs + déconnexion de tous |
| 03 | Should | resolved | `issues/03-maps-url-hostname.md` : `includes("google")` accepte `google.evil.tld` |
| 04 | Should | resolved | `issues/04-rate-limit-search-ipv6.md` : `/reserver/chambres` sans limite ; limite réservation contournable en IPv6 |
| 05 | Must (tests) | resolved | `issues/05-weak-tests.md` : tests qui ne peuvent pas échouer |
| 06 | Should (tests) | in-progress | `issues/06-admin-suite-pruning.md` : trop de tests admin, doublons |
| 07 | Should (perf) | open | `issues/07-public-pages-queries.md` : N+1 prix mini, isDemoTenant en double |
| 08 | Nice (perf) | open | `issues/08-ical-batch-insert.md` : un INSERT par événement iCal |
| 09 | Nice | resolved | `issues/09-cleanup.md` : code mort, nightsBetween ×26, IndexNow démo, note SEPA |

Lots : A = 01 (webhook) ; B = 02+03+04 (auth/validation/proxy) ; C = 05 (e2e, hors fichiers de 06 tant que 06 n'est pas validé) ; D = 06 (analyse d'abord, suppression après accord humain).
