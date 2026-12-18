import Link from "next/link";
import type { Metadata } from "next";
import { ArticleShell } from "../ArticleShell";
import { ABOUT, AUTHOR, CALENDRIERS, OPEN_GRAPH } from "../site";

const TITLE = "À propos de DirectLoc";
const UPDATED = ABOUT.updated;

export const metadata: Metadata = {
  title: "À propos — DirectLoc",
  description: "DirectLoc est développé par Emilien Valain, ingénieur logiciel aux Herbiers (Vendée) : un site de réservation en direct, sans commission.",
  alternates: { canonical: "/a-propos" },
  openGraph: { ...OPEN_GRAPH, title: "À propos — DirectLoc", url: "/a-propos" },
};

export default function APropos() {
  return (
    <ArticleShell path="/a-propos" title={TITLE} updated={UPDATED} pageLd={{ "@type": "AboutPage", name: "À propos de DirectLoc", dateModified: UPDATED }}>
      <p className="alm-article-lede">DirectLoc (directloc.app) est un site de réservation directe pour les propriétaires de gîtes et de chambres d’hôtes. Je suis Emilien Valain, son développeur, installé aux Herbiers en Vendée.</p>
      <p>
        Après mes études d&apos;ingénieur (Audencia et ESEO), j&apos;ai construit le site que je voulais pour{" "}
        <a href="https://appart-alma.fr/">Appart Alma</a> : les réservations en direct, les calendriers Airbnb et Booking
        synchronisés, le paiement en ligne.
      </p>
      <p>
        J’installe le site avec vous sur votre domaine. Vos voyageurs peuvent consulter les disponibilités et réserver.
        DirectLoc ne prélève aucune commission sur les séjours. L’abonnement mensuel, résiliable chaque mois,
        démarre à <Link href="/#tarifs">39 € pour un logement</Link>. Les frais de paiement par carte restent à votre charge.
      </p>
      <p>
        DirectLoc <Link href={CALENDRIERS.path}>synchronise les dates par iCal</Link> à intervalles réguliers.
        Vous réglez les prix sur chaque plateforme. Si vous cherchez un outil qui y publie vos tarifs en temps réel,
        DirectLoc ne couvre pas ce besoin.
      </p>
      <p>
        Le code est <a href="https://github.com/Emilien-Valain/DirectLoc">public sur GitHub</a>. Vous pouvez le lire, et chaque
        version passe sous licence libre (AGPL) quatre ans après sa sortie.
      </p>
      <p>Une question ? Laissez votre numéro, c&apos;est moi qui rappelle.</p>
      <h2>Ailleurs</h2>
      <ul>
        {AUTHOR.sameAs.map((url) => <li key={url}><a href={url} rel="me">{url.replace(/^https:\/\/(www\.)?/, "")}</a></li>)}
      </ul>
    </ArticleShell>
  );
}
