import type { Metadata } from "next";
import Link from "next/link";
import { ArticleShell } from "../ArticleShell";
import { OPEN_GRAPH } from "../site";

const title = "Comment prendre des réservations en direct pour son gîte ?";
const path = "/reservation-directe-gite";
const updated = "2026-12-17";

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
      <p className="alm-article-lede">Commencez par une demande récente. Depuis votre téléphone, essayez de retrouver les dates libres, le prix complet et la façon de confirmer le séjour. Notez le premier renseignement pour lequel vous devez appeler.</p>
      <h2>Une famille vient au Puy du Fou pour deux nuits</h2>
      <p>Pour deux adultes et deux enfants, indiquez quels lits sont dans une chambre fermée, si le linge est fourni et comment se passe une arrivée tardive. Si la famille vient avec des grands-parents, montrez les logements disponibles aux mêmes dates.</p>
      <p>À Saint-Laurent-sur-Sèvre, notre résidence <a href="https://appart-alma.fr/chambres">Appart Alma présente ses studios et appartements</a> avec leur capacité et leur étage. Comparez les couchages avant de choisir vos dates.</p>
      <h2>Garder le téléphone pour les demandes particulières</h2>
      <p>Si vous préférez convenir des détails avec la famille, récapitulez par écrit les dates, le logement, les prestations incluses, le prix et les conditions d’annulation. Vous pouvez ensuite envoyer un lien de paiement. Vérifiez le règlement dans votre tableau de bord.</p>
      <p>Si vous conservez des annonces sur plusieurs plateformes, synchronisez les dates occupées dans les deux sens. Les calendriers iCal se mettent à jour à intervalles variables. Contrôlez les disponibilités avant de confirmer une demande de dernière minute.</p>
      <h2>Pour deux gîtes, combien de séjours couvrent le site ?</h2>
      <p>Avec un abonnement Petit à 69 € par mois, le coût annuel est de 828 €. Prenons un séjour de 250 € qui aurait été vendu sur une plateforme. Avec 15 % de commission évitée et 2 % de frais supplémentaires, il reste 32,50 € avant remise éventuelle. Il faut donc 26 séjours comparables pour couvrir cet abonnement.</p>
      <p>Pour un habitué qui réservait déjà par téléphone, l’économie de commission est nulle. Mesurez plutôt le nombre d’échanges et le temps de suivi du paiement. Essayez le <Link href="/site-demo">parcours de réservation côté voyageur</Link> avec vos propres critères.</p>
    </ArticleShell>
  );
}
