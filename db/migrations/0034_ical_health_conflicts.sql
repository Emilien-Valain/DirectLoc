ALTER TABLE "ical_blocks" ADD COLUMN "alerted_booking_id" uuid;--> statement-breakpoint
ALTER TABLE "ical_sources" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "ical_sources" ADD COLUMN "failure_count" integer DEFAULT 0 NOT NULL;