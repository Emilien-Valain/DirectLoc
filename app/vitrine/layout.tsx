import { DIRECTLOC_ICONS } from "@/lib/brand";
import type { Metadata } from "next";
import { Archivo, Big_Shoulders, Source_Serif_4 } from "next/font/google";
import "./vitrine.css";
import Analytics from "@/components/Analytics";
import { OPEN_GRAPH, vitrineOrigin } from "./site";

// Monde « Almanach » du site vitrine : jamais chargé par l'admin ni par les sites clients.
const display = Big_Shoulders({ variable: "--alm-display", subsets: ["latin"], weight: ["700", "900"], adjustFontFallback: false });
const serif = Source_Serif_4({ variable: "--alm-serif", subsets: ["latin"], style: ["normal", "italic"] });
const ui = Archivo({ variable: "--alm-ui", subsets: ["latin"], weight: ["500", "600", "700"] });

const TITLE = "DirectLoc — votre site de réservation, zéro commission";
const DESCRIPTION =
  "Un site de réservation à votre nom pour votre gîte ou chambre d'hôtes : zéro commission, calendriers Airbnb et Booking synchronisés, installé avec vous depuis la Vendée.";

// metadataBase : les canonicals et images relatifs deviennent absolus sur l'hôte servi.
export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(await vitrineOrigin()),
    icons: DIRECTLOC_ICONS,
    title: TITLE,
    description: DESCRIPTION,
    openGraph: { ...OPEN_GRAPH, title: TITLE, description: DESCRIPTION },
    twitter: { card: "summary_large_image" },
  };
}

export default function VitrineLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`alm ${display.variable} ${serif.variable} ${ui.variable}`}>
      {children}
      <Analytics apiKey={process.env.POSTHOG_KEY} surface="vitrine" tenantId={null} />
    </div>
  );
}
