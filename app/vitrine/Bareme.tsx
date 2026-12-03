"use client";

import { useState } from "react";
import { formatEuros } from "@/lib/utils";

export function Bareme() {
  const [basket, setBasket] = useState("666");
  const [rate, setRate] = useState("17");
  const [units, setUnits] = useState("1");
  const count = Number(units);
  const monthly = count === 1 ? 39 : count <= 5 ? 69 : 119 + (count - 6) * 8;
  const valid = Number.isInteger(count) && count > 0 && Number(basket) > 0 && Number(rate) >= 0 && Number(rate) <= 100 && rate !== "";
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
      <div aria-live="polite">
        {valid ? (
          <>
            <table><tbody>
              <tr><th scope="row">Commission brute évitée par séjour passé en direct</th><td>{formatEuros(savedCents / 100)}</td></tr>
              <tr><th scope="row">Votre abonnement annuel à {formatEuros(monthly)} par mois</th><td>{formatEuros(monthly * 12)}</td></tr>
            </tbody></table>
            <p className="alm-note">{stays
              ? `${stays} séjour${stays > 1 ? "s" : ""} de ce montant en direct pour couvrir un an d’abonnement, avant frais de paiement.`
              : "À ce taux, la commission évitée ne couvre pas l’abonnement."}</p>
          </>
        ) : <p className="alm-note">Indiquez un prix positif, une commission entre 0 et 100 % et au moins un logement.</p>}
      </div>
    </div>
  );
}
