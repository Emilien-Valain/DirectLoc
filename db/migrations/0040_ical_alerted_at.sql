ALTER TABLE "ical_sources" ADD COLUMN "alerted_at" timestamp;--> statement-breakpoint
-- Sources déjà alertées par l'ancienne règle (email au 3e échec) : pas de second email au déploiement.
UPDATE "ical_sources" SET "alerted_at" = now() WHERE "failure_count" >= 3;
