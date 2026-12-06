import { inflateSync } from "node:zlib";
import type { InvoiceSnapshot } from "../../lib/invoice-snapshot";

const winAnsi = new TextDecoder("windows-1252");

/**
 * Texte d'un PDF produit par pdf-lib (polices standard) : les flux de contenu sont dégonflés,
 * puis chaque chaîne hexadécimale `<…> Tj` est décodée en WinAnsi (windows-1252). Assez pour vérifier
 * qu'une mention figure dans une facture, sans dépendance d'extraction PDF.
 */
export function pdfText(bytes: Uint8Array | Buffer): string {
  const buf = Buffer.from(bytes);
  const raw = buf.toString("latin1");
  const parts: string[] = [];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    const chunk = buf.subarray(start, end);
    let content: string;
    try {
      content = inflateSync(chunk).toString("latin1");
    } catch {
      content = chunk.toString("latin1");
    }
    for (const h of content.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)) {
      parts.push(winAnsi.decode(Buffer.from(h[1], "hex")));
    }
    re.lastIndex = end + "endstream".length;
  }
  return parts.join("\n");
}

/** Instantané complet pour les tests qui insèrent une facture en SQL (le PDF ne lit que lui). */
export function sampleSnapshot(over: Partial<InvoiceSnapshot> = {}): InvoiceSnapshot {
  return {
    version: 1,
    seller: {
      name: "Hôtel Test SARL",
      tradeName: "Hôtel Test",
      legalForm: "SARL",
      siret: "12345678900011",
      address: "1 place du Test\n85000 La Roche-sur-Yon",
      vatRegime: "assujetti",
      vatNumber: "FR12345678901",
      email: "contact@example.com",
      phone: "02 51 00 00 00",
    },
    buyer: {
      name: "Jeanne Voyageuse",
      company: false,
      guestName: "Jeanne Voyageuse",
      address: "3 rue des Lilas, 44000 Nantes",
      vatNumber: null,
      email: "jeanne@example.com",
      country: "FR",
    },
    stay: { checkIn: "2037-03-10", checkOut: "2037-03-12", nights: 2 },
    dossierRef: "ABCDEF12",
    rooms: [
      {
        name: "Chambre Bleue",
        guestCount: 2,
        lines: [
          { kind: "accommodation", label: "Hébergement · Chambre Bleue", quantity: 2, unitPriceCents: 10000, totalCents: 20000, vatRate: 10 },
          { kind: "fee", label: "Parking", quantity: 1, unitPriceCents: 2000, totalCents: 2000, vatRate: 20 },
          { kind: "tax", label: "Taxe de séjour", quantity: 4, unitPriceCents: 100, totalCents: 400, vatRate: null },
        ],
      },
    ],
    totals: {
      byRate: [
        { rate: 10, htCents: 18182, vatCents: 1818, ttcCents: 20000 },
        { rate: 20, htCents: 1667, vatCents: 333, ttcCents: 2000 },
      ],
      htCents: 19849,
      vatCents: 2151,
      ttcCents: 22000,
      touristTaxCents: 400,
      totalCents: 22400,
    },
    paidAt: null,
    ...over,
  };
}
