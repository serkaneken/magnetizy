import { pgEnum } from "drizzle-orm/pg-core";

export const orgStatus = pgEnum("org_status", ["trial", "active", "paused", "cancelled"]);
export const plan = pgEnum("plan", ["trial", "starter", "growth", "pro"]);
export const priceTier = pgEnum("price_tier", ["low", "medium", "high"]);
export const channel = pgEnum("channel", ["whatsapp", "instagram", "webchat"]);
export const connectionStatus = pgEnum("connection_status", ["pending", "active", "error", "disconnected"]);
export const iysStatus = pgEnum("iys_status", ["unknown", "approved", "rejected"]);
export const conversationStatus = pgEnum("conversation_status", ["open", "pending_human", "closed"]);
export const handledBy = pgEnum("handled_by", ["ai", "human"]);
export const messageRole = pgEnum("message_role", ["customer", "assistant", "staff", "system"]);
export const messageStatus = pgEnum("message_status", [
  "received",
  "pending_approval",
  "queued",
  "sent",
  "delivered",
  "read",
  "failed",
  "blocked",
]);
export const knowledgeSourceType = pgEnum("knowledge_source_type", ["url", "text", "pdf"]);
export const knowledgeSourceStatus = pgEnum("knowledge_source_status", [
  "pending",
  "processing",
  "ready",
  "failed",
]);
export const appointmentStatus = pgEnum("appointment_status", [
  "pending",
  "confirmed",
  "cancelled",
  "completed",
  "no_show",
]);
export const leadStatus = pgEnum("lead_status", ["new", "contacted", "won", "lost"]);
export const trialReportKind = pgEnum("trial_report_kind", ["baseline", "day3", "day7"]);
export const billingProvider = pgEnum("billing_provider", ["iyzico", "paddle"]);
export const subscriptionStatus = pgEnum("subscription_status", [
  "trialing",
  "active",
  "past_due",
  "cancelled",
  "refunded",
]);
export const invoiceStatus = pgEnum("invoice_status", ["pending", "paid", "failed", "refunded"]);
export const refundStatus = pgEnum("refund_status", ["requested", "processing", "completed", "rejected"]);
export const auditActorType = pgEnum("audit_actor_type", ["user", "system", "ai", "api"]);
export const prospectStatus = pgEnum("prospect_status", ["reached", "trial", "paid", "lost"]);
