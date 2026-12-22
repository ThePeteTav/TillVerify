CREATE TABLE "notification_destinations" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_id" integer NOT NULL,
	"name" varchar NOT NULL,
	"kind" text NOT NULL,
	"webhook" text NOT NULL,
	"webhook_hint" varchar NOT NULL,
	"events" jsonb NOT NULL,
	"store_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"include_amounts" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_sent_at" timestamp,
	"last_error" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "notification_destinations_company_idx" ON "notification_destinations" USING btree ("company_id");