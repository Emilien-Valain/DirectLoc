import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Image de partage (Open Graph) de la vitrine, aux couleurs « Almanach ».
// Polices (OFL) en .woff statique : Satori ne lit ni le woff2 ni les polices variables.
const fonts = Promise.all(
  ["big-shoulders-latin-900-normal.woff", "archivo-latin-600-normal.woff"].map((f) =>
    readFile(join(process.cwd(), "app/vitrine/og/fonts", f)),
  ),
);

export async function GET() {
  const [display, ui] = await fonts;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "64px 72px", background: "#23408e", color: "#ffffff", fontFamily: "Archivo" }}>
        <div style={{ display: "flex", fontFamily: "Big Shoulders", fontSize: 56, letterSpacing: 2, textTransform: "uppercase" }}>
          Direct<span style={{ color: "#d9b443" }}>Loc</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontFamily: "Big Shoulders", fontSize: 150, lineHeight: 0.9, textTransform: "uppercase" }}>0 € de commission</div>
          <div style={{ marginTop: 28, fontSize: 38, color: "#c9d5f5" }}>Le site de réservation à votre nom, pour votre gîte ou chambre d’hôtes.</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", borderTop: "3px solid #d9b443", paddingTop: 22, fontSize: 28, color: "#c9d5f5" }}>
          <span>Calendriers Airbnb et Booking synchronisés</span>
          <span style={{ color: "#d9b443" }}>directloc.app</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: "Big Shoulders", data: display, weight: 900, style: "normal" },
        { name: "Archivo", data: ui, weight: 600, style: "normal" },
      ],
      headers: { "Cache-Control": "public, max-age=86400, immutable" },
    },
  );
}
