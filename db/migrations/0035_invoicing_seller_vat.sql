CREATE TYPE "public"."vat_regime" AS ENUM('franchise', 'assujetti');--> statement-breakpoint
ALTER TABLE "booking_lines" ADD COLUMN "vat_rate" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "extras" ADD COLUMN "vat_rate" numeric(5, 2) DEFAULT '10' NOT NULL;--> statement-breakpoint
ALTER TABLE "fees" ADD COLUMN "vat_rate" numeric(5, 2) DEFAULT '10' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "legal_address" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "vat_regime" "vat_regime";--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "vat_number" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "invoicing_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "accommodation_vat_rate" numeric(5, 2) DEFAULT '10' NOT NULL;--> statement-breakpoint
-- Lignes existantes : taux par défaut (10 %), la taxe de séjour reste hors champ TVA (NULL).
UPDATE "booking_lines" SET "vat_rate" = 10 WHERE "kind" <> 'tax';
