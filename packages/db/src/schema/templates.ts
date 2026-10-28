import { jsonb, pgTable, smallint, text, boolean, integer, uuid, index } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns";
import { priceTier } from "./enums";

/** Global (non-tenant) catalog: sector groups. */
export const sectorGroups = pgTable("sector_groups", {
  id: id(),
  slug: text("slug").notNull().unique(),
  nameTr: text("name_tr").notNull(),
  nameEn: text("name_en").notNull(),
  description: text("description"),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export interface OnboardingQuestion {
  key: string;
  labelTr: string;
  labelEn: string;
  type: "text" | "textarea" | "hours" | "catalog" | "select";
  required: boolean;
  options?: string[];
}

export interface KpiDefinition {
  key: string;
  labelTr: string;
  labelEn: string;
  metricEvent: string;
  aggregation: "count" | "sum" | "avg" | "median";
}

/**
 * Global (non-tenant) catalog: one row per idea from docs/AI_Hizmet_Fikirleri.xlsx.
 * Spreadsheet-sourced columns are overwritten on re-import; the AI configuration
 * columns (systemPrompt, onboardingQuestions, ...) are curated in-app and preserved.
 */
export const sectorTemplates = pgTable(
  "sector_templates",
  {
    id: id(),
    code: integer("code").notNull().unique(),
    engine: smallint("engine").notNull(),
    sectorGroupId: uuid("sector_group_id")
      .notNull()
      .references(() => sectorGroups.id),
    sector: text("sector").notNull(),
    name: text("name").notNull(),
    painPoint: text("pain_point").notNull(),
    aiAction: text("ai_action").notNull(),
    trialWin: text("trial_win").notNull(),
    kpi: text("kpi").notNull(),
    priceTier: priceTier("price_tier").notNull(),
    difficulty: smallint("difficulty").notNull(),
    complianceNotes: text("compliance_notes").notNull(),

    systemPrompt: text("system_prompt"),
    onboardingQuestions: jsonb("onboarding_questions").$type<OnboardingQuestion[]>().default([]).notNull(),
    enabledModules: jsonb("enabled_modules").$type<string[]>().default([]).notNull(),
    kpiDefinitions: jsonb("kpi_definitions").$type<KpiDefinition[]>().default([]).notNull(),
    forbiddenTopics: jsonb("forbidden_topics").$type<string[]>().default([]).notNull(),
    isActive: boolean("is_active").default(true).notNull(),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("sector_templates_group_idx").on(t.sectorGroupId),
    index("sector_templates_engine_idx").on(t.engine),
  ],
);
