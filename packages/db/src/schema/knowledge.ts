import { EMBEDDING_DIMENSIONS } from "@ai-asistan/shared";
import { index, integer, jsonb, pgTable, text, uuid, vector } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz, updatedAt } from "./_columns";
import { organizationId } from "./_tenant";
import { optionalLocationId } from "./locations";
import { knowledgeSourceStatus, knowledgeSourceType } from "./enums";

export const knowledgeSources = pgTable(
  "knowledge_sources",
  {
    id: id(),
    organizationId: organizationId(),
    // null = organization-wide source; set = location-specific
    locationId: optionalLocationId(),
    type: knowledgeSourceType("type").notNull(),
    title: text("title").notNull(),
    url: text("url"),
    // Extracted plain text; kept so sources can be re-chunked or re-embedded without fetching again
    content: text("content"),
    status: knowledgeSourceStatus("status").default("pending").notNull(),
    error: text("error"),
    contentHash: text("content_hash"),
    lastIndexedAt: timestamptz("last_indexed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("knowledge_sources_org_idx").on(t.organizationId)],
);

export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: id(),
    organizationId: organizationId(),
    // Copied from the source so vector search can filter without a join
    locationId: optionalLocationId(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => knowledgeSources.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    tokenCount: integer("token_count"),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("knowledge_chunks_org_idx").on(t.organizationId),
    index("knowledge_chunks_source_idx").on(t.sourceId),
    index("knowledge_chunks_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);
