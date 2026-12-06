DROP INDEX "invoices_dossier_invoice_uniq";--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "refund_id" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "dispute_id" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_dispute_id_disputes_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."disputes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_dossier_active_invoice_uniq" ON "invoices" USING btree ("dossier_id") WHERE "invoices"."kind" = 'invoice' AND "invoices"."cancelled_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_refund_uniq" ON "invoices" USING btree ("refund_id") WHERE "invoices"."refund_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_dispute_uniq" ON "invoices" USING btree ("dispute_id") WHERE "invoices"."dispute_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "invoices_credits_idx" ON "invoices" USING btree ("credits_invoice_id");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_kind_credits_check" CHECK (("invoices"."kind" = 'invoice' AND "invoices"."credits_invoice_id" IS NULL AND "invoices"."refund_id" IS NULL AND "invoices"."dispute_id" IS NULL)
        OR ("invoices"."kind" = 'credit_note' AND "invoices"."credits_invoice_id" IS NOT NULL AND "invoices"."cancelled_at" IS NULL));