import { boolean, index, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns";
import { organizationId } from "./_tenant";

/** Engine 7 rules: trigger -> action. Configs are validated with zod in packages/engines. */
export const automations = pgTable(
  "automations",
  {
    id: id(),
    organizationId: organizationId(),
    name: text("name").notNull(),
    trigger: text("trigger").notNull(),
    triggerConfig: jsonb("trigger_config").$type<Record<string, unknown>>().default({}).notNull(),
    action: text("action").notNull(),
    actionConfig: jsonb("action_config").$type<Record<string, unknown>>().default({}).notNull(),
    // Marketing automations require consentMarketing + IYS approval (enforced in channel layer)
    isMarketing: boolean("is_marketing").default(false).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("automations_org_idx").on(t.organizationId)],
);
