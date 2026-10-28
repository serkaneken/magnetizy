-- Inbound messages (public webchat, later WhatsApp/Instagram webhooks) arrive without a tenant
-- context. This narrow policy lets a transaction that sets app.channel_lookup to
-- "<channel>:<external_id>" see exactly that one connection row, so the message can be routed
-- to its organization and location. Nothing else becomes visible: every other table still
-- requires app.current_org_id. Webchat external ids are unguessable random keys.
CREATE POLICY channel_route_lookup ON "channel_connections" FOR SELECT
  USING (current_setting('app.channel_lookup', true) = channel::text || ':' || external_id);
