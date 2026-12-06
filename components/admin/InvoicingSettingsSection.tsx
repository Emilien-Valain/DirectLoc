"use client";

import { useState } from "react";
import { useFormAction } from "@/components/admin/useFormAction";
import { AdminInput, AdminSelect, AdminTextarea, Field, SettingsSection, StatusBanner } from "@/components/admin/ui";
import { saveInvoicingSettings } from "@/lib/actions/invoicing";
import {
  FRANCHISE_MENTION,
  VAT_REGIMES,
  VAT_REGIME_LABELS,
  formatVatRate,
  missingInvoicingFields,
  type StripeIdentity,
  type VatRegime,
} from "@/lib/invoicing";

export type InvoicingSettingsProps = {
  legalName: string | null;
  siret: string | null;
  legalAddress: string | null;
  vatRegime: VatRegime | null;
  vatNumber: string | null;
  invoicingEnabled: boolean;
  /** Taux de TVA (%) de l'hébergement, tel que stocké (« 10.00 »). */
  accommodationVatRate: string;
  /** Ce que Stripe sait de l'entreprise (NULL : pas de bouton « Reprendre depuis Stripe »). */
  stripeIdentity?: StripeIdentity | null;
};

/** Paramètres → Documents légaux → Facturation : le vendeur qui figurera sur les factures. */
export default function InvoicingSettingsSection(props: InvoicingSettingsProps & { onFillLegalName?: (name: string) => void }) {
  const [regime, setRegime] = useState<VatRegime | "">(props.vatRegime ?? "");
  const [enabled, setEnabled] = useState(props.invoicingEnabled);
  const [vatNumber, setVatNumber] = useState(props.vatNumber ?? "");
  const [address, setAddress] = useState(props.legalAddress ?? "");
  const form = useFormAction(saveInvoicingSettings);
  const identity = props.stripeIdentity;

  // Raison sociale et SIRET se saisissent plus bas (Identité légale) : on les rappelle ici si absents.
  const missing = missingInvoicingFields({
    legalName: props.legalName,
    siret: props.siret,
    legalAddress: address,
    vatRegime: regime || null,
    vatNumber,
  });

  return (
    <form onSubmit={form.onSubmit} data-testid="invoicing-form">
      <SettingsSection
        title="Facturation"
        desc="Vos voyageurs peuvent recevoir une vraie facture à votre nom, numérotée, à la fin du séjour. Elle reprend la raison sociale et le SIRET de « Identité légale » ci-dessous."
      >
        <div role="status">
          {form.saved && <StatusBanner variant="success">Facturation enregistrée.</StatusBanner>}
          {form.error && <StatusBanner variant="error">{form.error}</StatusBanner>}
          {enabled && missing.length > 0 && (
            <StatusBanner variant="warning">
              <span data-testid="invoicing-missing">
                Aucune facture ne sera émise tant qu&apos;il manque : {missing.join(", ")}.
              </span>
            </StatusBanner>
          )}
        </div>

        <label className="flex items-start gap-2.5 mb-4 cursor-pointer min-h-[44px]">
          <input
            type="checkbox"
            name="invoicingEnabled"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="mt-1"
            style={{ accentColor: "var(--admin-primary)" }}
          />
          <span>
            <span className="block text-[13.5px] font-bold" style={{ color: "var(--admin-text)" }}>
              Facturer avec DirectLoc
            </span>
            <span className="block text-[12.5px] leading-[1.45]" style={{ color: "var(--admin-text-muted)" }}>
              Décochez si vous facturez avec votre propre logiciel : DirectLoc n&apos;émet alors aucune facture.
            </span>
          </span>
        </label>

        {identity && (
          <div className="mb-4" data-testid="stripe-identity">
            <button
              type="button"
              onClick={() => {
                if (identity.address) setAddress(identity.address);
                if (identity.legalName) props.onFillLegalName?.(identity.legalName);
              }}
              style={{
                padding: "10px 16px",
                borderRadius: 10,
                fontSize: 13.5,
                fontWeight: 600,
                minHeight: 44,
                background: "transparent",
                color: "var(--admin-primary)",
                border: "1px solid var(--admin-primary)",
                cursor: "pointer",
              }}
            >
              Reprendre depuis Stripe
            </button>
            <p className="text-[12.5px] mt-1.5 leading-[1.45]" style={{ color: "var(--admin-text-muted)" }}>
              Reprendra{identity.legalName ? <> la raison sociale « <span data-testid="stripe-identity-name">{identity.legalName}</span> »</> : null}
              {identity.legalName && identity.address ? " et" : null}
              {identity.address ? <> l&apos;adresse : <span className="whitespace-pre-line" data-testid="stripe-identity-address">{identity.address}</span></> : null}
              . Rien n&apos;est enregistré tant que vous ne validez pas. Le SIRET et le n° de TVA restent à saisir.
            </p>
          </div>
        )}

        <Field label="Adresse du siège" error={form.fieldError("legalAddress")} hint="Celle de votre entreprise, qui figure sur vos factures (pas forcément celle de l'établissement).">
          <AdminTextarea
            name="legalAddress"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder={"12 rue des Oliviers\n13100 Aix-en-Provence"}
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3.5">
          <Field label="Régime de TVA" error={form.fieldError("vatRegime")}>
            <AdminSelect name="vatRegime" value={regime} onChange={(e) => setRegime(e.target.value as VatRegime | "")}>
              <option value="">À choisir</option>
              {VAT_REGIMES.map((r) => (
                <option key={r} value={r}>
                  {VAT_REGIME_LABELS[r]}
                </option>
              ))}
            </AdminSelect>
          </Field>
          {regime === "assujetti" && (
            <Field label="N° de TVA intracommunautaire" error={form.fieldError("vatNumber")} hint="Obligatoire sur la facture. DirectLoc ne peut pas le lire depuis Stripe.">
              <AdminInput
                name="vatNumber"
                value={vatNumber}
                onChange={(e) => setVatNumber(e.target.value)}
                maxLength={40}
                placeholder="ex : FR12345678901"
              />
            </Field>
          )}
        </div>

        {regime === "franchise" && (
          <p className="text-[12.5px] mb-2" style={{ color: "var(--admin-text-muted)" }} data-testid="invoicing-franchise-note">
            Vos factures porteront la mention « {FRANCHISE_MENTION} » et n&apos;afficheront aucun taux de TVA.
          </p>
        )}
        {regime === "assujetti" && (
          <Field
            label="TVA de l'hébergement (%)"
            error={form.fieldError("accommodationVatRate")}
            hint="10 % pour une nuitée en France. Le taux de chaque option et de chaque frais se règle dans sa propre fiche (Options, Frais)."
          >
            <AdminInput
              name="accommodationVatRate"
              inputMode="decimal"
              defaultValue={formatVatRate(props.accommodationVatRate)}
              placeholder="ex : 10"
            />
          </Field>
        )}

        <div className="flex justify-end mt-2">
          <button
            type="submit"
            disabled={form.pending}
            style={{
              padding: "10px 18px",
              borderRadius: 10,
              fontSize: 13.5,
              fontWeight: 600,
              minHeight: 44,
              background: "var(--admin-primary)",
              color: "#fff",
              border: "none",
              cursor: form.pending ? "wait" : "pointer",
              opacity: form.pending ? 0.7 : 1,
            }}
          >
            {form.pending ? "Enregistrement…" : "Valider la facturation"}
          </button>
        </div>
      </SettingsSection>
    </form>
  );
}
