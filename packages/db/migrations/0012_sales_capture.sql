ALTER TABLE "business_profiles" ADD COLUMN "follow_up_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "upsell_item_id" uuid;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "follow_up_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "customer_name" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "phone_encrypted" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "service_summary" text;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_upsell_item_id_catalog_items_id_fk" FOREIGN KEY ("upsell_item_id") REFERENCES "public"."catalog_items"("id") ON DELETE set null ON UPDATE no action;