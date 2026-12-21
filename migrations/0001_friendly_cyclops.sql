CREATE TABLE "store_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar NOT NULL,
	CONSTRAINT "store_groups_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "stores" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar NOT NULL,
	"group_id" integer,
	"starting_cash" numeric(10, 2) DEFAULT '200.00' NOT NULL,
	"tolerance" numeric(10, 2) DEFAULT '5.00' NOT NULL,
	"require_manager_approval" boolean DEFAULT true NOT NULL,
	"google_sheet_id" text,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "stores_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "login_id" varchar;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "store_id" integer;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "store_id" integer;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "store_name" text;--> statement-breakpoint
-- Carry the old global settings over into a first store so nothing is lost.
INSERT INTO "stores" ("name", "starting_cash", "tolerance", "require_manager_approval", "google_sheet_id")
SELECT 'Main Store', "starting_cash", "tolerance", "require_manager_approval", "google_sheet_id" FROM "settings" ORDER BY "id" LIMIT 1;--> statement-breakpoint
INSERT INTO "stores" ("name") SELECT 'Main Store' WHERE NOT EXISTS (SELECT 1 FROM "stores");--> statement-breakpoint
UPDATE "employees" SET "store_id" = (SELECT "id" FROM "stores" ORDER BY "id" LIMIT 1);--> statement-breakpoint
UPDATE "reconciliations" SET "store_id" = (SELECT "id" FROM "stores" ORDER BY "id" LIMIT 1), "store_name" = 'Main Store';--> statement-breakpoint
-- Existing employees get sequential IDs (1, 2, ...); editable later in Admin.
UPDATE "employees" e SET "login_id" = n.rn::text FROM (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS rn FROM "employees") n WHERE e."id" = n."id";--> statement-breakpoint
ALTER TABLE "employees" ALTER COLUMN "login_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "starting_cash";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "tolerance";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "require_manager_approval";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "google_sheet_id";--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_login_id_unique" UNIQUE("login_id");
