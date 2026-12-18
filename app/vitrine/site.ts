import { headers } from "next/headers";

/** Formules affichées dans le tableau des tarifs de l'accueil (prix en € / mois). */
export const PLANS = [
  { name: "Solo", units: "1 logement", price: 39 },
  { name: "Petit", units: "2 à 5 logements", price: 69 },
  { name: "Grand", units: "6 logements et plus, + 8 € par logement au-delà de 6", price: 119 },
] as const;

export const AUTHOR = {
  name: "Emilien Valain",
  jobTitle: "Ingénieur logiciel",
  city: "Les Herbiers",
  sameAs: [
    "https://github.com/Emilien-Valain",
    "https://www.linkedin.com/in/emilienvalain",
    "https://emilienvalain.fr",
  ],
} as const;

/** Base Open Graph : une page qui redéfinit `openGraph` remplace tout l'objet du layout, elle doit l'étendre. */
export const OPEN_GRAPH = {
  type: "website" as const,
  locale: "fr_FR",
  siteName: "DirectLoc",
  // /og → app/vitrine/og/route.tsx (réécriture vitrine du middleware).
  images: [{ url: "/og", width: 1200, height: 630, alt: "DirectLoc — 0 € de commission sur vos réservations" }],
};

/** Pages éditoriales de la vitrine : sitemap, bloc « À lire », liens croisés. */
export const GITE = {
  path: "/reservation-directe-gite",
  title: "Comment prendre des réservations en direct pour son gîte ?",
  updated: "2026-12-18",
} as const;
export const COMMISSION = {
  path: "/commission-airbnb",
  title: "Commission Airbnb en 2026 : quels frais pour l’hôte ?",
  updated: "2026-12-18",
} as const;
export const BOOKING = {
  path: "/commission-booking",
  title: "Commission Booking en 2026 : combien paie un propriétaire ?",
  updated: "2026-12-18",
} as const;
export const CALENDRIERS = {
  path: "/synchroniser-calendriers-airbnb-booking",
  title: "Comment synchroniser les calendriers Airbnb et Booking ?",
  updated: "2026-12-18",
} as const;
export const ABOUT = {
  path: "/a-propos",
  title: "À propos : qui est derrière DirectLoc",
  updated: "2026-12-18",
} as const;
export const GUIDES = [GITE, COMMISSION, BOOKING, CALENDRIERS, ABOUT] as const;

/** Origine publique de la vitrine, lue sur la requête (le port compte en dev et en test). */
export async function vitrineOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() ?? h.get("host") ?? "directloc.app";
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? "https";
  return `${proto}://${host}`;
}

/** Graphe schema.org commun : l'éditeur, son fondateur et le logiciel avec ses prix. */
export function vitrineGraph(origin: string) {
  const org = `${origin}/#organization`;
  const person = `${origin}/a-propos#emilien`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": org,
        name: "DirectLoc",
        url: `${origin}/`,
        logo: `${origin}/brand/apple-touch-icon.png`,
        founder: { "@id": person },
        areaServed: "FR",
      },
      {
        "@type": "Person",
        "@id": person,
        name: AUTHOR.name,
        jobTitle: AUTHOR.jobTitle,
        address: { "@type": "PostalAddress", addressLocality: AUTHOR.city, addressRegion: "Vendée", addressCountry: "FR" },
        sameAs: AUTHOR.sameAs,
      },
      {
        "@type": "SoftwareApplication",
        name: "DirectLoc",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        description:
          "Site de réservation en direct pour gîtes et chambres d'hôtes : zéro commission, calendriers Airbnb et Booking synchronisés par iCal, paiement en ligne.",
        publisher: { "@id": org },
        offers: PLANS.map((p) => ({
          "@type": "Offer",
          name: p.name,
          description: p.units,
          price: p.price,
          priceCurrency: "EUR",
          priceSpecification: { "@type": "UnitPriceSpecification", price: p.price, priceCurrency: "EUR", unitText: "MONTH" },
        })),
      },
    ],
  };
}
