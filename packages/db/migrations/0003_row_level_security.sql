-- Row Level Security: the second lock behind scopedDb().
-- Tenant context is set per transaction by withTenant() (packages/db/src/tenant.ts):
--   app.current_org_id  - uuid of the active organization
--   app.location_scope  - 'all' or a comma-separated list of location uuids
-- Unset context => no rows visible and no writes allowed.
CREATE FUNCTION app_current_org_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.current_org_id', true), '')::uuid $$;
--> statement-breakpoint
-- Null location = organization-wide row, visible to every member of the tenant.
CREATE FUNCTION app_location_allowed(loc uuid) RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT loc IS NULL
      OR current_setting('app.location_scope', true) = 'all'
      OR loc = ANY (string_to_array(nullif(current_setting('app.location_scope', true), 'all'), ',')::uuid[])
  $$;
--> statement-breakpoint
-- Privileges. app_user: DML on tenant tables (RLS-filtered), read-only on global catalogs,
-- no access to the founder's prospects, append-only audit log.
GRANT USAGE ON SCHEMA public TO app_user, app_system;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user, app_system;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user, app_system;
--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON sector_groups, sector_templates, plans FROM app_user;
--> statement-breakpoint
REVOKE ALL ON prospects FROM app_user;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON audit_logs FROM app_user;
--> statement-breakpoint
ALTER TABLE "locations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "locations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "locations"
  USING (organization_id = app_current_org_id() AND app_location_allowed(id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(id));
--> statement-breakpoint
ALTER TABLE "business_profiles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "business_profiles" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "business_profiles"
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
ALTER TABLE "contacts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "contacts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "contacts"
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
ALTER TABLE "automations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "automations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "automations"
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "subscriptions"
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "invoices" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "invoices"
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
ALTER TABLE "refunds" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "refunds" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "refunds"
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
ALTER TABLE "catalog_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "catalog_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "catalog_items"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
--> statement-breakpoint
ALTER TABLE "knowledge_sources" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "knowledge_sources" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "knowledge_sources"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "knowledge_chunks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "knowledge_chunks"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
--> statement-breakpoint
ALTER TABLE "channel_connections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "channel_connections" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "channel_connections"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
--> statement-breakpoint
ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "conversations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "conversations"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
--> statement-breakpoint
ALTER TABLE "appointments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "appointments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "appointments"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
--> statement-breakpoint
ALTER TABLE "leads" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leads" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "leads"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
--> statement-breakpoint
ALTER TABLE "metric_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "metric_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "metric_events"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
--> statement-breakpoint
ALTER TABLE "trial_reports" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "trial_reports" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "trial_reports"
  USING (organization_id = app_current_org_id() AND app_location_allowed(location_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_location_allowed(location_id));
--> statement-breakpoint
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "messages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Messages inherit their conversation's location scope (the subquery is itself RLS-filtered).
CREATE POLICY tenant_isolation ON "messages"
  USING (
    organization_id = app_current_org_id()
    AND EXISTS (SELECT 1 FROM conversations c WHERE c.id = conversation_id)
  )
  WITH CHECK (
    organization_id = app_current_org_id()
    AND EXISTS (SELECT 1 FROM conversations c WHERE c.id = conversation_id)
  );
--> statement-breakpoint
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Tenants read and append their own audit trail; platform rows (null org) are system-only.
CREATE POLICY tenant_read ON "audit_logs" FOR SELECT
  USING (organization_id = app_current_org_id());
--> statement-breakpoint
CREATE POLICY tenant_append ON "audit_logs" FOR INSERT
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
-- memberships.location_ids has no FK; drop a deleted location from every membership.
CREATE FUNCTION remove_location_from_memberships() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    UPDATE memberships
      SET location_ids = array_remove(location_ids, OLD.id)
      WHERE organization_id = OLD.organization_id AND OLD.id = ANY (location_ids);
    RETURN OLD;
  END;
  $$;
--> statement-breakpoint
CREATE TRIGGER locations_remove_from_memberships
  AFTER DELETE ON "locations"
  FOR EACH ROW EXECUTE FUNCTION remove_location_from_memberships();
