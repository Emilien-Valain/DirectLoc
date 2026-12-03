import { matchesRoom, priceExtraLine, type ExtraLine } from "@/lib/extras";
import type { CatalogFee } from "@/lib/queries/fees";
import { touristTaxLine, type TouristTax } from "@/lib/tourist-tax";

/** Frais obligatoires et taxe pour les occupants de cette chambre. */
export function stayCharges(
  roomId: string, nightPrices: number[], guests: number, children: number,
  fees: CatalogFee[], touristTax: TouristTax | undefined,
): ExtraLine[] {
  const stay = { nights: nightPrices.length, guests, beds: 1 };
  const lines = fees.filter((fee) => matchesRoom(fee, roomId)).map((fee) =>
    priceExtraLine({ sourceId: fee.id, label: fee.label, unit: fee.unit, unitPrice: fee.price }, stay),
  );
  const tax = touristTaxLine(touristTax, nightPrices, guests, children);
  if (tax) lines.push(tax);
  return lines;
}
