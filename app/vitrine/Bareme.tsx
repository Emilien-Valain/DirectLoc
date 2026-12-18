"use client";

import { useState } from "react";
import { formatEuros } from "@/lib/utils";

function plan(units: number) {
  if (units === 1) return { name: "Solo", monthly: 39 };
  if (units <= 5) return { name: "Petit", monthly: 69 };
  return { name: "Grand", monthly: 119 + (units - 6) * 8 };
}

const fields = [
  ["basket", "Prix moyen hors taxe de séjour (€)", 0.01, 100000, 0.01],
  ["rate", "Commission de votre plateforme (%)", 0, 100, 0.01],
  ["units", "Nombre de logements", 1, 1000, 1],
  ["cost", "Surcoût de paiement en direct (%)", 0, 100, 0.01],
  ["discount", "Remise et autres surcoûts par séjour (€)", 0, 100000, 0.01],
  ["count", "Séjours passant en direct par an", 0, 100000, 1],
] as const;

export function Bareme({ defaultRate = "17" }: { defaultRate?: string }) {
  const [values, setValues] = useState({
    basket: "666", rate: defaultRate, units: "1", cost: "2", discount: "0", count: "10",
  });
  const invalid = fields.find(([key, , min, max, step]) => {
    const n = Number(values[key]);
    return values[key] === "" || n < min || n > max || !Number.isFinite(n)
      || Math.abs(n / step - Math.round(n / step)) > 1e-8;
  });
  const { name, monthly } = plan(Number(values.units));
  // Mêmes hypothèses que dans le diagnostic partagé du CRM. Calcul en centimes.
  const annual = monthly * 1200;
  const gross = Math.round(Number(values.basket) * Number(values.rate));
  const net = Math.round(Number(values.basket) * (Number(values.rate) - Number(values.cost)))
    - Math.round(Number(values.discount) * 100);
  const stays = net > 0 ? Math.ceil(annual / net) : 0;
  const balance = net * Number(values.count) - annual;

  return (
    <div className="alm-bareme">
      <p className="alm-intro">
        Comptez seulement les séjours qui seraient passés par une plateforme payante.
        Un habitué qui réservait déjà par téléphone ne vous fait économiser aucune commission.
      </p>
      <div className="alm-estimate-fields">
        {fields.map(([key, label, min, max, step]) => (
          <label key={key}>{label}
            <input type="number" required min={min} max={max} step={step} value={values[key]}
              aria-invalid={invalid?.[0] === key}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
          </label>
        ))}
      </div>
      <p className="alm-note">Les 2 % de frais de paiement sont un exemple. Indiquez le surcoût réel par rapport à la plateforme.</p>
      <div className="alm-verdict" aria-live="polite">
        {invalid ? (
          <p>{invalid[1]} — indiquez {invalid[4] === 1 ? "un nombre entier" : "un montant avec deux décimales au maximum"} entre {invalid[2].toLocaleString("fr-FR")} et {invalid[3].toLocaleString("fr-FR")}.</p>
        ) : (
          <>
            {stays ? (
              <p className="alm-verdict-head"><b>{stays} séjour{stays > 1 ? "s" : ""} en direct par an</b> pour couvrir votre abonnement.</p>
            ) : (
              <p className="alm-verdict-head">Avec ces frais, le site ne se rembourse pas par les commissions évitées.</p>
            )}
            <table><tbody>
              <tr><th scope="row">Commission évitée par séjour</th><td>{formatEuros(gross / 100)}</td></tr>
              <tr><th scope="row">Après frais et remise, par séjour</th><td>{formatEuros(net / 100)}</td></tr>
              <tr>
                <th scope="row">Votre abonnement {name}<small>{formatEuros(monthly)} par mois</small></th>
                <td>{formatEuros(annual / 100)} / an</td>
              </tr>
            </tbody></table>
            <p className="alm-verdict-after">
              {Number(values.count) === 1 ? "Pour 1 séjour" : `Pour ${Number(values.count)} séjours`}, le solde annuel après abonnement est de {formatEuros(balance / 100)}.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
