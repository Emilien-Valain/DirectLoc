# PRD — Factures voyageurs

Source : grill du 2026-12-06.

## Problème
DirectLoc ne produit ni facture ni reçu. Le voyageur reçoit l'email « Réservation confirmée » (récapitulatif, sans mentions légales) et, seulement si l'hôtelier l'a activé dans son tableau de bord Stripe, un reçu Stripe. L'admin peut télécharger un PDF de *confirmation* (`lib/reservation-pdf.ts`), non numéroté. Quand un voyageur demande une facture (note obligatoire en hébergement au-delà de 25 € TTC, notes de frais des voyageurs pro), l'hôtelier la fait à la main dans un autre outil.

## Décisions
### Principe
- Facture émise **au nom de l'hôtelier** (le vendeur) ; DirectLoc n'est que l'outil, jamais l'émetteur.
- **Vraie facture** : numérotation continue sans trou, mentions obligatoires, instantané figé.
- Périmètre : **toutes les réservations directes** (payées en ligne, sur place, saisies par l'admin). Jamais Airbnb / Booking (elles facturent elles-mêmes).
- **Une facture par Dossier** (ADR-0012), une section par chambre ; les chambres annulées avant émission n'y figurent pas.

### Données
- Vendeur : Paramètres → Infos légales reste la source de vérité. Ajouts : adresse du siège, régime de TVA (`franchise` / `assujetti`), n° TVA intracommunautaire (requis si assujetti). Pré-remplissage depuis Stripe (Accounts v2, `dashboard: full`) seulement si un appel de test montre que l'identité est lisible ; le n° TVA n'est jamais renvoyé par Stripe.
- Infos manquantes → **aucune facture émise** + carte tableau de bord « Complétez vos infos de facturation ».
- Acheteur : nom du voyageur par défaut ; case facultative « Facture au nom d'une société » au formulaire de réservation (raison sociale, adresse, n° TVA intracom), modifiable par l'admin tant que non émise.
- TVA :
  - franchise → mention « TVA non applicable, art. 293 B du CGI » ;
  - assujetti → taux **par ligne** (hébergement, chaque Extra, chaque Fee ; 10 % par défaut, modifiable, ex. parking 20 %), totaux HT / TVA / TTC **par taux**.
  - Taxe de séjour : ligne à part, hors champ TVA.

### Cycle de vie
- Émission **au départ** : cron `/api/cron/booking-emails` (10 h, départ = hier), PDF **joint à l'email de remerciement** (`sendPostStayThankYou`). Raison : extras, modifications, annulations partielles possibles jusqu'au départ.
- Émise même si le solde n'est pas encaissé ; mention « Acquittée le … » seulement si tout est payé.
- Voyageur sans email → émise quand même, disponible sur la fiche admin seulement.
- Admin : « Émettre maintenant » (voyageur pro pressé) émet ET envoie la facture au voyageur par email (case cochée par défaut dans le dialogue de confirmation, décochable ; sans email voyageur : pas de case, téléchargement seul ; démo : aucun email ; échec d'envoi : facture émise + bandeau d'avertissement), « Télécharger », « Renvoyer ». Le cron ne tient pas de marqueur « envoyée » : il joint encore la facture au remerciement (inoffensif).
- **Immuable** une fois émise (ADR-0014) : instantané figé (lignes, montants, taux, identités vendeur/acheteur), PDF toujours rendu depuis l'instantané.
- Correction = **avoir** numéroté (`A-AAAA-NNNN`) qui annule tout ou partie : automatique sur remboursement Stripe postérieur à l'émission (webhook existant), manuel sinon.
- Numérotation : séquence par tenant, `F-AAAA-NNNN`, continue.

### Réglages et compta
- Facturation DirectLoc **désactivable** par tenant (hôtelier qui facture avec son propre logiciel) ; active par défaut dès que les infos légales sont complètes ; réactivation = reprise de la séquence.
- Page admin « Factures » : factures + avoirs, filtre par mois, export CSV, ZIP des PDF du mois.
- Conservation 10 ans, y compris après résiliation du tenant.
- Démo : filigrane « SPÉCIMEN », séquence à part, jamais exportée.

## Hors v1
- Facturation électronique B2B via plateforme agréée et e-reporting B2C (calendrier 2026-2027 à vérifier, notamment pour les micro-entreprises en franchise).
- Reçu au paiement : le reçu Stripe / la confirmation suffisent.

## Issues
1. `01-infos-vendeur-tva` — champs tenant, taux TVA par ligne, carte tableau de bord, interrupteur, sonde Stripe
2. `02-acheteur-societe` — facture au nom d'une société
3. `03-facture-coeur` — table, séquence, instantané, PDF, démo
4. `04-emission-envoi` — cron, pièce jointe, émettre / renvoyer
5. `05-avoirs` — avoirs auto et manuels
6. `06-page-factures` — liste, CSV, ZIP, conservation
