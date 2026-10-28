ALTER TABLE "organizations" ADD COLUMN "is_demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "brand_color" text;--> statement-breakpoint
ALTER TABLE "prospects" ADD COLUMN "demo_organization_id" uuid;--> statement-breakpoint
ALTER TABLE "prospects" ADD CONSTRAINT "prospects_demo_organization_id_organizations_id_fk" FOREIGN KEY ("demo_organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;