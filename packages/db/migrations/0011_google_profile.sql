ALTER TABLE "business_profiles" ADD COLUMN "google_place_id" text;--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "google_profile" jsonb;--> statement-breakpoint
ALTER TABLE "prospects" ADD COLUMN "google_profile" jsonb;