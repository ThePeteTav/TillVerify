ALTER TABLE "employees" ADD COLUMN "totp_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "totp_secret" text;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "totp_last_step" integer;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "recovery_codes" jsonb DEFAULT '[]'::jsonb NOT NULL;