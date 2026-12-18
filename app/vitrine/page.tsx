import Link from "next/link";
import Image from "next/image";
import { DirectLocMark } from "@/components/brand/DirectLocMark";
import { CallbackForm } from "./CallbackForm";
import { CalendarFigure } from "./CalendarFigure";
import { Bareme } from "./Bareme";
import type { Metadata } from "next";
import JsonLd from "@/components/public/JsonLd";
import { BOOKING, CALENDRIERS, COMMISSION, GITE, GUIDES, vitrineGraph, vitrineOrigin } from "./site";

export const metadata: Metadata = { alternates: { canonical: "/" } };

// ── Feuille du mois de démonstration (gîte fictif) ───────────────────────────

const YEAR = 2027;
const MONTH = 6; // juillet
const SAINTS = [
  "s. Thierry", "s. Martinien", "s. Thomas", "s. Florent", "s. Antoine", "ste Mariette", "s. Raoul",
  "s. Thibaut", "ste Amandine", "s. Ulrich", "s. Benoît", "s. Olivier", "s. Henri", "Fête nationale",
  "s. Donald", "N.-D. du Carmel", "ste Charlotte", "s. Frédéric", "s. Arsène", "ste Marina", "s. Victor",
  "ste Marie-Madeleine", "ste Brigitte", "ste Christine", "s. Jacques", "ste Anne", "ste Nathalie", "s. Samson",
  "ste Marthe", "ste Juliette", "s. Ignace",
];
const HOLIDAYS = new Set([14]);

type Stay = { from: number; to: number; label: string; direct: boolean };
// `to` = jour de départ : la barre s'arrête ce jour-là.
const STAYS: Stay[] = [
  { from: 1, to: 4, label: "Direct · Famille Morel · 666 € · 0 € de commission", direct: true },
  { from: 5, to: 9, label: "Booking (iCal) · bloqué", direct: false },
  { from: 10, to: 17, label: "Direct · Famille Guérin · 1 380 € · 0 €", direct: true },
  { from: 18, to: 21, label: "Airbnb (iCal) · bloqué", direct: false },
  { from: 23, to: 30, label: "Direct · M. et Mme Rabiller · 0 €", direct: true },
];

const WEEKDAYS = ["Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam.", "Dim."];

function weeks(): (number | null)[][] {
  const first = (new Date(Date.UTC(YEAR, MONTH, 1)).getUTCDay() + 6) % 7; // lundi = 0
  const days = new Date(Date.UTC(YEAR, MONTH + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

function MonthLeaf() {
  return (
    <CalendarFigure>
      <div className="alm-leaf-head">
        <span className="alm-month">Juillet</span>
      </div>
      <div className="alm-weekdays" aria-hidden="true">{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
      {weeks().map((week, w) => {
        const days = week.filter((d): d is number => d !== null);
        const lo = days[0];
        const hi = days[days.length - 1];
        return (
          <div className="alm-week" key={w} style={{ "--i": w } as React.CSSProperties}>
            {week.map((d, i) => (
              <div key={i} className={`alm-day${i === 6 || (d && HOLIDAYS.has(d)) ? " alm-red" : ""}${d ? "" : " alm-empty"}`}
                style={{ gridColumn: i + 1 }}>
                {d && <><b>{d}</b><span>{SAINTS[d - 1]}</span></>}
              </div>
            ))}
            {STAYS.filter((s) => s.from <= hi && s.to >= lo).map((s) => {
              const start = Math.max(s.from, lo);
              const end = Math.min(s.to, hi);
              const col = week.indexOf(start) + 1;
              return (
                <span key={s.from} className={`alm-stay ${s.direct ? "alm-direct" : "alm-ical"}`}
                  style={{ gridColumn: `${col} / ${week.indexOf(end) + 2}` }}>
                  {start === s.from ? s.label : "suite"}
                </span>
              );
            })}
          </div>
        );
      })}
      <figcaption id="alm-leaf-cap">Gîte de la Vergnaie : calendrier de démonstration, établissement et voyageurs fictifs.</figcaption>
      <p className="alm-stamp" aria-hidden="true">113 € de commission évitée<small>Exemple à 666 € × 17 %, hors frais de paiement</small></p>
    </CalendarFigure>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

const FAQ: { q: string; a: string }[] = [
  {
    q: "Je n'ai pas le temps de m'occuper d'un site en plus.",
    a: "On le met en place avec vous : textes, photos, chambres, tarifs, calendriers. Ensuite le site prend les réservations tout seul et vous les retrouvez dans un tableau de bord simple. Un conseiller du coin reste joignable.",
  },
  {
    q: "Booking m'apporte de la visibilité, je ne veux pas le quitter.",
    a: "Vous n'avez rien à quitter. Gardez Booking et Airbnb pour être vu ; votre site capte les voyageurs qui vous connaissent déjà : bouche-à-oreille, habitués, réseaux sociaux, recherche de votre nom. Après connexion, les calendriers échangent les dates prises à chaque actualisation.",
  },
  {
    q: "C'est plus cher qu'elloha ou Amenitiz.",
    a: "Le prix comprend l'installation, un site à votre nom de domaine et le réseau des hébergeurs voisins.",
  },
  {
    q: "Est-ce un channel manager ?",
    a: "Non. DirectLoc synchronise vos calendriers Airbnb et Booking par iCal : les dates prises d'un côté sont bloquées de l'autre. Les tarifs ne sont pas synchronisés, vous les gérez sur chaque plateforme.",
  },
  {
    q: "Je suis déjà sur l'Open System de Vendée Expansion.",
    a: "Les deux peuvent coexister. L'Open System est un moteur mutualisé ; DirectLoc vous donne votre propre site, votre nom de domaine, votre décor et un suivi dédié.",
  },
  {
    q: "Comment les voyageurs paient-ils ?",
    a: "Une fois votre compte Stripe connecté, vos voyageurs peuvent payer par carte sur votre site. Vous recevez les versements sur votre compte bancaire. Les frais de carte s’appliquent.",
  },
];

export default async function VitrinePage() {
  return (
    <>
      <JsonLd data={vitrineGraph(await vitrineOrigin())} />
      <a className="alm-skip" href="#rappel">Aller au formulaire de rappel</a>
      <header className="alm-cover">
        <nav className="alm-nav" aria-label="Navigation principale">
          <Link href="/" className="alm-mark"><DirectLocMark size={44} onDark decorative />Direct<span>Loc</span></Link>
          <ul>
            <li><a href="#simulateur">Simulateur</a></li>
            <li><a href="#travaux">Comment ça marche</a></li>
            <li><a href="#reseau">Le réseau</a></li>
            <li><a href="#tarifs">Tarifs</a></li>
            <li><a className="alm-nav-cta" href="#rappel" data-cta="rappel" data-placement="menu">Être rappelé</a></li>
          </ul>
        </nav>
        <div className="alm-pitch">
          <h1>Votre gîte,<br /><span>réservable en direct.</span></h1>
          <p className="alm-lede">
            Un site de réservation directe pour votre gîte ou votre chambre d’hôtes, à votre nom.
            En Vendée Bocage, on installe votre site avec vous. DirectLoc prend 0 € de commission par réservation.
          </p>
          <div className="alm-cover-actions">
            <a href="/site-demo" data-cta="site_demo" data-placement="haut">Voir le site démo côté voyageur</a>
            <a href="/essayer" data-cta="essayer" data-placement="haut">Tester le tableau de bord démo</a>
          </div>
          <p className="alm-start-price">Dès 39 €/mois · Installation comprise · Résiliable chaque mois<br />
            <a href="#simulateur" data-cta="simulateur" data-placement="haut">Calculer mes économies</a>
          </p>
        </div>
        <div className="alm-side" id="rappel" tabIndex={-1}>
          <CallbackForm id="cb-top" title="Émilien vous rappelle" />
        </div>
      </header>

      <section className="alm-sheet" id="sejour" aria-labelledby="sejour-t">
        <h2 id="sejour-t">Un séjour, euro par euro</h2>
        <p className="alm-intro">Prenons un séjour de trois nuits à 666 €. Que reste-t-il à l’hébergeur avec une commission de 17 % ou une réservation sur son propre site ?</p>
        <div className="alm-ephem">
          <article className="alm-day-sheet">
            <header><span>Par une plateforme</span><b>3</b><small>samedi · juillet</small></header>
            <dl>
              <div><dt>Le voyageur paie</dt><dd>666 €</dd></div>
              <div><dt>Commission (17 %)</dt><dd className="alm-minus">− 113 €</dd></div>
              <div className="alm-total"><dt>Avant frais de paiement</dt><dd>553 €</dd></div>
            </dl>
          </article>
          <article className="alm-day-sheet alm-day-direct">
            <header><span>Sur votre site</span><b>3</b><small>samedi · juillet</small></header>
            <dl>
              <div><dt>Le voyageur paie</dt><dd>666 €</dd></div>
              <div><dt>Commission</dt><dd>0 €</dd></div>
              <div className="alm-total"><dt>Avant frais de paiement</dt><dd>666 €</dd></div>
            </dl>
          </article>
        </div>
        <p className="alm-source">
          Panier moyen meublé Vendée Bocage (Open System, 2024). Commission moyenne toutes plateformes : 17,2 % (étude Toploc 2026) ;
          Booking : 15 à 18 %. Montants avant abonnement et frais de paiement. Les frais de carte Stripe dépendent de la carte utilisée.
        </p>
        <h3 className="alm-h3" id="simulateur">Combien de séjours pour rentabiliser votre site ?</h3>
        <Bareme />
        <p className="alm-intro">En 15 minutes, vérifiez avec Émilien combien de séjours couvriraient votre abonnement.</p>
        <p className="alm-links">
          <a className="alm-link" href="#rappel" data-cta="rappel" data-placement="simulateur">Être rappelé pour faire le calcul</a>
          <Link href={COMMISSION.path} className="alm-link">Retrouver ma commission Airbnb</Link>
          <Link href={BOOKING.path} className="alm-link">Retrouver ma commission Booking</Link>
        </p>
      </section>

      <section className="alm-sheet alm-works" id="travaux" aria-labelledby="travaux-t">
        <h2 id="travaux-t">Comment votre site prend forme</h2>
        <ol>
          <li><b>Première semaine</b><span>On se rencontre</span><p>Chez vous ou au téléphone. On regarde vos chambres, vos prix, vos calendriers Airbnb et Booking, votre nom de domaine.</p></li>
          <li><b>Deuxième semaine</b><span>On installe</span><p>On monte votre site, on importe vos photos, on branche le paiement en ligne et la synchronisation des calendriers. Vous relisez.</p></li>
          <li><b>Ensuite</b><span>Vous partagez votre site</span><p>Ajoutez le lien à votre fiche établissement ou à vos réponses aux voyageurs. Quand un voyageur réserve, il paie sur votre site. Vous recevez un e-mail et retrouvez tout dans votre tableau de bord.</p></li>
        </ol>
        <p className="alm-intro">
          Vous recevez déjà des demandes par téléphone ? Gardez la conversation pour les groupes et les cas particuliers.
          Une fois les dates convenues, envoyez un lien de paiement et suivez le règlement dans votre tableau de bord.
        </p>
        <p className="alm-links"><Link className="alm-link" href={GITE.path}>Voir un exemple de réservation en direct pour deux gîtes</Link></p>
        <figure className="alm-example">
          <Image src="/brand/appart-alma.webp" alt="Site Appart Alma avec son formulaire de recherche de disponibilités" width={760} height={491} sizes="(max-width: 760px) 90vw, 320px" />
          <figcaption>
            <h3>Un site en service dans le bocage</h3>
            <p>Appart Alma est notre propre hébergement à Saint-Laurent-sur-Sèvre. Vous pouvez y voir comment un voyageur choisit ses dates.</p>
            <a className="alm-link" href="https://appart-alma.fr/" data-cta="site_hote" data-placement="milieu">Visiter le site Appart Alma</a>
          </figcaption>
        </figure>
      </section>

      <section className="alm-sheet" id="calendriers" aria-labelledby="cal-t">
        <h2 id="cal-t">Trois calendriers, une seule feuille</h2>
        <p className="alm-intro">
          Après connexion, DirectLoc importe les dates occupées de vos calendriers Airbnb et Booking par iCal.
          Chaque plateforme actualise son calendrier à son rythme. Entre deux mises à jour, les dates peuvent encore
          sembler libres. Si deux séjours se chevauchent après import, une alerte apparaît dans votre tableau de bord.
        </p>
        <MonthLeaf />
        <p className="alm-links"><Link href={CALENDRIERS.path} className="alm-link">Vérifier la synchronisation entre Airbnb et Booking</Link></p>
      </section>

      <section className="alm-sheet" id="modeles" aria-labelledby="modeles-t">
        <h2 id="modeles-t">Quatre couvertures, ou la vôtre</h2>
        <p className="alm-intro">
          Choisissez le décor de votre site et vos couleurs, ou faites dessiner le vôtre sur mesure.
          Vos voyageurs voient votre maison, pas DirectLoc.
        </p>
        <ul className="alm-covers">
          <li className="alm-cv alm-cv-plaque"><b>Gîte de la Vergnaie</b><span>La Plaque émaillée</span></li>
          <li className="alm-cv alm-cv-linge"><b>Gîte de la Vergnaie</b><span>Le Linge de maison</span></li>
          <li className="alm-cv alm-cv-affiche"><b>Gîte de la Vergnaie</b><span>L&apos;Affiche touristique</span></li>
          <li className="alm-cv alm-cv-standard"><b>Gîte de la Vergnaie</b><span>Classique</span></li>
          <li className="alm-cv alm-cv-custom"><a href="#tarifs-decor"><b>Votre propre décor</b><span>Sur mesure</span></a></li>
        </ul>
      </section>

      <section className="alm-sheet alm-network" id="reseau" aria-labelledby="reseau-t">
        <h2 id="reseau-t">Complet ? Le voisin prend le relais</h2>
        <div className="alm-net-grid">
          <div>
            <p className="alm-intro">
              Si votre gîte est complet, votre site peut proposer un hébergement voisin lorsqu’un autre hôte du réseau a de la place aux dates demandées.
            </p>
            <p className="alm-intro">
              Chaque voisin reçoit les réservations sur son propre site. En l’absence de voisin disponible, aucune adresse n’est proposée.
            </p>
          </div>
          <div className="alm-slip" aria-label="Exemple : message affiché au voyageur quand le gîte est complet">
            <p className="alm-slip-full">Complet du 10 au 17 juillet</p>
            <p>Ces hébergements voisins sont libres à vos dates :</p>
            <ul>
              <li><b>La Grange du Bois Joly</b><span>Les Epesses · 4 km</span></li>
              <li><b>Chambres d&apos;hôtes Le Pressoir</b><span>Mortagne-sur-Sèvre · 11 km</span></li>
            </ul>
            <small>Exemple fictif</small>
          </div>
        </div>
      </section>

      <section className="alm-sheet" id="tarifs" aria-labelledby="tarifs-t">
        <h2 id="tarifs-t">Les tarifs, sans petits caractères</h2>
        <div className="alm-prices">
          <table>
            <caption>Abonnement mensuel</caption>
            <thead><tr><th scope="col">Formule</th><th scope="col">Logements</th><th scope="col">Prix</th></tr></thead>
            <tbody>
              <tr><th scope="row">Solo</th><td>1</td><td>39 € / mois</td></tr>
              <tr><th scope="row">Petit</th><td>2 à 5</td><td>69 € / mois</td></tr>
              <tr><th scope="row">Grand</th><td>6 et plus</td><td>119 € / mois + 8 € par logement au-delà de 6</td></tr>
            </tbody>
          </table>
          <div className="alm-licence" aria-labelledby="licence-t">
            <h3 id="licence-t">Licence</h3>
            <p className="alm-licence-price">5 000 €<small>payée une fois</small></p>
            <ul>
              <li>Votre propre serveur</li>
              <li>Licence commerciale pour votre établissement</li>
              <li>Installation et réseau des voisins inclus</li>
              <li>Maintenance optionnelle, sur devis</li>
            </ul>
            <p className="alm-licence-anchor">C&apos;est ce que vaut l&apos;outil. L&apos;abonnement vous en donne l&apos;usage complet à partir de 39 € / mois.</p>
          </div>
        </div>
        <table className="alm-decor" id="tarifs-decor">
          <caption>Décor sur mesure, payé une fois</caption>
          <thead><tr><th scope="col">Offre</th><th scope="col">Ce que ça veut dire</th><th scope="col">Prix</th></tr></thead>
          <tbody>
            <tr><th scope="row">Partagé</th><td>Dessiné pour vous, il pourra ensuite rejoindre le catalogue</td><td>100 €</td></tr>
            <tr><th scope="row">Exclusif 3 ans</th><td>Vous seul l&apos;utilisez pendant 3 ans</td><td>350 €</td></tr>
            <tr><th scope="row">Exclusif à vie</th><td>Vous seul l&apos;utiliserez, pour toujours</td><td>500 €</td></tr>
          </tbody>
        </table>
        <p className="alm-source">
          Installation comprise. Abonnement sans engagement, résiliable chaque mois.
          Aucune commission sur les réservations, quelle que soit la formule. Les frais de carte bancaire sont facturés par Stripe.
        </p>
        <p className="alm-links"><a className="alm-price-cta" href="#rappel-bas" data-cta="rappel" data-placement="tarifs">Être rappelé</a></p>
      </section>

      <section className="alm-sheet" id="questions" aria-labelledby="faq-t">
        <h2 id="faq-t">Le courrier des hébergeurs</h2>
        <div className="alm-faq">
          {FAQ.map((f) => (
            <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>
          ))}
        </div>
      </section>

      <footer className="alm-back">
        <div className="alm-back-copy">
          <h2>Votre prochain été, en direct.</h2>
          <p>Vous avez une question sur les tarifs ou la mise en place de votre site ? Parlons de votre hébergement.</p>
          <p className="alm-links">
            <a href="/site-demo" className="alm-try" data-cta="site_demo" data-placement="bas">Voir le site de réservation de démonstration</a>
            <a href="/essayer" className="alm-try" data-cta="essayer" data-placement="bas">Essayer l&apos;admin avec un compte de démonstration</a>
          </p>
        </div>
        <div id="rappel-bas" tabIndex={-1}><CallbackForm id="cb-end" title="Émilien vous rappelle" /></div>
        <p className="alm-colophon">DirectLoc · réservation directe pour les hébergeurs de Vendée Bocage et du Puy du Fou · directloc.app</p>
        <nav className="alm-foot-guides" aria-label="À lire">
          <b>À lire</b>
          {GUIDES.map((g) => <Link key={g.path} href={g.path}>{g.title}</Link>)}
        </nav>
        <nav className="alm-foot-legal" aria-label="Informations légales">
          <a href="/mentions-legales">Mentions légales</a>
          <a href="/confidentialite">Politique de confidentialité</a>
        </nav>
      </footer>
    </>
  );
}
