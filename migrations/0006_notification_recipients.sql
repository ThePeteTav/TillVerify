CREATE TABLE "notification_log" (
	"key" text PRIMARY KEY NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "notification_settings" (
	"company_id" integer PRIMARY KEY NOT NULL,
	"dm_service" text DEFAULT 'teams' NOT NULL,
	"dm_webhook" text,
	"dm_webhook_hint" varchar,
	"slack_token" text,
	"slack_token_hint" varchar,
	"time_zone" varchar DEFAULT 'America/Chicago' NOT NULL,
	"reminder_time" varchar DEFAULT '10:00' NOT NULL,
	"overdue_time" varchar DEFAULT '17:00' NOT NULL,
	"close_by_time" varchar DEFAULT '20:00' NOT NULL,
	"manager_events" jsonb DEFAULT '["verify_needed","count_off","reminder","deposit_off"]'::jsonb NOT NULL,
	"templates" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"dm_last_sent_at" timestamp,
	"dm_last_error" text
);
--> statement-breakpoint
ALTER TABLE "notification_destinations" ALTER COLUMN "webhook" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_destinations" ALTER COLUMN "webhook_hint" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "email" varchar;--> statement-breakpoint
ALTER TABLE "notification_destinations" ADD COLUMN "email" varchar;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "open_days" jsonb DEFAULT '[1,2,3,4,5]'::jsonb NOT NULL;