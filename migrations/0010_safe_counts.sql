CREATE TABLE "safe_counts" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"company_id" integer NOT NULL,
	"counted_by" varchar NOT NULL,
	"counted_by_name" text NOT NULL,
	"counts" jsonb NOT NULL,
	"total" numeric(10, 2) NOT NULL,
	"expected" numeric(10, 2) NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "safe_settings" jsonb;--> statement-breakpoint
CREATE INDEX "safe_counts_store_idx" ON "safe_counts" USING btree ("store_id");