import Link from "next/link";
import { DirectLocMark } from "@/components/brand/DirectLocMark";
import JsonLd from "@/components/public/JsonLd";
import { CallbackForm } from "./CallbackForm";
import { AUTHOR, GUIDES, vitrineGraph, vitrineOrigin } from "./site";

type Props = {
  path: (typeof GUIDES)[number]["path"];
  title: string;
  /** Date de mise à jour affichée, ISO (AAAA-MM-JJ). */
  updated: string;
  /** Données structurées propres à la page, ajoutées au graphe commun. */
  pageLd?: Record<string, unknown>;
  children: React.ReactNode;
};

const fr = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Cadre des pages éditoriales de la vitrine : signature, liens croisés, formulaire de rappel. */
export async function ArticleShell({ path, title, updated, pageLd, children }: Props) {
  const origin = await vitrineOrigin();
  const graph = vitrineGraph(origin);
  const others = GUIDES.filter((g) => g.path !== path);
  return (
    <>
      <JsonLd data={pageLd ? { ...graph, "@graph": [...graph["@graph"], { ...pageLd, url: `${origin}${path}`, author: { "@id": `${origin}/a-propos#emilien` }, publisher: { "@id": `${origin}/#organization` } }] } : graph} />
      <header className="alm-legal-head">
        <Link href="/" className="alm-mark"><DirectLocMark size={44} onDark decorative />Direct<span>Loc</span></Link>
      </header>
      <main className="alm-sheet alm-legal alm-article">
        <h1>{title}</h1>
        <p className="alm-legal-date">
          Par <Link href="/a-propos">{AUTHOR.name}</Link> · mis à jour le <time dateTime={updated}>{fr(updated)}</time>
        </p>
        {children}
        {others.length > 0 && (
          <nav className="alm-article-more" aria-label="À lire aussi">
            <h2>À lire aussi</h2>
            <ul>{others.map((g) => <li key={g.path}><Link href={g.path}>{g.title}</Link></li>)}</ul>
          </nav>
        )}
      </main>
      <footer className="alm-back">
        <div className="alm-back-copy">
          <h2>Et pour votre hébergement ?</h2>
          <p>Prenez une demande récente, sans les coordonnées du voyageur. En 15 minutes avec Émilien, refaites le parcours des dates au paiement et repérez les étapes que vous aimeriez simplifier.</p>
          <p className="alm-links">
            <a href="/site-demo" className="alm-try" data-cta="site_demo" data-placement="article">Voir le site de réservation de démonstration</a>
            <Link href="/" className="alm-try">Retour à l&apos;accueil</Link>
          </p>
        </div>
        <div id="rappel-bas" tabIndex={-1}><CallbackForm id="cb-article" title="Émilien vous rappelle" /></div>
        <nav className="alm-foot-legal" aria-label="Informations légales">
          <a href="/mentions-legales">Mentions légales</a>
          <a href="/confidentialite">Politique de confidentialité</a>
        </nav>
      </footer>
    </>
  );
}
