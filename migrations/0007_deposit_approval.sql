ALTER TABLE "reconciliations" ADD COLUMN "approved_at" timestamp;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "approved_by" varchar;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "approved_by_name" text;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "approved_amount" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "approval_reason" text;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "approval_note" text;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "change_log" jsonb DEFAULT '[]'::jsonb NOT NULL;