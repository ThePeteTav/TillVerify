CREATE TABLE "employee_stores" (
	"employee_id" varchar NOT NULL,
	"store_id" integer NOT NULL,
	CONSTRAINT "employee_stores_employee_id_store_id_pk" PRIMARY KEY("employee_id","store_id")
);
--> statement-breakpoint
CREATE TABLE "vendor_checks" (
	"id" serial PRIMARY KEY NOT NULL,
	"reconciliation_id" integer NOT NULL,
	"check_date" text NOT NULL,
	"check_number" text NOT NULL,
	"name" text NOT NULL,
	"amount" numeric(10, 2) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "employees" DROP CONSTRAINT "employees_login_id_unique";--> statement-breakpoint
ALTER TABLE "stores" DROP CONSTRAINT "stores_name_unique";--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "company_id" integer;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "company_id" integer;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "needs_review" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "check_mismatch_override" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "verification_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "verified_at" timestamp;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "verified_by" varchar;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "verified_by_name" text;--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "verify_count1" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "verify_count2" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "reconciliations" ADD COLUMN "verification_note" text;--> statement-breakpoint
ALTER TABLE "store_groups" ADD COLUMN "slug" varchar;--> statement-breakpoint
ALTER TABLE "store_groups" ADD COLUMN "logo" text;--> statement-breakpoint
ALTER TABLE "store_groups" ADD COLUMN "primary_color" varchar DEFAULT '#1e5fb4' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_groups" ADD COLUMN "created_at" timestamp DEFAULT now();--> statement-breakpoint
-- ---- Convert existing data: store groups become companies ----
-- Link name for each existing group (lowercase letters/numbers/dashes); a number is added only if two collide.
UPDATE "store_groups" g SET "slug" = x.slug FROM (
  SELECT id,
    CASE WHEN rn > 1 THEN base || '-' || rn ELSE base END AS slug
  FROM (
    SELECT id,
      COALESCE(NULLIF(trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')), ''), 'company') AS base,
      row_number() OVER (PARTITION BY COALESCE(NULLIF(trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')), ''), 'company') ORDER BY id) AS rn
    FROM "store_groups"
  ) t
) x WHERE g."id" = x."id";--> statement-breakpoint
-- Stores without a group, and employees who are not the platform owner, need a company to live in.
INSERT INTO "store_groups" ("name", "slug")
SELECT 'Default Company', 'company-' || substr(md5(random()::text), 1, 6)
WHERE EXISTS (SELECT 1 FROM "stores" WHERE "group_id" IS NULL)
   OR EXISTS (SELECT 1 FROM "employees" WHERE "role" <> 'admin')
ON CONFLICT ("name") DO NOTHING;--> statement-breakpoint
UPDATE "stores" SET "group_id" = (SELECT "id" FROM "store_groups" WHERE "name" = 'Default Company') WHERE "group_id" IS NULL;--> statement-breakpoint
-- Existing 'admin' accounts become the platform owner (no company). Everyone else joins their store's company.
UPDATE "employees" e SET "company_id" = COALESCE(
  (SELECT s."group_id" FROM "stores" s WHERE s."id" = e."store_id"),
  (SELECT "id" FROM "store_groups" WHERE "name" = 'Default Company')
) WHERE e."role" <> 'admin';--> statement-breakpoint
INSERT INTO "employee_stores" ("employee_id", "store_id")
SELECT "id", "store_id" FROM "employees" WHERE "store_id" IS NOT NULL AND "role" <> 'admin'
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "reconciliations" r SET "company_id" = (SELECT s."group_id" FROM "stores" s WHERE s."id" = r."store_id");--> statement-breakpoint
-- Records from before morning verification existed should not flood the review list.
UPDATE "reconciliations" SET "verification_status" = 'not_required';--> statement-breakpoint
ALTER TABLE "store_groups" ALTER COLUMN "slug" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "vendor_checks_reconciliation_idx" ON "vendor_checks" USING btree ("reconciliation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "employees_platform_login_unique" ON "employees" USING btree ("login_id") WHERE "employees"."company_id" IS NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_login_unique" UNIQUE("company_id","login_id");--> statement-breakpoint
ALTER TABLE "store_groups" ADD CONSTRAINT "store_groups_slug_unique" UNIQUE("slug");--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_company_name_unique" UNIQUE("group_id","name");
