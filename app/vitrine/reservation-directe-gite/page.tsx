import type { Metadata } from "next";
import Link from "next/link";
import { ArticleShell } from "../ArticleShell";
import { CALENDRIERS, COMMISSION, GITE, OPEN_GRAPH } from "../site";

const { title, path, updated } = GITE;

export const metadata: Metadata = {
  title: "Réservation directe pour un gîte en Vendée | Guide DirectLoc",
  description: "Du premier appel au règlement, vérifiez les dates, le prix du séjour et le calendrier. Exemple pour deux gîtes avec un calcul du seuil de rentabilité.",
  alternates: { canonical: path },
  openGraph: { ...OPEN_GRAPH, type: "article", title, url: path },
};

export default function GuideGite() {
  return (
    <ArticleShell path={path} title={title} updated={updated}
      pageLd={{ "@type": "Article", headline: title, dateModified: updated }}>
      <p className="alm-article-lede">Pour prendre une réservation en direct, vérifiez les dates du gîte, communiquez le prix complet et les conditions, puis confirmez le séjour par écrit et bloquez les nuits sur vos autres calendriers. Sur votre site, testez ce parcours depuis un téléphone.</p>
      <h2>Une famille vient au Puy du Fou pour deux nuits</h2>
      <p>Pour deux adultes et deux enfants, indiquez quels lits sont dans une chambre fermée, si le linge est fourni et comment se passe une arrivée tardive. Si la famille vient avec des grands-parents, montrez les logements disponibles aux mêmes dates.</p>
      <p>À Saint-Laurent-sur-Sèvre, notre résidence <a href="https://appart-alma.fr/chambres">Appart Alma présente ses studios et appartements</a> avec leur capacité et leur étage. Comparez les couchages avant de choisir vos dates.</p>
      <h2>Garder le téléphone pour les demandes particulières</h2>
      <p>Si vous préférez convenir des détails avec la famille, récapitulez par écrit les dates, le logement, les prestations incluses, le prix et les conditions d’annulation.</p>
      <h3>Comment envoyer le lien de paiement après l’appel ?</h3>
      <p>
        Dans DirectLoc, une fois Stripe connecté, ouvrez le dossier du séjour. Sous « Paiement en ligne »,
        choisissez « Envoyer le lien de paiement » pour l’envoyer par e-mail ou « Copier le lien » pour le joindre
        à un SMS. La mention « Lien envoyé » indique que le règlement reste à vérifier.
        Consultez le dossier avant de relancer la famille.
      </p>
      <p>
        Pour savoir si ce parcours vous aide, reprenez vos dernières demandes reçues par téléphone.
        Combien d’échanges ont été nécessaires pour confirmer les dates ? Combien pour retrouver le paiement ?
        Comparez ces deux chiffres après un mois d’utilisation.
      </p>
      <p>Si vous conservez des annonces sur plusieurs plateformes, <Link href={CALENDRIERS.path}>synchronisez les calendriers Airbnb et Booking dans les deux sens</Link>. Les calendriers iCal se mettent à jour à intervalles variables. Contrôlez les disponibilités avant de confirmer une demande de dernière minute.</p>
      <h2>Pour deux gîtes, combien de séjours couvrent le site ?</h2>
      <p>Avec un abonnement Petit à 69 € par mois, le coût annuel est de 828 €. Prenons un séjour de 250 € qui aurait été vendu sur une plateforme. Avec 15 % de commission évitée et 2 % de frais supplémentaires, il reste 32,50 € avant remise éventuelle. Il faut donc 26 séjours comparables pour couvrir cet abonnement. <Link href={`${COMMISSION.path}#simulateur`}>Refaites le calcul avec votre commission et vos frais</Link>.</p>
      <p>Pour un habitué qui réservait déjà par téléphone, l’économie de commission est nulle. Mesurez plutôt le nombre d’échanges et le temps de suivi du paiement. Essayez le <Link href="/site-demo">parcours de réservation côté voyageur</Link> avec vos propres critères.</p>
    </ArticleShell>
  );
}
