ALTER TABLE "prospects" ADD COLUMN "handover_token_hash" text;--> statement-breakpoint
ALTER TABLE "prospects" ADD COLUMN "handover_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prospects" ADD CONSTRAINT "prospects_handover_token_hash_unique" UNIQUE("handover_token_hash");