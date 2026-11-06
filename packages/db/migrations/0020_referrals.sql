CREATE TABLE "referrals" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"referrer_contact_id" uuid NOT NULL,
	"friend_contact_id" uuid NOT NULL,
	"friend_phone_hash" text NOT NULL,
	"appointment_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"earned_at" timestamp with time zone,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "referral_friend_reward" text;--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "referral_referrer_reward" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "referral_code" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "phone_hash" text;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_contact_id_contacts_id_fk" FOREIGN KEY ("referrer_contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_friend_contact_id_contacts_id_fk" FOREIGN KEY ("friend_contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "public"."appointments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "referrals_org_friend_phone_uq" ON "referrals" USING btree ("organization_id","friend_phone_hash");--> statement-breakpoint
CREATE INDEX "referrals_referrer_idx" ON "referrals" USING btree ("referrer_contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_org_referral_code_uq" ON "contacts" USING btree ("organization_id","referral_code") WHERE "contacts"."referral_code" is not null;--> statement-breakpoint
ALTER TABLE "referrals" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "referrals" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "referrals"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
