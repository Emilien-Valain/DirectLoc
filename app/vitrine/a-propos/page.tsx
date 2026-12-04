import type { Metadata } from "next";
import { ArticleShell } from "../ArticleShell";
import { AUTHOR, OPEN_GRAPH } from "../site";

const TITLE = "À propos";
const UPDATED = "2026-12-05";

export const metadata: Metadata = {
  title: "À propos — DirectLoc",
  description: "DirectLoc est développé par Emilien Valain, ingénieur logiciel aux Herbiers (Vendée) : un site de réservation en direct, sans commission.",
  alternates: { canonical: "/a-propos" },
  openGraph: { ...OPEN_GRAPH, title: "À propos — DirectLoc", url: "/a-propos" },
};

export default function APropos() {
  return (
    <ArticleShell path="/a-propos" title={TITLE} updated={UPDATED} pageLd={{ "@type": "AboutPage", name: "À propos de DirectLoc", dateModified: UPDATED }}>
      <p className="alm-article-lede">Je suis Emilien Valain, développeur aux Herbiers.</p>
      <p>
        Après mes études d&apos;ingénieur (Audencia et ESEO), j&apos;ai construit le site que je voulais pour{" "}
        <a href="https://appart-alma.fr/">Appart Alma</a> : les réservations en direct, les calendriers Airbnb et Booking
        synchronisés, le paiement en ligne.
      </p>
      <p>
        DirectLoc, c&apos;est ce même outil, ouvert aux autres gîtes et chambres d&apos;hôtes. Pas de commission : un abonnement
        fixe, résiliable chaque mois.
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
