ALTER TABLE "dossiers" ADD COLUMN "payment_link_token" text;--> statement-breakpoint
ALTER TABLE "dossiers" ADD COLUMN "payment_link_sent_at" timestamp;--> statement-breakpoint
ALTER TABLE "dossiers" ADD CONSTRAINT "dossiers_payment_link_token_unique" UNIQUE("payment_link_token");