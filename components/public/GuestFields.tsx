"use client";

import { useState } from "react";
import { COUNTRIES, DEFAULT_COUNTRY } from "@/lib/countries";

/** « Pour vous joindre » : identité du voyageur, saisie une fois quel que soit le nombre de chambres. */
export default function GuestFields({
  values: v,
  fieldErrors,
}: {
  /** Saisie rendue par le serveur après une erreur. */
  values: Record<string, string>;
  fieldErrors?: Record<string, string>;
}) {
  // Facture au nom d'une société : champs dépliés seulement si la case est cochée (rendus par le serveur après une erreur).
  const [asCompany, setAsCompany] = useState(v.invoiceAsCompany === "on");
  return (
    <fieldset className="s-group">
      <legend className="s-h3">Pour vous joindre</legend>
      <div className="s-grid-2">
        <div className="s-field">
          <label htmlFor="guestFirstName">Prénom</label>
          <input
            id="guestFirstName"
            type="text"
            name="guestFirstName"
            required
            maxLength={100}
            autoComplete="given-name"
            defaultValue={v.guestFirstName}
            aria-invalid={!!fieldErrors?.guestFirstName || undefined}
          />
        </div>
        <div className="s-field">
          <label htmlFor="guestLastName">Nom</label>
          <input
            id="guestLastName"
            type="text"
            name="guestLastName"
            required
            maxLength={100}
            autoComplete="family-name"
            defaultValue={v.guestLastName}
            aria-invalid={!!fieldErrors?.guestLastName || undefined}
          />
        </div>
        <div className="s-field">
          <label htmlFor="guestEmail">Email</label>
          <input id="guestEmail" type="email" name="guestEmail" required autoComplete="email" defaultValue={v.guestEmail} />
        </div>
        <div className="s-field">
          <label htmlFor="guestPhone">Téléphone</label>
          <input
            id="guestPhone"
            type="tel"
            name="guestPhone"
            required
            autoComplete="tel"
            defaultValue={v.guestPhone}
            aria-invalid={!!fieldErrors?.guestPhone || undefined}
          />
        </div>
      </div>
      <div className="s-field">
        <label htmlFor="guestAddress">Adresse postale</label>
        <input
          id="guestAddress"
          type="text"
          name="guestAddress"
          required
          minLength={5}
          maxLength={300}
          autoComplete="street-address"
          placeholder="12 rue des Lilas, 84000 Avignon"
          defaultValue={v.guestAddress}
          aria-invalid={!!fieldErrors?.guestAddress || undefined}
        />
      </div>
      <div className="s-field">
        <label htmlFor="guestCountry">Pays de résidence</label>
        <select
          id="guestCountry"
          name="guestCountry"
          required
          autoComplete="country"
          defaultValue={v.guestCountry || DEFAULT_COUNTRY}
          aria-invalid={!!fieldErrors?.guestCountry || undefined}
        >
          {COUNTRIES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <label className="s-extra" style={{ borderBottom: 0, paddingBottom: 0 }}>
        <input
          type="checkbox"
          name="invoiceAsCompany"
          checked={asCompany}
          onChange={(e) => setAsCompany(e.target.checked)}
        />
        <span className="s-extra-text">
          <span className="s-extra-label">Facture au nom d&apos;une société</span>
          <span className="s-hint">Facultatif : sans cela, la facture est à votre nom.</span>
        </span>
      </label>
      {asCompany && (
        <div className="s-group" style={{ padding: 0 }} data-company-billing>
          <div className="s-field">
            <label htmlFor="billingCompany">Raison sociale</label>
            <input
              id="billingCompany"
              type="text"
              name="billingCompany"
              required
              maxLength={200}
              autoComplete="organization"
              defaultValue={v.billingCompany}
              aria-invalid={!!fieldErrors?.billingCompany || undefined}
            />
          </div>
          <div className="s-field">
            <label htmlFor="billingAddress">Adresse de la société</label>
            <input
              id="billingAddress"
              type="text"
              name="billingAddress"
              required
              maxLength={500}
              placeholder="8 avenue de la Gare, 75010 Paris"
              defaultValue={v.billingAddress}
              aria-invalid={!!fieldErrors?.billingAddress || undefined}
            />
          </div>
          <div className="s-field s-field-mid">
            <label htmlFor="billingVatNumber">N° de TVA intracommunautaire (facultatif)</label>
            <input
              id="billingVatNumber"
              type="text"
              name="billingVatNumber"
              maxLength={40}
              placeholder="FR12345678901"
              defaultValue={v.billingVatNumber}
              aria-invalid={!!fieldErrors?.billingVatNumber || undefined}
            />
          </div>
        </div>
      )}
    </fieldset>
  );
}
