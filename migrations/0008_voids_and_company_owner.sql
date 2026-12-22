ALTER TABLE "notification_destinations" ADD COLUMN "is_bookkeeper" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "void_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "void_requested_by" varchar;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "void_log" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "employees_one_owner_per_company" ON "employees" USING btree ("company_id") WHERE "employees"."role" = 'owner';