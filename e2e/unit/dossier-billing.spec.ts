import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { companyBillingColumns } from "../../lib/invoicing";
import { companyBillingIssues } from "../../lib/validation";

/**
 * Spécification : Tests de non-régression > Facturation > Facture au nom d'une société (unitaires)
 * Référence : .scratch/facturation/issues/02-acheteur-societe.md
 */

test.describe("Facture société — saisie", () => {
  test("case décochée : aucune erreur, aucune colonne renseignée, même si des champs traînent", () => {
    const d = { billingCompany: "Pirate", billingAddress: "x", billingVatNumber: "zzz" };
    expect(companyBillingIssues(d)).toEqual([]);
    expect(companyBillingColumns(d)).toEqual({ billingCompany: null, billingAddress: null, billingVatNumber: null });
  });

  test("case cochée : raison sociale et adresse requises, TVA facultative", () => {
    expect(companyBillingIssues({ invoiceAsCompany: "on" }).map((i) => i.path)).toEqual(["billingCompany", "billingAddress"]);
    expect(companyBillingIssues({ invoiceAsCompany: "on", billingCompany: "A", billingAddress: "B" })).toEqual([]);
    expect(companyBillingIssues({ invoiceAsCompany: "on", billingCompany: "A", billingAddress: "B", billingVatNumber: "  " })).toEqual([]);
  });

  test("n° de TVA : normalisé (espaces, casse), invalide refusé", () => {
    const base = { invoiceAsCompany: "on", billingCompany: "A", billingAddress: "B" };
    expect(companyBillingIssues({ ...base, billingVatNumber: "fr 12 345 678 901" })).toEqual([]);
    expect(companyBillingColumns({ ...base, billingVatNumber: "fr 12 345 678 901" }).billingVatNumber).toBe("FR12345678901");
    expect(companyBillingIssues({ ...base, billingVatNumber: "123" }).map((i) => i.path)).toEqual(["billingVatNumber"]);
    expect(companyBillingColumns({ ...base, billingCompany: "", billingVatNumber: "" }).billingCompany).toBeNull();
  });
});

const ctx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "e2e", ".auth", "test-context.json"), "utf-8"),
) as { tenantId: string; rivalTenantId: string };

// Verrouillage après émission : `issued` reste faux tant que la table des factures n'existe pas (issue 03).
test("isolation : le tenant A modifie son Dossier, jamais celui du tenant B ; id invalide → faux, jamais d'erreur", async () => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const insert = async (tenantId: string) =>
    (
      await pool.query(
        `INSERT INTO dossiers (tenant_id, check_in, check_out, guest_name, guest_email, billing_company)
         VALUES ($1, '2036-04-10', '2036-04-12', 'Billing Unit', 'billing-unit@example.com', 'Avant SA') RETURNING id`,
        [tenantId],
      )
    ).rows[0].id as string;
  const own = await insert(ctx.tenantId);
  const rival = await insert(ctx.rivalTenantId);
  try {
    const out = execFileSync("npx", ["tsx", path.join(__dirname, "dossier-billing-probe.ts"), ctx.tenantId, own, rival], {
      encoding: "utf8",
      timeout: 45_000,
    });
    expect(JSON.parse(out.trim().split("\n").pop()!)).toEqual({ own: true, rival: false, badId: false, issued: false });
    const { rows } = await pool.query("SELECT id, billing_company FROM dossiers WHERE id = ANY($1::uuid[])", [[own, rival]]);
    const by = Object.fromEntries(rows.map((r) => [r.id, r.billing_company]));
    expect(by[own]).toBe("Acme SAS");
    expect(by[rival]).toBe("Avant SA");
  } finally {
    await pool.query("DELETE FROM dossiers WHERE id = ANY($1::uuid[])", [[own, rival]]);
    await pool.end();
  }
});
