import type { Metadata } from "next";
import Link from "next/link";
import { ArticleShell } from "../ArticleShell";
import { Bareme } from "../Bareme";
import { OPEN_GRAPH } from "../site";

const TITLE = "Commission Airbnb 2026 : combien paie vraiment un propriétaire ?";
const UPDATED = "2026-12-05";
// Pages officielles lues le 4 décembre 2026.
const AIRBNB_FEES = "https://www.airbnb.fr/help/article/1857";
const BOOKING_FEES = "https://partner.booking.com/fr/aide/commission-factures-et-taxes/factures/comprendre-votre-commission";

export const metadata: Metadata = {
  title: `${TITLE} — DirectLoc`,
  description:
    "Airbnb prélève 15,5 % de chaque séjour à la plupart des hôtes en 2026 (frais uniques). Exemple chiffré, frais voyageur, Booking, et simulateur pour votre gîte.",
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
        En 2026, Airbnb prélève <strong>15,5 % du prix de chaque séjour</strong> à la plupart des hôtes : ce sont les « frais
        uniques », déduits de votre versement. Sur un séjour de 666 €, l&apos;hôte reçoit 562,77 € et Airbnb garde
        103,23 €. L&apos;ancien modèle, 3 % pour l&apos;hôte et 14,1 à 16,5 % pour le voyageur, est en train de disparaître.
      </p>

      <h2>Ce que prend Airbnb en 2026</h2>
      <p>
        Airbnb a deux structures de frais pour les logements. Selon <a href={AIRBNB_FEES}>sa page d&apos;aide officielle</a>,
        tous les hôtes passent progressivement aux frais uniques, et ce passage est définitif pour votre compte.
      </p>
      <table className="alm-article-table">
        <caption>Les deux modèles de frais Airbnb pour les logements</caption>
        <thead><tr><th scope="col">Modèle</th><th scope="col">Payé par l&apos;hôte</th><th scope="col">Payé par le voyageur</th></tr></thead>
        <tbody>
          <tr><th scope="row">Frais uniques (le cas général)</th><td>15,5 % pour la plupart des hôtes (14 à 16 % pour les autres)</td><td>0 %</td></tr>
          <tr><th scope="row">Frais partagés (en voie de suppression)</th><td>3 %</td><td>14,1 à 16,5 %</td></tr>
        </tbody>
      </table>
      <p>
        Les frais uniques sont aussi obligatoires pour les hôtes qui passent par un logiciel de gestion connecté à Airbnb.
        Le pourcentage s&apos;applique au prix des nuits et aux frais que vous facturez (ménage, par exemple), hors taxes.
        La TVA est comprise dans les frais affichés.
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
        Entrez le prix moyen de vos séjours et la commission de votre plateforme (15,5 % pour Airbnb). Le simulateur montre ce
        que chaque séjour réservé en direct vous laisse, et combien il en faut pour payer un site DirectLoc.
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
        <li><strong>Des calendriers synchronisés</strong> : les dates prises sur Airbnb et Booking sont importées par iCal, pour ne pas louer deux fois les mêmes nuits.</li>
        <li><strong>Le paiement en ligne</strong>, avec un acompte à la réservation si vous le souhaitez.</li>
        <li><strong>Vos conditions</strong> : annulation, arrivée, règlement intérieur, affichés avant le paiement.</li>
      </ul>
      <p>
        C&apos;est ce que fait <Link href="/">DirectLoc</Link> : un site de réservation à votre nom, sans commission, à partir de
        39 € par mois. Les frais de carte bancaire (Stripe) s&apos;appliquent sur chaque paiement.
      </p>

      <h2>Questions fréquentes</h2>
      <h3>Combien Airbnb prend-il de commission ?</h3>
      <p>15,5 % du prix du séjour pour la plupart des hôtes, avec les frais uniques. Avec l&apos;ancien modèle partagé : 3 % pour l&apos;hôte, et 14,1 à 16,5 % payés par le voyageur.</p>
      <h3>Qui paie les frais Airbnb, l&apos;hôte ou le voyageur ?</h3>
      <p>Avec les frais uniques, l&apos;hôte paie tout. Avec les frais partagés, les deux paient. Les frais partagés sont progressivement supprimés.</p>
      <h3>Peut-on éviter les frais de service Airbnb ?</h3>
      <p>Pas sur Airbnb. Sur une réservation faite en direct, sur votre propre site, il n&apos;y a ni frais Airbnb ni frais voyageur. Il reste seulement les frais de carte bancaire.</p>
    </ArticleShell>
  );
}
