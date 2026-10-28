CREATE TABLE "locations" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"city" text,
	"country" char(2) DEFAULT 'TR' NOT NULL,
	"timezone" text DEFAULT 'Europe/Istanbul' NOT NULL,
	"working_hours" jsonb,
	"phone" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"slug" "plan" NOT NULL,
	"name_tr" text NOT NULL,
	"name_en" text NOT NULL,
	"currency" char(3) NOT NULL,
	"base_price_minor" integer NOT NULL,
	"included_locations" integer DEFAULT 1 NOT NULL,
	"extra_location_price_minor" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "trial_reports_org_kind_uq";--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "location_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "knowledge_sources" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "channel_connections" ADD COLUMN "location_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "location_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "location_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "location_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "metric_events" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "trial_reports" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "location_count" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "locations_org_idx" ON "locations" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "plans_slug_currency_uq" ON "plans" USING btree ("slug","currency");--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_sources" ADD CONSTRAINT "knowledge_sources_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_connections" ADD CONSTRAINT "channel_connections_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_events" ADD CONSTRAINT "metric_events_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trial_reports" ADD CONSTRAINT "trial_reports_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversations_location_idx" ON "conversations" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "appointments_location_starts_idx" ON "appointments" USING btree ("location_id","starts_at");--> statement-breakpoint
ALTER TABLE "business_profiles" DROP COLUMN "address";--> statement-breakpoint
ALTER TABLE "business_profiles" DROP COLUMN "working_hours";--> statement-breakpoint
ALTER TABLE "trial_reports" ADD CONSTRAINT "trial_reports_org_location_kind_uq" UNIQUE NULLS NOT DISTINCT("organization_id","location_id","kind");--> statement-breakpoint
-- Every organization has at least one location ("Ana şube"); backfill existing ones.
-- (Tables that gained a NOT NULL location_id above had no rows when this migration was written.)
INSERT INTO "locations" ("organization_id", "name", "country", "timezone")
SELECT o."id", 'Ana şube', o."country", o."timezone"
FROM "organizations" o
WHERE NOT EXISTS (SELECT 1 FROM "locations" l WHERE l."organization_id" = o."id");
