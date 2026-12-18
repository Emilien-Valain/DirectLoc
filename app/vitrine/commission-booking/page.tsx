import type { Metadata } from "next";
import Link from "next/link";
import { ArticleShell } from "../ArticleShell";
import { Bareme } from "../Bareme";
import { BOOKING, CALENDRIERS, COMMISSION, GITE, OPEN_GRAPH } from "../site";

const { title: TITLE, updated: UPDATED } = BOOKING;
const BOOKING_FEES = "https://partner.booking.com/fr/aide/commission-factures-et-taxes/factures/comprendre-votre-commission";
const BOOKING_GENIUS = "https://partner.booking.com/fr/aide/d%C3%A9veloppement-de-votre-activit%C3%A9/outils-programmes/comprendre-le-programme-marketing-genius";
const BOOKING_PAYMENTS = "https://partner.booking.com/en-gb/help/policies-payments/payment-products/how-much-payments-bookingcom-costs";
const STRIPE_PRICING = "https://stripe.com/fr/pricing";
const TOPLOC = "https://toploc.com/blog/hotes/commissions-airbnb";

export const metadata: Metadata = {
  title: "Commission Booking 2026 : frais réels pour un gîte — DirectLoc",
  description:
    "Taux de commission Booking, base de calcul, Genius et taxe de séjour. Comparez votre net avec une réservation en direct, frais de carte compris.",
  alternates: { canonical: BOOKING.path },
  openGraph: { ...OPEN_GRAPH, type: "article", title: TITLE, url: BOOKING.path },
};

export default function CommissionBooking() {
  return (
    <ArticleShell
      path={BOOKING.path}
      title={TITLE}
      updated={UPDATED}
      pageLd={{
        "@type": "Article",
        headline: TITLE,
        dateModified: UPDATED,
        inLanguage: "fr-FR",
        citation: [BOOKING_FEES, BOOKING_GENIUS, BOOKING_PAYMENTS, STRIPE_PRICING, TOPLOC],
      }}
    >
      <p className="alm-article-lede">
        Booking ne publie pas de taux : le vôtre est inscrit dans votre contrat. Les hébergeurs indiquent <strong>15 à 18 % de commission</strong>,
        avant les programmes payants. Sur un séjour de 666 € à 18 %, Booking garde 119,88 € et il vous reste 546,12 €.
        Le même séjour réservé en direct vous laisse 655,76 € après frais de carte. <a href="#simulateur">Faites le calcul avec votre taux</a>.
      </p>

      <h2>Où trouver votre taux de commission Booking ?</h2>
      <p>
        Dans l’extranet Booking, ouvrez l’onglet Comptabilité, puis les relevés de réservations : chaque réservation y affiche sa commission.
        Divisez ce montant par le prix de la réservation, puis multipliez par 100. Selon <a href={BOOKING_FEES}>l’aide Booking aux partenaires</a>,
        un taux plus élevé que celui de votre contrat vient d’un programme marketing (Partenaire Préféré ou Accélérateur de visibilité).
      </p>

      <h2>Sur quoi la commission est-elle calculée ?</h2>
      <table className="alm-article-table">
        <caption>Ce que Booking commissionne, d’après son aide aux partenaires</caption>
        <thead><tr><th scope="col">Élément du séjour</th><th scope="col">Commissionné ?</th></tr></thead>
        <tbody>
          <tr><th scope="row">Nuits</th><td>Oui</td></tr>
          <tr><th scope="row">Ménage et frais de service inclus dans le prix</th><td>Oui</td></tr>
          <tr><th scope="row">TVA</th><td>Oui dans la plupart des pays, selon la loi locale</td></tr>
          <tr><th scope="row">Taxe de séjour</th><td>Non</td></tr>
          <tr><th scope="row">Réservation non remboursable annulée</th><td>Oui, même sans séjour</td></tr>
        </tbody>
      </table>
      <p>
        La commission est facturée une fois par mois, pour les départs du mois précédent. Un client parti le 1<sup>er</sup> février
        apparaît sur la facture de mars.
      </p>

      <h3>Exemple : un séjour de trois nuits à 666 €</h3>
      <table className="alm-article-table">
        <caption>Ce qu’il vous reste sur un séjour de 666 € (nuits et ménage)</caption>
        <thead><tr><th scope="col"></th><th scope="col">Booking à 18 %</th><th scope="col">Booking à 18 % + Genius</th><th scope="col">En direct</th></tr></thead>
        <tbody>
          <tr><th scope="row">Le voyageur paie</th><td>666,00 €</td><td>599,40 €</td><td>666,00 €</td></tr>
          <tr><th scope="row">Commission ou frais</th><td>119,88 €</td><td>107,89 €</td><td>10,24 € (carte)</td></tr>
          <tr><th scope="row">Il vous reste</th><td>546,12 €</td><td>491,51 €</td><td><strong>655,76 €</strong></td></tr>
        </tbody>
      </table>
      <p className="alm-source">
        666 € : panier moyen d’un meublé en Vendée Bocage (Open System, 2024). 18 % : haut de la fourchette relevée par{" "}
        <a href={TOPLOC}>Toploc (2026)</a>. Genius : remise de 10 % payée par l’hôte. Carte en direct : 1,5 % + 0,25 €,{" "}
        <a href={STRIPE_PRICING}>tarif Stripe</a> des cartes standard de l’Espace économique européen (2,8 % + 0,25 € pour une carte premium).
        Calcul avant taxe de séjour, sans les frais de Payments by Booking.
      </p>

      <h2>Genius, Partenaire Préféré : ce que coûtent les programmes</h2>
      <ul>
        <li>
          <strong>Genius</strong> : en rejoignant le programme, une <a href={BOOKING_GENIUS}>remise de 10 %</a> s’applique à votre logement
          le plus réservé. Booking précise que cette remise est financée par vous. Elle se cumule avec d’autres promotions (jusqu’à trois).
        </li>
        <li>
          <strong>Partenaire Préféré et Accélérateur de visibilité</strong> : un pourcentage s’ajoute à votre commission de base.
          Booking ne le chiffre pas publiquement ; il figure sur vos relevés.
        </li>
        <li>
          <strong>Payments by Booking</strong> : si Booking encaisse vos clients et vous paie par virement, des{" "}
          <a href={BOOKING_PAYMENTS}>frais de service de paiement</a> s’ajoutent, en pourcentage de chaque séjour terminé. Le taux dépend du pays.
        </li>
      </ul>

      <h2>Ce que disent les guides, et ce qui n’est pas vérifiable</h2>
      <p>Les guides en ligne se contredisent. Seule la colonne de gauche vient de Booking.</p>
      <table className="alm-article-table">
        <caption>Booking face aux guides d’éditeurs de logiciels (décembre 2026)</caption>
        <thead><tr><th scope="col">Sujet</th><th scope="col">Booking</th><th scope="col">Guides en ligne</th></tr></thead>
        <tbody>
          <tr><th scope="row">Taux en France</th><td>Selon votre contrat</td><td>De « environ 15 % » à « 15 à 20 % »</td></tr>
          <tr><th scope="row">Coût de Genius</th><td>Remise de 10 % à votre charge</td><td>Sans commission en plus, ou +2 à +5 points selon les guides</td></tr>
          <tr><th scope="row">Frais de paiement</th><td>En plus, selon le pays</td><td>« Inclus » ou « en plus »</td></tr>
          <tr><th scope="row">TVA sur la commission</th><td>Selon la loi locale</td><td>« 20 % » ou « généralement pas incluse »</td></tr>
        </tbody>
      </table>
      <p>Le chiffre qui compte est celui de vos relevés.</p>

      <h2 id="simulateur">Calculez ce que la commission vous coûte</h2>
      <p>
        Sur un séjour à 666 €, avec 18 % de commission évitée, 2 % de frais de paiement supplémentaires et aucune remise, il reste 106,56 € pour couvrir l’abonnement.
        Remplacez ces hypothèses par vos montants.
      </p>
      <Bareme defaultRate="18" />

      <h2>Booking pour être vu, le direct pour ceux qui vous connaissent</h2>
      <p>
        Booking amène des voyageurs qui ne vous connaissent pas : le garder reste raisonnable. Les habitués, le bouche-à-oreille et ceux qui
        cherchent votre nom peuvent réserver sur votre propre site, sans commission. <Link href={CALENDRIERS.path}>Synchronisez vos calendriers
        Booking et Airbnb</Link> pour éviter les doubles réservations, et voyez <Link href={GITE.path}>comment confirmer une réservation en direct</Link>.
      </p>
      <p>
        C’est ce que fait <Link href="/">DirectLoc</Link> : un site de réservation à votre nom, sans commission, à partir de 39 € par mois.
        Les frais de carte bancaire (Stripe) s’appliquent sur chaque paiement. Côté Airbnb, voyez <Link href={COMMISSION.path}>la commission Airbnb en 2026</Link>.
      </p>

      <h2>Questions fréquentes</h2>
      <h3>Combien Booking prend-il de commission ?</h3>
      <p>Le taux est fixé dans votre contrat. Les hébergeurs indiquent 15 à 18 %, plus les programmes Partenaire Préféré ou Accélérateur de visibilité si vous y participez.</p>
      <h3>La taxe de séjour est-elle commissionnée par Booking ?</h3>
      <p>Non. Booking ne prend pas de commission sur la taxe de séjour. Le ménage inclus dans le prix, lui, est commissionné.</p>
      <h3>Peut-on éviter la commission Booking ?</h3>
      <p>Pas sur Booking. Sur une réservation faite sur votre propre site, il n’y a pas de commission : il reste les frais de carte bancaire.</p>
    </ArticleShell>
  );
}
