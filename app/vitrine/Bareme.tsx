"use client";

import { useState } from "react";
import { formatEuros } from "@/lib/utils";

/** Même grille que le tableau des tarifs. */
function plan(units: number) {
  if (units === 1) return { name: "Solo", monthly: 39 };
  if (units <= 5) return { name: "Petit", monthly: 69 };
  return { name: "Grand", monthly: 119 + (units - 6) * 8 };
}

export function Bareme({ defaultRate = "17" }: { defaultRate?: string }) {
  const [basket, setBasket] = useState("666");
  const [rate, setRate] = useState(defaultRate);
  const [units, setUnits] = useState("1");
  const count = Number(units);
  const valid = Number.isInteger(count) && count > 0 && Number(basket) > 0 && Number(rate) >= 0 && Number(rate) <= 100 && rate !== "";
  const { name, monthly } = plan(count);
  const savedCents = Math.round(Number(basket) * Number(rate));
  const stays = savedCents > 0 ? Math.ceil(monthly * 1200 / savedCents) : 0;

  return (
    <div className="alm-bareme">
      <div className="alm-estimate-fields">
        <label>Prix moyen d’un séjour (€)
          <input type="number" min="0.01" step="0.01" value={basket} onChange={(e) => setBasket(e.target.value)} />
        </label>
        <label>Commission de votre plateforme (%)
          <input type="number" min="0" max="100" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} />
        </label>
        <label>Nombre de logements
          <input type="number" min="1" step="1" value={units} onChange={(e) => setUnits(e.target.value)} />
        </label>
      </div>
      <div className="alm-verdict" aria-live="polite">
        {!valid ? (
          <p className="alm-note">Indiquez un prix positif, une commission entre 0 et 100 % et au moins un logement.</p>
        ) : stays ? (
          <>
            <p className="alm-verdict-head"><b>{stays} séjour{stays > 1 ? "s" : ""} en direct par an</b> suffi{stays > 1 ? "sent" : "t"} à payer votre site.</p>
            <table><tbody>
              <tr>
                <th scope="row">Chaque séjour réservé en direct<small>{formatEuros(Number(basket))} × {Number(rate).toLocaleString("fr-FR")} % que la plateforme ne prend pas</small></th>
                <td className="alm-good">{formatEuros(savedCents / 100)} gardés</td>
              </tr>
              <tr>
                <th scope="row">Votre abonnement {name}<small>{formatEuros(monthly)} par mois</small></th>
                <td>{formatEuros(monthly * 12)} / an</td>
              </tr>
            </tbody></table>
            <p className="alm-verdict-after">À partir du {stays + 1}<sup>e</sup> séjour, tout est pour vous.</p>
          </>
        ) : (
          <p className="alm-verdict-head">Sans commission à éviter, le site ne se rembourse pas par les séjours en direct.</p>
        )}
      </div>
      <p className="alm-note">Calcul avant frais de carte bancaire (Stripe), prélevés sur chaque paiement en direct.</p>
    </div>
  );
}
