ALTER TABLE "prospects" ADD COLUMN "google_place_id" text;--> statement-breakpoint
ALTER TABLE "prospects" ADD CONSTRAINT "prospects_google_place_id_unique" UNIQUE("google_place_id");