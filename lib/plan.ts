/** Formule de la grille publiée (app/vitrine/page.tsx, #tarifs) pour un nombre de logements. */
export function planFor(units: number): { name: string; monthly: number } {
  if (units <= 1) return { name: "Solo", monthly: 39 };
  if (units <= 5) return { name: "Petit", monthly: 69 };
  return { name: "Grand", monthly: 119 + 8 * (units - 6) };
}
