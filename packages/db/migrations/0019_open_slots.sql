CREATE TABLE "open_slots" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"catalog_item_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "open_slot_id" uuid;--> statement-breakpoint
ALTER TABLE "open_slots" ADD CONSTRAINT "open_slots_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_slots" ADD CONSTRAINT "open_slots_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_slots" ADD CONSTRAINT "open_slots_catalog_item_id_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."catalog_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "open_slots_location_starts_idx" ON "open_slots" USING btree ("location_id","starts_at");--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_open_slot_id_open_slots_id_fk" FOREIGN KEY ("open_slot_id") REFERENCES "public"."open_slots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_slots" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "open_slots" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "open_slots"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
