import type { Metadata } from "next";
import Link from "next/link";
import { ArticleShell } from "../ArticleShell";
import { CALENDRIERS, OPEN_GRAPH } from "../site";

const { path, title, updated } = CALENDRIERS;
const airbnb = "https://www.airbnb.fr/help/article/99";
const booking = "https://partner.booking.com/fr/aide/tarifs-disponibilites/calendrier-extranet/suivez-ces-%C3%A9tapes-pour-synchroniser-vos-calendriers";

export const metadata: Metadata = {
  title: "Synchroniser les calendriers Airbnb et Booking avec iCal | DirectLoc",
  description: "Reliez les calendriers dans les deux sens, puis vérifiez les nuits bloquées et leur réouverture après annulation. Exemple avec deux gîtes et un site en direct.",
  alternates: { canonical: path },
  openGraph: { ...OPEN_GRAPH, type: "article", title, url: path },
};

export default function GuideCalendriers() {
  return (
    <ArticleShell path={path} title={title} updated={updated}
      pageLd={{ "@type": "Article", headline: title, dateModified: updated, inLanguage: "fr-FR", citation: [airbnb, booking] }}>
      <p className="alm-article-lede">
        Pour chaque logement, importez le lien iCal d’Airbnb dans Booking.com, puis celui de Booking.com dans Airbnb.
        Un seul lien ne couvre qu’un sens. Vérifiez ensuite qu’une nuit réservée sur un site apparaît bien
        indisponible sur l’autre. La mise à jour prend du temps.
      </p>
      <h2>Où trouver les deux liens ?</h2>
      <p>
        <strong>Sur Airbnb</strong>, ouvrez le calendrier de l’annonce, puis les disponibilités.
        Dans « Associer des calendriers », choisissez la connexion à un autre site.
        Copiez le lien d’export qui se termine par <code>.ics</code>.
        Gardez-le privé. Toute personne qui le possède peut consulter les dates du calendrier.
      </p>
      <p>
        <strong>Sur Booking.com</strong>, ouvrez l’extranet du même logement et cherchez la synchronisation
        des calendriers dans la rubrique des tarifs et disponibilités. Si cette option est proposée,
        importez le lien Airbnb et donnez-lui un nom précis, par exemple « Airbnb · Gîte du jardin ».
        Copiez ensuite le lien d’export de Booking.com et collez-le dans Airbnb pour terminer l’association.
      </p>
      <p>
        Si votre écran diffère, consultez les instructions
        d’<a href={airbnb}>Airbnb pour associer un calendrier</a> et
        de <a href={booking}>Booking.com pour synchroniser les calendriers</a>.
        Si vous utilisez déjà un gestionnaire de canaux, vérifiez les connexions existantes avant d’en ajouter.
      </p>
      <h2>Le test à faire avec deux gîtes</h2>
      <p>
        Prenez une réservation existante au gîte du jardin, du vendredi au dimanche.
        Le gîte de la cour est libre ce week-end. Après actualisation, comparez les calendriers
        et les disponibilités affichées aux voyageurs.
      </p>
      <ul>
        <li><strong>Vendredi et samedi</strong> doivent être occupés au jardin sur les deux plateformes.</li>
        <li><strong>Dimanche</strong> est le jour du départ. Le séjour seul ne bloque pas la nuit du dimanche. Vérifiez aussi vos règles de préparation.</li>
        <li><strong>Dans la cour</strong>, les deux nuits doivent rester libres. Si elles se ferment aussi, contrôlez le logement associé à chaque lien.</li>
      </ul>
      <p>
        Refaites le contrôle avec un séjour provenant de l’autre plateforme.
        Lors de la prochaine annulation, vérifiez aussi la réouverture des nuits.
        Si elles restent indisponibles, cherchez un blocage manuel ou une autre réservation avant de les rouvrir.
      </p>
      <h2>Un voyageur vous appelle avant la mise à jour</h2>
      <p>
        Airbnb indique dans <a href={airbnb}>son aide sur les délais de synchronisation</a> qu’il relève les
        calendriers externes toutes les trois heures. Chaque site a son propre rythme.
        Avant de promettre les dates, consultez les réservations à la source, actualisez les calendriers
        et vérifiez l’heure du dernier import. Une fermeture manuelle ne se propage pas toujours comme une réservation.
      </p>
      <h2>Et si vous prenez aussi des réservations en direct ?</h2>
      <p>
        Dans DirectLoc, ajoutez les liens des deux annonces au logement correspondant. Copiez son « Lien d’export »
        dans chaque plateforme pour y signaler les séjours pris en direct. Contrôlez les dates après le premier
        import. Le tableau de bord signale les chevauchements détectés.
      </p>
      <p>
        Avec iCal, vous gérez encore les tarifs sur chaque plateforme. Si vous devez modifier tous les prix depuis
        un seul écran, étudiez un gestionnaire de canaux connecté aux plateformes.
        Pour les demandes par téléphone, voyez comment <Link href="/reservation-directe-gite">passer de la demande de dates au règlement du séjour</Link>.
      </p>
    </ArticleShell>
  );
}
