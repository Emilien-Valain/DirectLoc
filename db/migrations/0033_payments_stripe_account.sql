ALTER TABLE "payments" ADD COLUMN "stripe_account_id" text;
--> statement-breakpoint
-- Backfill : meilleure supposition pour les paiements existants (le compte actuel du tenant était
-- celui du paiement si l'hôte ne s'est jamais reconnecté).
UPDATE "payments" p SET "stripe_account_id" = t."stripe_account_id"
FROM "tenants" t
WHERE p."tenant_id" = t."id" AND t."stripe_account_id" IS NOT NULL AND p."stripe_account_id" IS NULL;
