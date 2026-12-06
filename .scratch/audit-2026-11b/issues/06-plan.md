# 06 — Plan d'élagage de `e2e/admin/` (phase 1 : analyse, rien n'est supprimé)

Date : 2026-11-30. Lecture seule, aucun test lancé.

## Bilan

| | Avant | Après (plan) | Écart |
|---|---|---|---|
| Specs admin | 45 | 45 (aucune supprimée en entier) | 0 |
| `test(...)` déclarés dans e2e/admin | 434 (+1 `test.skip` vide) | ~353 | **−81 (−19 %)**, plus le skip vide |
| Lignes e2e/admin | 11 262 | ~10 200 | **≈ −1 060** |
| Temps projet `admin` (estimation) | ~6 min sur les ~10 min du pre-push | ~4 min 15 à 4 min 30 | **≈ −1,5 à −2 min** |

**Méthode d'estimation du temps.** Il n'existe ni `test-results/` ni rapport Playwright, donc aucune mesure réelle. Le pre-push dure environ 10 min, avec un seul worker. Le projet `admin` concentre 61 % des `goto` E2E (364 sur 598), soit environ 6 min, ou à peu près 0,8 s par test. Les tests supprimés comptent à environ 1 s chacun, plus deux postes plus lourds : les 9 connexions inutiles de content-settings (environ 15 s) et les envois de photos en double de gallery-photos (environ 10 s). Pour avoir de vrais chiffres, lancer une fois `npx playwright test --project=admin --reporter=json`, à part, quand la base de test est libre.

**Garde-fous respectés.** Chaque feature garde au moins un test pour chaque catégorie : nominal, limite, erreur, XSS, accès sans session et isolation multi-tenant. Quand un test d'erreur, d'XSS, d'accès sans session ou d'isolation est supprimé, la colonne « Raison » indique le test qui le couvre encore. Deux tests d'« isolation » utilisent en réalité un UUID inexistant (`ffff…`). Ils sont remplacés par de vrais identifiants du tenant rival, ce qui renforce la couverture.

## Classement (plus gros gains d'abord)

| # | Spec | Verdict | Tests avant → après | Lignes économisées | Temps estimé économisé |
|---|---|---|---|---|---|
| 1 | reservations.spec.ts | élaguer | 37 → 20 | ~210 | ~25 s |
| 2 | rules-pricing.spec.ts | élaguer | 15 → 5 | ~150 | ~12 s |
| 3 | content-settings.spec.ts | élaguer (+ retirer la connexion répétée avant chaque test) | 11 → 5 | ~110 | ~25 s |
| 4 | gallery-photos.spec.ts | élaguer | 13 → 6 | ~100 | ~20 s |
| 5 | email-settings.spec.ts | élaguer | 8 → 3 | ~75 | ~8 s |
| 6 | parametres.spec.ts | élaguer | 13 → 7 | ~55 | ~6 s |
| 7 | rules-booking-rules.spec.ts | élaguer | 7 → 3 | ~60 | ~6 s |
| 8 | rules-manual-blocks.spec.ts | élaguer | 7 → 3 | ~60 | ~6 s |
| 9 | chambres.spec.ts | élaguer | 16 → 12 | ~50 | ~5 s |
| 10 | intake-admission.spec.ts | élaguer | 6 (+1 skip) → 4 | ~50 | ~4 s |
| 11 | extras.spec.ts | élaguer | 26 → 23 | ~50 | ~4 s |
| 12 | fees-tax.spec.ts | élaguer | 27 → 24 | ~25 | ~3 s |
| 13 | dashboard.spec.ts | fusionner en interne | 9 → 6 | ~20 | ~2 s |
| 14 | polish.spec.ts | élaguer | 4 → 2 | ~17 | ~1 s |
| 15 | favicon.spec.ts | fusionner en interne | 7 → 5 | ~15 | ~1 s |
| 16 | cron-booking-emails.spec.ts | fusionner en interne | 4 → 3 | ~8 | ~0 s |
| 17 | email-reminder.spec.ts | élaguer | 6 → 5 | ~7 | ~1 s |
| 18 | reservation-edit.spec.ts | fusionner 1 test dans reservations | 27 → 26 | ~5 (net) | ~1 s |
| 19 | admin-errors.spec.ts | garder, ajouter 2 URL (vraie réservation et vraie chambre du rival) | 4 (5 URL) → 4 (7 URL) | −3 (lignes ajoutées) | −2 s |
| — | 26 autres specs | garder | 222 | 0 | 0 |

---

## Détail par spec

### 1. reservations.spec.ts — élaguer (37 → 20)

| Test à supprimer ou fusionner | Action | Raison |
|---|---|---|
| « liste des réservations est accessible » | supprimer | `createReservation` charge la liste dans 8 autres tests. |
| « création manuelle d'une réservation redirige vers la liste » | supprimer | Même parcours que `createReservation`, déjà utilisé partout. |
| « réservation sans téléphone : pas de ligne Téléphone vide » | fusionner dans « séjour à venir confirmé… » | La réservation y est déjà créée sans téléphone : ajouter `expect(getByText("Téléphone")).toHaveCount(0)`. |
| « filtres par statut ne provoquent aucun crash serveur » | supprimer | Couvert par reservation-edit « ?status=cancelled ouvre Anciennes » et « paramètres malformés (?status=foo…) → 200 ». |
| « vue calendrier mensuelle affiche navigation et grille », « navigation calendrier — mois précédent et suivant ne crashent pas », « calendrier avec paramètres invalides (?year=abc&month=99) », « calendrier en décembre (month=11) », « calendrier en janvier (month=0) », « calendrier très loin dans le futur (2100) » | 6 → 1 test « calendrier : bornes d'année, 2100 et paramètres invalides » | Chacun fait un goto suivi d'un « pas de 500 ». Une seule boucle garde tous les cas limites. « Aujourd'hui revient au mois courant » reste à part. |
| « réservation avec dates dans le passé — pas de crash » | supprimer | Vérifie seulement que le titre ne contient pas « 500 ». La création d'un séjour passé est déjà couverte par « séjour dont le départ est passé → Terminée ». |
| « accès à une réservation inexistante → 404, pas 500 » | supprimer | Doublon exact de l'URL `/admin/reservations/0000…` dans admin-errors. |
| « isolation tenant : UUID appartenant à un autre tenant → 404 » | remplacer | L'UUID `ffff…` n'appartient à personne : le test ne vérifie pas l'isolation. Mettre le vrai id de la réservation du rival (« Client Rival Secret ») dans la boucle d'admin-errors. |
| « isolation tenant : chambre d'un autre tenant → 404 » | remplacer | Même défaut. Mettre `ctx.rivalRoomId` dans la boucle d'admin-errors. |
| « XSS dans le nom du client — texte échappé dans le détail » | supprimer (**ne pas le corriger dans 05 #4**) | La fiche est déjà couverte par reservation-edit « XSS dans le nom modifié » (titre échappé + dialog), dossier-admin « XSS dans le nom du voyageur », guest-address (XSS) et reservation-edit « recherche XSS ». |
| « réservation annulée mais payée en ligne : badge « Payé, à rembourser »… » | supprimer, déplacer 2 vérifications | Couvert par reservation-edit « annuler une réservation payée en ligne : le bandeau rappelle de rembourser » et payment/stripe-webhook « paiement reçu sur un booking annulé ». Ajouter dans reservation-edit, avant l'annulation : « Payé en ligne » visible et aucune alerte. |
| « le détail d'une réservation affiche les boutons PDF et Imprimer » | fusionner dans « le lien Télécharger PDF… » | Même mise en place (création + fiche). Ajouter la vérification du bouton Imprimer. |
| « l'API PDF retourne 404 pour un booking inexistant (authentifié) » | supprimer | Il accepte `[404, 401, 302, 307]`, donc il ne peut pas échouer. « id non-UUID → 404 » et dossier-admin « PDF : inconnu, mal formé, autre tenant → 404 » couvrent le cas. |

Restent notamment : annulation (transition d'état), « départ aujourd'hui » (limite), saisie manuelle et prix convenu (nominal + erreur), « Nom obligatoire », isolation de la liste (« Client Rival Secret »), encadré « en attente », PDF sans session.

### 2. rules-pricing.spec.ts — élaguer (15 → 5)

| Test | Action | Raison |
|---|---|---|
| « onglet Tarification affiche le formulaire » | supprimer | Chaque test ouvre cet onglet. |
| « règle créée : confirmation visible » | fusionner dans « créer une règle de prix fixe puis la supprimer » | Même formulaire : ajouter la vérification « Règle tarifaire ajoutée. ». |
| « créer une règle par jour de la semaine (samedi) » | fusionner dans le même test CRUD | Cliquer « Sam » dans la création du CRUD. |
| « désactiver et réactiver une règle de pricing » | fusionner dans le même test CRUD | Désactiver puis réactiver avant de supprimer. |
| « créer une règle avec modificateur pourcentage » | supprimer | « -99 % accepté » (dans ce spec), rules-edit « passer une règle de prix fixe à un pourcentage » et rule-resolution « une promo (% négatif) est réellement facturée » couvrent déjà le pourcentage. |
| « l'API /api/pricing retourne un breakdown valide » | supprimer (**à la place de 05 #2**) | Le corriger en ferait un doublon de rules-edit « le nouveau prix est facturé » et de rule-resolution (montants exacts). |
| « l'API /api/rules retourne les règles effectives » | supprimer | Vérifie seulement la forme de la réponse (`toHaveProperty`). rule-resolution vérifie de vraies valeurs. |
| « l'API /api/pricing gère les paramètres manquants », « …les dates invalides », « …checkOut <= checkIn » | 3 → 1 test « /api/pricing : paramètres invalides → 400 » | Appels API sans navigation : le gain vient surtout du code. |
| « XSS dans le nom de règle est échappé » | supprimer | rules-edit « XSS dans le nom d'une règle modifiée » teste la même liste avec un dialog. Les règles gardent donc un test XSS. |

Restent : onglet dans l'URL, CRUD fusionné, règle sans prix refusée (erreur), -100 % refusé / -99 % accepté (limite), validation de l'API. Pour 05 #5 : le seul test qui crée encore des règles est le CRUD, donc un seul nettoyage par nom unique à prévoir.

### 3. content-settings.spec.ts — élaguer (11 → 5)

- **Retirer `beforeEach(loginAsAdmin)`.** Le projet `admin` charge déjà `storageState: e2e/.auth/admin.json`, donc la connexion est refaite 9 fois pour rien (environ 15 s).
- Supprimer « l'onglet Contenu est visible et accessible » : chaque test remplit ces champs.
- Fusionner « modifier le titre du hero… », « modifier les textes du bloc 'Notre histoire'… », « modifier le tagline du footer… » et « un titre très long (200 caractères) est accepté » en un seul test : tout remplir (titre de 200 caractères), enregistrer, recharger, vérifier l'accueil.
- Supprimer « ajouter un chiffre clé l'affiche sur la homepage » : « supprimer une stat existante… » ajoute déjà un chiffre et le vérifie sur l'accueil avant de le retirer.
- Supprimer « accès /admin/parametres?tab=content sans session → /login » : même page que public/security « /admin/parametres redirige vers /login sans session ».
- Restent : champs vides (limite), suppression d'un chiffre, XSS (corrigé par 05 #3), `DELETE /api/admin/hero-photo` sans session.

### 4. gallery-photos.spec.ts — élaguer (13 → 6)

- Supprimer « la section Galerie est visible dans l'onglet Contenu » : déjà implicite dans les autres tests.
- Fusionner « upload d'une photo l'ajoute… », « supprimer une photo la retire de la homepage » et « 0 photo → la section galerie n'est pas rendue » en un test qui envoie 2 photos, en supprime 1, puis 1 de plus jusqu'à 0, et vérifie l'accueil à chaque étape.
- Supprimer « 3 photos → layout 1 grande + 2 empilées » : il vérifie seulement `data-count=3`, comme le test à 6 photos. La mise en page relève du CSS.
- Fusionner « 6 photos → layout grid 3×2 » et « au-delà de 6 photos, l'upload renvoie une erreur » : ces deux tests envoient 6 photos chacun, une seule fois suffit.
- Fusionner « la légende saisie est persistée… » et « légende > 80 caractères est tronquée » : un seul envoi de photo pour les deux.
- Fusionner les 2 tests sans session (POST et DELETE) en un seul.
- Restent : XSS dans la légende (05 #6 retire la pause fixe), mime refusé.

### 5. email-settings.spec.ts — élaguer (8 → 3)

- Supprimer « la section Emails est visible » : déjà implicite.
- Fusionner « sauvegarder un message de confirmation fonctionne », « …post-séjour… », « …une URL de review… », « sauvegarder des champs vides réinitialise » et « un message très long (500 caractères) » en un aller-retour : remplir les 3 champs (500 caractères dans l'un), enregistrer, recharger, vérifier, vider, recharger, vérifier.
- Supprimer « accès /admin/parametres sans session → /login » : doublon de public/security.
- Restent : l'aller-retour, XSS (05 #3 et restauration de la config 05 #5). L'échappement dans l'email est déjà couvert par unit/email-template et email-reminder (« variables remplacées et échappées »).

### 6. parametres.spec.ts — élaguer (13 → 7)

- Supprimer « la page paramètres est accessible » : déjà implicite.
- Supprimer « la section Stripe est affichée » : stripe-connect (parcours « Connecter Stripe ») et demo-guards (« bouton Stripe présent ») la couvrent.
- Supprimer « la section calendriers externes est affichée » : « ajout, affichage et suppression d'une source iCal » ouvre ce même onglet.
- Supprimer « le lien Paramètres est visible dans la navigation admin » : polish (aria-current) et mobile-layout (tiroir) testent la navigation.
- Fusionner « 5 onglets regroupés… » dans « anciens liens ?tab=… » : même page, mêmes onglets.
- Fusionner « « Mon site » parle hôte… » et « les exemples ne peuvent pas passer pour des valeurs enregistrées » : deux contrôles de texte statique sur la même page.
- À signaler à 05 : « XSS dans le nom de source iCal » n'écoute aucun dialog, il ne peut donc pas échouer. Il faut ajouter le drapeau `page.on("dialog")`.

### 7. rules-booking-rules.spec.ts — élaguer (7 → 3)

- Supprimer « onglet Règles de séjour affiche le formulaire ».
- Fusionner « créer une règle globale min 2 nuits… », « créer une règle avec jours d'arrivée (samedi) », « créer une règle saisonnière » et « règle max stay accepte les valeurs valides » en un CRUD : une règle saisonnière avec min 7, max 14 et samedi, qui vérifie les 4 libellés, puis la suppression.
- Restent : « l'API availability retourne les violations » (corrigé par 05 #1), « la fiche chambre affiche les règles spécifiques ». La période inversée est déjà testée dans rules-edit.

### 8. rules-manual-blocks.spec.ts — élaguer (7 → 3)

- Supprimer « la page Règles est accessible et affiche les 3 onglets » : a11y teste déjà les onglets de /admin/regles au clavier, et rules-pricing teste l'onglet dans l'URL.
- Supprimer « le lien Règles est dans la navigation admin » : polish vérifie le titre de /admin/regles.
- Fusionner « créer un blocage ponctuel par chambre puis le supprimer », « créer un blocage global (toutes les chambres) » et « les blocages manuels apparaissent dans le calendrier avec ✕ » en un seul parcours : créer (par défaut « Toutes les chambres »), vérifier la ligne, vérifier le calendrier, supprimer, constater la liste vide. Le ciblage par chambre est déjà dans rules-edit (« blocage sur 2 chambres sur 3 »).
- Restent : blocage récurrent, fin ≤ début refusée.

### 9. chambres.spec.ts — élaguer (16 → 12)

- Supprimer « liste des chambres est accessible » : déjà implicite.
- Supprimer « création d'une chambre fonctionne même si aucune property n'existe encore » : il ne supprime pas la property, c'est donc le même parcours que « création… ».
- Supprimer « description optionnelle acceptée » : les 3 tests de slug créent des chambres avec description.
- Supprimer « accès à une chambre inexistante → 404 » : doublon d'admin-errors (`/admin/chambres/0000…/edit`), où l'on ajoute aussi la vraie chambre du rival.
- Les tests XSS et « nom très long », à assertion conditionnelle, sont corrigés par 05 #4 : ils restent.

### 10. intake-admission.spec.ts — élaguer (6 + skip → 4)

- Supprimer « « Forcer » n'est pas proposé avant un conflit » : ajouter `expect(input[name=force]).toHaveCount(0)` avant l'envoi dans `submitNew` de reservation-edit.
- Supprimer « réservation manuelle sur des dates occupées est refusée sans « Forcer » » : reservation-edit « forcer sur un séjour » (conflit nommé, panneau, rien créé) et « forcer sur un blocage manuel » font la même chose.
- Supprimer le `test.skip` vide sur la chambre d'un autre tenant (**à la place de 05 #9**). Ce cas est déjà couvert par dossier-admin « ajouter une chambre : … d'un autre tenant → refus », extras-rooms « chambres forgées (autre tenant…) » et public/availability (isolation).
- Restent : acceptée avec « Forcer », règles de réservation ignorées en saisie manuelle, capacité (limite 2/3), concurrence.

### 11. extras.spec.ts — élaguer (26 → 23)

- Fusionner « limite : prix 0 accepté (option gratuite) » dans « créer, modifier, désactiver, réactiver, supprimer » : modifier le prix à 0 et vérifier « Gratuit ».
- Supprimer « aucun Extra coché : flux inchangé, aucune ligne » : fees-tax « admin décoche le ménage → aucune ligne » et toutes les saisies manuelles sans extra couvrent ce cas.
- Supprimer « quantité forgée (99, 0, abc) : ramenée entre 1 et le nombre de lits » : unit/extras « choix retenu… borné » couvre les bornes, et « saisie manuelle : … nombre forgé (50) ramené à 3 » couvre le branchement serveur.

### 12. fees-tax.spec.ts — élaguer (27 → 24)

- Fusionner « limite : Fee à 0 € accepté » dans le CRUD des frais, comme pour les extras.
- Supprimer « que des enfants → taxe à 0 € » : déjà couvert par unit/tourist-tax et public/fees-tax.
- Supprimer « mode off : aucun champ enfants, aucune ligne de taxe » : déjà couvert par unit/tourist-tax (« désactivée → aucune ligne ») et public/fees-tax (« aucun champ enfants »). Les tests Frais tournent déjà en mode off et vérifient `lines == []`.

### 13. dashboard.spec.ts — fusionner en interne (9 → 6)

Tous les tests lisent `/admin` en lecture seule, avec les mêmes données créées dans `beforeAll`.
- Fusionner « le dashboard affiche le titre et les KPIs », « les chiffres du mois restent en marge… » et « plus de cartes raccourcis… » en un seul test.
- Fusionner « « Aujourd'hui » nomme les arrivées et départs… » et « « Aujourd'hui » signale le séjour non confirmé… ».

### 14. polish.spec.ts — élaguer (4 → 2)

- Supprimer « date du jour : majuscule au jour seulement… » : format de texte purement cosmétique.
- Supprimer « calendrier : « Synchroniser » est l'action principale… » : il compare seulement des `backgroundColor`, c'est du style pur.
- Restent : titres d'onglet (WCAG 2.4.2) et `aria-current`. Ce dernier pourrait aller dans a11y.

### 15. favicon.spec.ts — fusionner (7 → 5)

- Fusionner « sans icône : le site garde l'icône par défaut » et « l'admin porte l'icône DirectLoc… ». Retirer au passage la vérification de couleur du logo (`rect[fill="#c41f27"]`), qui est cosmétique.
- Fusionner « message d'erreur affiché dans l'admin pour un fichier refusé » dans « refus : SVG, fichier illisible, trop lourd ».

### 16. cron-booking-emails.spec.ts — fusionner (4 → 3)

- Fusionner « endpoint sans Authorization → 401… » et « endpoint avec mauvais secret → 401… » en un seul test, avec le 401 strict de 05 #7.

### 17. email-reminder.spec.ts — élaguer (6 → 5)

- Supprimer « la liste des variables est affichée » : texte statique. Le remplacement des variables est déjà testé par unit/email-template et par « J-7 : … variables remplacées et échappées ».

### 18. reservation-edit.spec.ts — fusionner 1 test (27 → 26)

- Fusionner « détail en attente : la décision avant le détail, les documents à la fin » dans reservations « réservation en attente : l'encadré dit… » : même page, réservation en attente, il suffit d'ajouter les 3 vérifications de position.
- Ce spec reçoit en échange : « Payé en ligne » sans alerte (venu du test supprimé dans reservations) et « pas de Forcer avant conflit » (venu d'intake-admission).

### 19. admin-errors.spec.ts — garder, renforcer

- Ajouter à la boucle des 404 : `/admin/reservations/<id réservation du rival>` (à lire en base ou à exposer dans le contexte de test) et `/admin/chambres/${ctx.rivalRoomId}/edit`. L'isolation est alors vraiment testée sur la fiche réservation et sur la chambre, ce que les tests `ffff…` supprimés ne faisaient pas.

### Specs gardées telles quelles (26)

a11y, config-concurrency, date-input, demo-guards, demo-reset, disputes, dossier-admin, dossier-emails, empty-states, extras-rooms, guest-address, ical-sync, indexnow, legal-documents, mobile-layout, network-counter, network-location, network-manual-entry, refunds, refund-webhook, room-info, rule-resolution, rules-edit, search-console, stripe-connect, subdomain-session.

Ce sont des specs récentes, avec des tests en scénario qui portent beaucoup de vérifications chacun. Elles construisent leurs données en base plutôt qu'à travers l'interface et n'ont presque pas de doublons. Les specs `e2e/mobile/*` (dossier, remboursements, litiges, documents légaux, compteur) reprennent les mêmes features, mais sur téléphone et sans rechargement : c'est une autre couche, à garder. Un seul petit recoupement reste acceptable : le XSS de legal-documents côté site recoupe public/legal-pages « XSS ».

## Hors périmètre admin (pour mémoire)

- public/security.spec.ts « Routes admin protégées » (5 tests) recoupe auth/login.spec.ts (« /admin, /admin/chambres, /admin/reservations, /admin/calendrier sans session → /login »). Seul `/admin/parametres` est unique : on pourrait garder ce seul test, soit environ −4 tests.

## Consignes pour l'agent de 05 (tests faibles)

| Point 05 | Avec ce plan |
|---|---|
| #1 rules-booking-rules:84-102 | **à corriger** (test gardé) |
| #2 rules-pricing:180-195 | **supprimer plutôt que corriger** |
| #3 XSS email-settings, content-settings | à corriger (tests gardés) |
| #4 chambres:150-165 et :286-294 | à corriger ; reservations ~498 **supprimer plutôt que corriger** |
| #5 nettoyage de rules-pricing, rules-booking-rules, email-settings | à corriger, mais sur les tests restants seulement (les CRUD fusionnés) |
| #6 gallery-photos (XSS, pause fixe) | à corriger (test gardé) |
| #7 cron-booking-emails | 401 strict, puis fusion des 2 tests |
| #9 intake-admission `test.skip` vide | **supprimer** (couverture indiquée en section 10) |

## Phase 2 (après accord humain)

Appliquer section par section, une spec à la fois. Lancer ensuite chaque spec modifiée seule (`npx playwright test e2e/admin/<spec>`), une à la fois, la base `directloc_test` étant partagée. Mettre à jour « Tests de non-régression.md » dans le vault (le chemin réel figure dans le README de l'audit).

## Appliqué

Date : 2026-11-30 (phase 2). Les numéros de ligne du plan étaient périmés (issue 05 appliquée avant) : chaque spec a été relue. Règle suivie : un test n'est supprimé que si ce qu'il protège est couvert ailleurs (test nommé ci-dessous) ou s'il ne protège rien (cosmétique, ne peut pas échouer, doublon exact). Quand une vérification n'était couverte nulle part, elle a été **déplacée** dans un test gardé avant la suppression.

### Bilan mesuré

| | Avant | Après | Écart |
|---|---|---|---|
| `test(...)` déclarés dans e2e/admin (grep, boucles comptées une fois, `test.skip(cond)` inclus) | 441 | 360 | **−81** |
| Tests listés par Playwright (`--project=admin --list`) | ≈ 446 | 365 | ≈ −81 |
| Lignes e2e/admin | 11 278 | 10 512 | **−766** (diff : +482 / −1 232) |
| Temps projet `admin` | non mesuré (plan : estimation ~6 min) | **11,3 min** (Playwright, 1 worker, `--retries=0`), 677 s en tout avec le démarrage du serveur | — |

Le temps « avant » n'a jamais été mesuré ; l'estimation de 6 min du plan était donc trop basse (la machine faisait aussi tourner d'autres agents pendant la mesure). Résultat du run : **364 passés, 1 échec** causé par l'élagage (`reservation-edit` « annuler une réservation payée en ligne » : la référence Stripe posée avant l'annulation faisait proposer un remboursement Stripe dans le dialog → `rembourse=echec`). Corrigé (référence posée après l'annulation) ; `reservation-edit.spec.ts` relancé seul : 26/26. `tsc --noEmit` et `eslint e2e/admin/*.spec.ts` propres.

### Tests supprimés ou fusionnés → ce qui les couvre

| Spec | Test supprimé / fusionné | Couvert par (fichier › test) ou raison |
|---|---|---|
| reservations | liste des réservations est accessible | Titre + bouton « Nouvelle » déplacés dans reservations › « séjour à venir confirmé… pas de ligne Téléphone vide » |
| reservations | création manuelle d'une réservation redirige vers la liste | Même parcours (`createReservation`) dans reservations › « séjour à venir confirmé… » (création, liste, clic sur le client) |
| reservations | réservation sans téléphone : pas de ligne Téléphone vide | Fusionné dans reservations › « séjour à venir confirmé… » |
| reservations | filtres par statut ne provoquent aucun crash serveur | Les 4 statuts ajoutés à reservation-edit › « paramètres malformés … et chaque filtre de statut → 200 » (assertion durcie : 200 au lieu de « pas 500 ») |
| reservations | vue calendrier mensuelle affiche navigation et grille ; navigation mois précédent/suivant ; ?year=abc&month=99 ; décembre ; janvier ; 2100 (6 tests) | Fusionnés en reservations › « calendrier : navigation, bornes d'année, 2100 et paramètres invalides, jamais de 500 » (toutes les URL et clics gardés, 200 strict) |
| reservations | réservation avec dates dans le passé — pas de crash | reservations › « séjour dont le départ est passé → Terminée » (création passée + statut vérifié) |
| reservations | accès à une réservation inexistante → 404 | admin-errors › « /admin/reservations/00000000-… → 404 en français… » (doublon exact) |
| reservations | isolation tenant : UUID d'un autre tenant → 404 (`ffff…`) | Ne testait pas l'isolation (UUID à personne). Remplacé par admin-errors › « réservation et chambre du rival (vrais ids) → 404, rien ne fuit » |
| reservations | isolation tenant : chambre d'un autre tenant → 404 (`ffff…`) | Idem, même nouveau test (vraie `rivalRoomId`) |
| reservations | XSS dans le nom du client — texte échappé dans le détail | reservation-edit › « XSS dans le nom modifié : texte échappé, aucun dialog » (fiche) + vérification de la **liste** ajoutée à ce test ; aussi dossier-admin › « XSS dans le nom du voyageur » |
| reservations | réservation annulée mais payée en ligne : badge + bandeau | reservation-edit › « annuler une réservation payée en ligne… » (badge, bandeau) + ajouts : « Payé en ligne » sans alerte avant l'annulation, « (paiement pi_…) » ; paiement arrivé après annulation : payment/stripe-webhook › « paiement reçu sur un booking annulé… » |
| reservations | le détail affiche les boutons PDF et Imprimer | Fusionné dans reservations › « fiche : boutons Télécharger PDF et Imprimer ; le lien télécharge un fichier PDF » |
| reservations | l'API PDF retourne 404 pour un booking inexistant (acceptait 404/401/302/307 : ne pouvait pas échouer) | UUID inconnu ajouté, en 404 strict, à reservations › « l'API PDF retourne 404 (jamais 500) pour un id non-UUID ou un UUID inconnu » |
| reservation-edit | détail en attente : la décision avant le détail, les documents à la fin | Les 3 comparaisons de position déplacées dans reservations › « réservation en attente : l'encadré dit… » |
| rules-pricing | onglet Tarification affiche le formulaire | Titre et « Prix saisonniers » déplacés dans rules-pricing › « règle de prix fixe (saison, samedi) : créer, confirmer, désactiver, réactiver, supprimer » |
| rules-pricing | règle créée : confirmation visible ; créer une règle par jour (samedi) ; désactiver et réactiver | Fusionnés dans le même test CRUD |
| rules-pricing | créer une règle avec modificateur pourcentage | rules-pricing › « modificateur -100 % refusé, -99 % accepté » (création en % via le formulaire) ; rules-edit › « passer une règle de prix fixe à un pourcentage » ; rule-resolution › « une promo (% négatif) est réellement facturée » |
| rules-pricing | l'API /api/pricing sans règle : prix de base (ajouté par 05) | Fusionné dans rules-pricing › « l'API /api/pricing : prix de base sans règle (2 × 100 €), puis la règle fixe (2 × 150 €) » |
| rules-pricing | l'API /api/rules retourne les règles effectives (forme seule) | rule-resolution vérifie les vraies valeurs ; les 2 champs que seul ce test voyait (`maxStay`, `allowedCheckOutDays`) ajoutés à rule-resolution › « une règle chambre minStay n'efface pas les allowedCheckInDays globaux » |
| rules-pricing | /api/pricing : paramètres manquants / dates invalides / checkOut <= checkIn (3 tests) | Fusionnés en rules-pricing › « /api/pricing : paramètres manquants, dates invalides, départ ≤ arrivée → 400 » |
| rules-pricing | XSS dans le nom de règle est échappé | rules-edit › « XSS dans le nom d'une règle modifiée : texte échappé, aucun dialog » (même liste) |
| content-settings | `beforeEach(loginAsAdmin)` | Retiré : le projet `admin` charge déjà `storageState` |
| content-settings | l'onglet Contenu est visible et accessible | Titre déplacé dans le test fusionné ; les champs sont remplis par « sauvegarder tous les champs vides… » |
| content-settings | titre du hero ; « Notre histoire » ; tagline du footer ; titre de 200 caractères (4 tests) | Fusionnés en content-settings › « hero (titre de 200 caractères), « Notre histoire » et footer : enregistrés, gardés au rechargement, affichés sur l'accueil » (le 200 caractères est en plus relu et affiché) |
| content-settings | ajouter un chiffre clé l'affiche sur la homepage | Fusionné dans content-settings › « ajouter un chiffre clé…, le supprimer l'en retire » (valeur « 42 » vérifiée sur l'accueil) |
| content-settings | accès /admin/parametres?tab=content sans session → /login | public/security › « /admin/parametres redirige vers /login sans session » |
| gallery-photos | la section Galerie est visible | Titre déplacé dans gallery-photos › « upload puis suppression : la homepage suit (2 → 1 → 0…) » |
| gallery-photos | upload d'une photo ; supprimer une photo ; 0 photo → section absente | Fusionnés dans le même test (data-count 2, 1, puis section absente) |
| gallery-photos | 3 photos → layout 1 grande + 2 empilées | Vérifiait seulement `data-count=3` (même code que 1, 2 et 6) ; la mise en page est du CSS |
| gallery-photos | 6 photos → grille 3×2 ; au-delà de 6, erreur | Fusionnés en « 6 photos (max) : grille 3×2…, l'upload disparaît, l'API refuse la 7e » (un seul envoi de 6) |
| gallery-photos | légende persistée ; légende > 80 tronquée | Fusionnés en « légende : persistée et affichée… ; au-delà de 80 caractères, tronquée » |
| gallery-photos | POST sans session ; DELETE sans session | Fusionnés en « POST et DELETE … sans session → 401/302 » |
| email-settings | la section Emails est visible ; confirmation ; post-séjour ; URL de review ; champs vides ; 500 caractères (6 tests) | Fusionnés en email-settings › « les 3 champs (dont un message de 500 caractères) sont enregistrés, gardés au rechargement, puis vidés » (le 500 caractères est en plus relu) |
| email-settings | accès /admin/parametres sans session → /login | public/security › « /admin/parametres redirige vers /login sans session » |
| parametres | la page paramètres est accessible | h1 « Paramètres » déplacé dans parametres › « 5 onglets en langage hôte ; anciens liens ?tab=… » |
| parametres | la section Stripe est affichée | stripe-connect › « Connecter Stripe : … » (clique le bouton sans compte) ; demo-guards › « pas de bandeau démo, bouton Stripe présent… » ; titre « Paiement Stripe » : parametres › onglets (`?tab=stripe`, `?stripe=success`) |
| parametres | la section calendriers externes est affichée | parametres › onglets (`?tab=ical` → « Calendriers externes ») ; parametres › « ajout, affichage et suppression d'une source iCal » |
| parametres | le lien Paramètres est visible dans la navigation | Ajouté à polish › « le menu annonce la page courante (aria-current)… » |
| parametres | 5 onglets regroupés par ce que l'hôte gère | Fusionné dans parametres › « 5 onglets en langage hôte ; anciens liens… » |
| parametres | les exemples ne peuvent pas passer pour des valeurs enregistrées | Fusionné dans parametres › « « Mon site » parle hôte… ; les exemples commencent par « ex : » » |
| rules-booking-rules | onglet Règles de séjour affiche le formulaire ; règle globale min 2 ; jours d'arrivée samedi ; règle saisonnière ; max stay valide (5 tests) | Fusionnés en rules-booking-rules › « règle saisonnière (min 7, max 14, arrivée le samedi) : créer, tout afficher, supprimer » (titre, « Durée min/max », « Toutes les chambres », 4 libellés, suppression) |
| rules-manual-blocks | la page Règles est accessible et affiche les 3 onglets | h1 « Règles » déplacé dans le parcours fusionné ; 3 onglets : a11y › « onglets : flèches, Début/Fin… » |
| rules-manual-blocks | le lien Règles est dans la navigation admin | Ajouté à polish › « le menu annonce la page courante… » |
| rules-manual-blocks | blocage ponctuel par chambre ; blocage global ; apparaît au calendrier avec ✕ (3 tests) | Fusionnés en « blocage ponctuel (toutes les chambres par défaut) : créé, listé, marqué ✕ au calendrier, supprimé » ; blocage visant des chambres : rules-edit › « blocage sur 2 chambres sur 3… » |
| chambres | liste des chambres est accessible | Titre « Chambres » et lien « Ajouter une chambre » déplacés dans chambres › « création d'une chambre avec tous les champs obligatoires » |
| chambres | création même si aucune property n'existe | Ne supprimait pas la property : même parcours que « création d'une chambre… » |
| chambres | description optionnelle acceptée | chambres › 3 tests de slug (`createRoomViaForm` remplit la description et la lit sur la page publique) |
| chambres | accès à une chambre inexistante → 404 | admin-errors › « /admin/chambres/00000000-…/edit → 404… » (doublon exact) + chambre réelle du rival dans le nouveau test d'isolation |
| intake-admission | « Forcer » n'est pas proposé avant un conflit | Ajouté au helper `submitNew` de reservation-edit (3 tests « forcer sur… ») |
| intake-admission | dates occupées refusées sans « Forcer » | reservation-edit › « forcer sur un séjour » (conflit nommé, rien créé) et « forcer sur un blocage manuel » ; saisie conservée (nom, chambre) ajoutée à `submitNew` |
| intake-admission | `test.skip` vide (autre tenant) | Déjà retiré par 05 ; couverture : dossier-admin › « ajouter une chambre : … d'un autre tenant… → refus », extras-rooms, public/availability |
| extras | limite : prix 0 accepté | Fusionné dans extras › « créer, modifier (puis prix 0 → « Gratuit »)… » |
| extras | aucun Extra coché : flux inchangé, aucune ligne | Fusionné dans extras › « création : Extra coché… » (un 2ᵉ Extra non coché, devis hébergement seul, absent des lignes) ; fees-tax › « admin décoche le ménage → aucune ligne » |
| extras | quantité forgée (99, 0, abc) | unit/extras › « choix retenu : … borné… » et « lits non renseignés → capacité… » ; bornage serveur : extras › « saisie manuelle : 2 paniers sur 3 … nombre forgé (50) ramené à 3 » |
| fees-tax | limite : Fee à 0 € accepté | Fusionné dans fees-tax › « créer (restreint à une chambre), modifier (puis 0 € → « Gratuit »)… » |
| fees-tax | mode off : aucun champ enfants, aucune ligne | Champ enfants absent ajouté à fees-tax › « admin décoche le ménage → total sans, aucune ligne » (taxe off) ; unit/tourist-tax › « désactivée → aucune ligne » ; public/fees-tax › « ni Fee ni taxe : … aucun champ enfants » |
| fees-tax | que des enfants → taxe à 0 € | unit/tourist-tax › « que des enfants → 0 €, ligne gardée » ; public/fees-tax › « que des enfants → taxe 0 € » |
| dashboard | les chiffres du mois… ; plus de cartes raccourcis… | Fusionnés dans dashboard › « titre et KPIs ; chiffres du mois… ; plus de cartes raccourcis… » (lecture seule, mêmes données) |
| dashboard | « Aujourd'hui » signale le séjour non confirmé… | Fusionné dans dashboard › « « Aujourd'hui » nomme les arrivées et départs… ; signale le non confirmé et permet d'appeler » |
| polish | date du jour : majuscule au jour… | Cosmétique (format de texte) ; le titre « Bonjour » reste dans dashboard › « titre et KPIs… » |
| polish | calendrier : « Synchroniser » action principale | Cosmétique (compare des `backgroundColor`) |
| favicon | l'admin porte l'icône DirectLoc | Fusionné dans favicon › « sans icône : … ; l'admin porte l'icône DirectLoc… » ; la vérification de couleur du logo (`rect[fill="#c41f27"]`) est retirée (cosmétique) |
| favicon | message d'erreur affiché dans l'admin | Fusionné dans favicon › « refus : SVG, fichier illisible, trop lourd → message (aussi affiché dans l'admin)… » |
| cron-booking-emails | sans Authorization ; mauvais secret | Fusionnés en « endpoint sans Authorization ou avec un mauvais secret → 401 » (401 strict gardé) |
| email-reminder | la liste des variables est affichée | Texte d'aide statique ; remplacement des variables : unit/email-template et email-reminder › « J-7 : … variables remplacées et échappées » |

### Ajouts (renforcement)

- admin-errors › « réservation et chambre du rival (vrais ids) → 404, rien ne fuit » : id de la réservation « Client Rival Secret » lu en base, `ctx.rivalRoomId`, 404 « Introuvable » et aucun nom du rival affiché. Test à part plutôt que dans la boucle : l'id change à chaque global-setup et ne peut pas entrer dans un titre de test.
- parametres › « XSS dans le nom de source iCal est échappé, aucun dialog » : écouteur `dialog` posé avant toute action, drapeau vérifié, rechargement, aucun `<script>`, nettoyage en `finally`.

### Gardés contre le plan (1)

| Test | Raison |
|---|---|
| rules-pricing › « l'API /api/pricing … applique la règle fixe » (fusionné avec « sans règle ») | Le plan voulait le supprimer plutôt que le corriger, mais 05 l'a corrigé entre-temps : il est devenu le seul test qui vérifie `totalPrice`, `min/maxPricePerNight` et `appliedRule` d'une règle saisonnière fixe. rules-pricing finit donc à 6 tests au lieu de 5. |

Aucun dernier test d'erreur, de 404, d'XSS, d'accès sans session ou d'isolation n'a été retiré : chacun est nommé dans la table ci-dessus.
