ALTER TABLE "store_groups" ADD COLUMN "paused_at" timestamp;--> statement-breakpoint
ALTER TABLE "store_groups" ADD COLUMN "setup_done" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "paused_at" timestamp;