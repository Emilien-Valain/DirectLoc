import type { Metadata } from "next";
import Link from "next/link";
import { ArticleShell } from "../ArticleShell";
import { Bareme } from "../Bareme";
import { CALENDRIERS, COMMISSION, GITE, OPEN_GRAPH } from "../site";

const { title: TITLE, updated: UPDATED } = COMMISSION;
const AIRBNB_FEES = "https://www.airbnb.fr/help/article/1857";
const BOOKING_FEES = "https://partner.booking.com/fr/aide/commission-factures-et-taxes/factures/comprendre-votre-commission";

export const metadata: Metadata = {
  title: `${TITLE} — DirectLoc`,
  description:
    "Frais Airbnb côté hôte en 2026. Retrouvez votre taux sur un versement et calculez le gain par séjour en direct après frais de paiement et remise.",
  alternates: { canonical: "/commission-airbnb" },
  openGraph: { ...OPEN_GRAPH, type: "article", title: TITLE, url: "/commission-airbnb" },
};

export default function CommissionAirbnb() {
  return (
    <ArticleShell
      path="/commission-airbnb"
      title={TITLE}
      updated={UPDATED}
      pageLd={{
        "@type": "Article",
        headline: TITLE,
        dateModified: UPDATED,
        inLanguage: "fr-FR",
        citation: [AIRBNB_FEES, BOOKING_FEES],
      }}
    >
      <p className="alm-article-lede">
        Avec les frais uniques, la plupart des hôtes paient <strong>15,5 % de commission à Airbnb</strong>.
        Pour 666 € de nuits et de ménage, cela représente 103,23 € de frais et 562,77 € pour le propriétaire,
        hors taxes et autres ajustements. <a href="#simulateur">Simulez les frais sur votre séjour</a>.
      </p>

      <h2>Où trouver vos frais Airbnb en tant qu’hôte ?</h2>
      <p>
        Sur ordinateur, ouvrez le menu Airbnb, puis « Revenus ». Retrouvez une transaction passée ou à venir
        avec le code de confirmation. Ouvrez-la et relevez les frais de service Airbnb.
        Divisez ce montant par le prix des nuits et des prestations facturées, ménage compris, hors taxes,
        puis multipliez par 100. Utilisez ce taux dans le simulateur.
      </p>
      <p>
        Selon <a href={AIRBNB_FEES}>l’aide officielle Airbnb</a>, une réservation effectuée avant le passage aux
        frais uniques conserve les frais partagés, même si le séjour a lieu après le changement.
        La date de réservation explique donc pourquoi deux versements du même mois peuvent avoir des taux différents.
      </p>
      <table className="alm-article-table">
        <caption>Les deux modèles de frais Airbnb pour les logements</caption>
        <thead><tr><th scope="col">Modèle</th><th scope="col">Payé par l&apos;hôte</th><th scope="col">Payé par le voyageur</th></tr></thead>
        <tbody>
          <tr><th scope="row">Frais uniques (le cas général)</th><td>15,5 % le plus souvent</td><td>0 %</td></tr>
          <tr><th scope="row">Frais partagés</th><td>3 % le plus souvent</td><td>14,1 à 16,5 %</td></tr>
        </tbody>
      </table>
      <p>
        La TVA, lorsqu’elle s’applique, est incluse dans les frais affichés.
      </p>

      <h3>Exemple : un séjour de trois nuits à 666 €</h3>
      <table className="alm-article-table">
        <caption>Séjour de 666 € (nuits et ménage compris)</caption>
        <thead><tr><th scope="col"></th><th scope="col">Frais uniques</th><th scope="col">Frais partagés</th></tr></thead>
        <tbody>
          <tr><th scope="row">Le voyageur paie</th><td>666,00 €</td><td>759,91 à 775,89 €</td></tr>
          <tr><th scope="row">Airbnb garde sur l&apos;hôte</th><td>103,23 €</td><td>19,98 €</td></tr>
          <tr><th scope="row">L&apos;hôte reçoit</th><td>562,77 €</td><td>646,02 €</td></tr>
        </tbody>
      </table>
      <p className="alm-source">
        666 € : panier moyen d&apos;un meublé en Vendée Bocage (Open System, 2024), le même exemple que sur notre page d&apos;accueil.
        Calcul avant taxe de séjour.
      </p>

      <h2>Et Booking ?</h2>
      <p>
        Booking.com ne publie pas de taux unique. Selon <a href={BOOKING_FEES}>son aide aux partenaires</a>, la commission
        est un pourcentage fixe inscrit dans votre contrat (l&apos;« Accord Hébergement ») et dépend du pays et du type
        d&apos;hébergement. Elle s&apos;applique au montant total de la réservation, frais de ménage compris, après le
        départ du client. La taxe de séjour n&apos;est pas commissionnée.
      </p>
      <p>
        Les programmes « Partenaire Préféré » et « Accélérateur de visibilité » augmentent ce pourcentage. En pratique, les
        hébergeurs indiquent souvent 15 à 18 % (étude Toploc 2026). Sur le séjour de 666 €, cela fait 99,90 à 119,88 €.
      </p>

      <h2 id="simulateur">Calculez ce que la commission vous coûte</h2>
      <p>
        Sur un séjour à 666 €, avec 15,5 % de commission évitée, 2 % de frais de paiement supplémentaires et aucune remise, il reste 89,91 € pour couvrir l’abonnement. Remplacez ces hypothèses par vos montants.
      </p>
      <Bareme defaultRate="15.5" />

      <h2>Les frais du voyageur</h2>
      <p>
        Avec les frais uniques, le voyageur ne paie plus de frais de service : le prix affiché est le prix payé (hors taxe de
        séjour). Avec les frais partagés, le voyageur paie en plus 14,1 à 16,5 % du sous-total. Sur une réservation faite
        en direct, il ne paie aucun de ces frais.
      </p>

      <h2>Réduire la commission : les réservations en direct</h2>
      <p>
        Garder Airbnb et Booking pour être vu reste raisonnable : ils amènent des voyageurs qui ne vous connaissent pas.
        Les voyageurs qui vous connaissent déjà (habitués, bouche-à-oreille, recherche de votre nom, réseaux sociaux)
        peuvent réserver sur votre propre site. Sur chacune de ces réservations, il n&apos;y a pas de commission à payer.
      </p>

      <h2>Ce qu&apos;il faut pour réserver en direct</h2>
      <ul>
        <li><strong>Un site à votre nom</strong>, avec vos photos, vos chambres et vos prix.</li>
        <li><Link href={CALENDRIERS.path}>Des calendriers Airbnb et Booking synchronisés</Link> par iCal, avec un délai entre deux mises à jour.</li>
        <li><strong>Le paiement en ligne</strong>, avec un acompte à la réservation si vous le souhaitez.</li>
        <li><strong>Vos conditions</strong> : annulation, arrivée, règlement intérieur, affichés avant le paiement.</li>
      </ul>
      <p>
        C&apos;est ce que fait <Link href="/">DirectLoc</Link> : un site de réservation à votre nom, sans commission, à partir de
        39 € par mois. Les frais de carte bancaire (Stripe) s&apos;appliquent sur chaque paiement. Découvrez <Link href={GITE.path}>comment confirmer une réservation en direct pour votre gîte</Link>.
      </p>

      <h2>Questions fréquentes</h2>
      <h3>Combien Airbnb prend-il de commission ?</h3>
      <p>15,5 % du prix du séjour pour la plupart des hôtes, avec les frais uniques. Avec l&apos;ancien modèle partagé : 3 % pour l&apos;hôte, et 14,1 à 16,5 % payés par le voyageur.</p>
      <h3>Qui paie les frais Airbnb, l&apos;hôte ou le voyageur ?</h3>
      <p>Avec les frais uniques, l&apos;hôte paie tout. Avec les frais partagés, les deux paient. Vérifiez la date de réservation et le détail du versement.</p>
      <h3>Peut-on éviter les frais de service Airbnb ?</h3>
      <p>Pas sur Airbnb. Sur une réservation faite en direct, sur votre propre site, il n&apos;y a ni frais Airbnb ni frais voyageur. Il reste seulement les frais de carte bancaire.</p>
    </ArticleShell>
  );
}
