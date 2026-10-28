import { inOrder } from "../in-order";
import { chunkText, type EmbeddingProvider } from "@ai-asistan/ai";
import {
  getDb,
  withTenant,
  type Database,
  type Queryable,
  type ScopedDb,
  type TenantContext,
} from "@ai-asistan/db";
import { knowledgeChunks, knowledgeSources } from "@ai-asistan/db/schema";
import { and, cosineDistance, count, eq, isNull, or, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { z } from "zod";
import { htmlToText } from "./extract";
import { FetchPageError, fetchPublicPage, parsePublicUrl, type FetchedPage } from "./safe-fetch";

export const MAX_SOURCE_CHARS = 200_000;

export const textSourceSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(20).max(MAX_SOURCE_CHARS),
});

export const urlSourceSchema = z.object({
  url: z
    .string()
    .trim()
    .max(2000)
    // People type "salonum.com"; assume https
    .transform((u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`))
    .refine((u) => {
      try {
        parsePublicUrl(u);
        return true;
      } catch {
        return false;
      }
    }),
});

/** Why a source could not be indexed; shown to the user, so codes, not raw errors. */
export type IngestErrorCode = FetchPageError["code"] | "empty_content" | "embedding_failed";

function inserted<T>(row: T | undefined): T {
  if (!row) throw new Error("insert returned no row");
  return row;
}

export async function createTextSource(db: ScopedDb, input: z.output<typeof textSourceSchema>) {
  const [source] = await db.insert(knowledgeSources, {
    type: "text",
    title: input.title,
    content: input.content,
  });
  return inserted(source);
}

/** PDFs are converted to text on upload; the file itself is not stored. */
export async function createPdfSource(db: ScopedDb, input: { title: string; content: string }) {
  const [source] = await db.insert(knowledgeSources, {
    type: "pdf",
    title: input.title.slice(0, 200),
    content: input.content.slice(0, MAX_SOURCE_CHARS),
  });
  return inserted(source);
}

export async function createUrlSource(db: ScopedDb, input: z.output<typeof urlSourceSchema>) {
  const [source] = await db.insert(knowledgeSources, {
    type: "url",
    url: input.url,
    title: new URL(input.url).hostname,
  });
  return inserted(source);
}

export async function listKnowledgeSources(db: ScopedDb, tx: Queryable) {
  const [sources, counts] = await inOrder([
    () => db.select(knowledgeSources),
    () =>
      tx
        .select({ sourceId: knowledgeChunks.sourceId, chunks: count() })
        .from(knowledgeChunks)
        .where(eq(knowledgeChunks.organizationId, db.organizationId))
        .groupBy(knowledgeChunks.sourceId),
  ]);
  const chunkCount = new Map(counts.map((c) => [c.sourceId, c.chunks]));
  return sources
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map(({ content, ...s }) => ({
      ...s,
      chunkCount: chunkCount.get(s.id) ?? 0,
      preview: content ? content.slice(0, 280) : null,
    }));
}

export async function deleteKnowledgeSource(db: ScopedDb, id: string): Promise<boolean> {
  const deleted = await db.delete(knowledgeSources, eq(knowledgeSources.id, id));
  return deleted.length > 0;
}

/** Puts a failed or stale source back in the queue; returns false if it doesn't exist. */
export async function resetKnowledgeSource(db: ScopedDb, id: string): Promise<boolean> {
  const rows = await db.update(
    knowledgeSources,
    { status: "pending", error: null },
    eq(knowledgeSources.id, id),
  );
  return rows.length > 0;
}

export interface IngestDeps {
  embedder: EmbeddingProvider;
  fetchPage?: (url: string) => Promise<FetchedPage>;
  db?: Database;
}

/**
 * Turns a source into searchable chunks. Runs in the worker. Follows the tenant rule:
 * read in one short transaction, fetch and embed outside any transaction, write in another.
 */
export async function ingestKnowledgeSource(
  ctx: TenantContext,
  sourceId: string,
  { embedder, fetchPage = fetchPublicPage, db: database = getDb() }: IngestDeps,
): Promise<
  { status: "ready"; chunks: number } | { status: "failed"; error: IngestErrorCode } | { status: "missing" }
> {
  const source = await withTenant(
    ctx,
    async (db) => {
      const [row] = await db.update(
        knowledgeSources,
        { status: "processing", error: null },
        eq(knowledgeSources.id, sourceId),
      );
      return row;
    },
    database,
  );
  if (!source) return { status: "missing" };

  const fail = async (error: IngestErrorCode) => {
    await withTenant(
      ctx,
      (db) => db.update(knowledgeSources, { status: "failed", error }, eq(knowledgeSources.id, sourceId)),
      database,
    );
    return { status: "failed" as const, error };
  };

  let content = source.content ?? "";
  let title = source.title;
  if (source.type === "url" && source.url) {
    try {
      const page = await fetchPage(source.url);
      if (page.contentType === "html") {
        const extracted = htmlToText(page.body);
        content = extracted.text;
        title = extracted.title?.slice(0, 200) || title;
      } else {
        content = page.body;
      }
    } catch (e) {
      if (e instanceof FetchPageError) return fail(e.code);
      throw e;
    }
  }
  content = content.slice(0, MAX_SOURCE_CHARS);

  const chunks = chunkText(content);
  if (!chunks.length) return fail("empty_content");

  let embeddings: number[][];
  try {
    embeddings = await embedder.embed(chunks, "document");
  } catch (e) {
    console.error("[knowledge] embedding failed", e);
    return fail("embedding_failed");
  }

  await withTenant(
    ctx,
    async (db) => {
      await db.delete(knowledgeChunks, eq(knowledgeChunks.sourceId, sourceId));
      await db.insert(
        knowledgeChunks,
        chunks.map((chunk, i) => ({
          sourceId,
          locationId: source.locationId,
          chunkIndex: i,
          content: chunk,
          embedding: embeddings[i],
          metadata: { embeddingModel: embedder.model },
        })),
      );
      await db.update(
        knowledgeSources,
        {
          status: "ready",
          error: null,
          title,
          content,
          contentHash: createHash("sha256").update(content).digest("hex"),
          lastIndexedAt: new Date(),
        },
        eq(knowledgeSources.id, sourceId),
      );
    },
    database,
  );
  return { status: "ready", chunks: chunks.length };
}

export interface KnowledgeMatch {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  content: string;
  score: number;
}

/**
 * Nearest chunks to a query embedding. Organization-wide chunks always apply; location-specific
 * ones only for that location. Only chunks from the current embedding model are comparable.
 */
export async function searchKnowledge(
  db: ScopedDb,
  tx: Queryable,
  input: {
    embedding: number[];
    model: string;
    locationId?: string | null;
    limit?: number;
    /** Chunks less similar than this are left out, so "nothing found" stays possible. */
    minScore?: number;
  },
): Promise<KnowledgeMatch[]> {
  const distance = cosineDistance(knowledgeChunks.embedding, input.embedding);
  const rows = await tx
    .select({
      chunkId: knowledgeChunks.id,
      sourceId: knowledgeChunks.sourceId,
      sourceTitle: knowledgeSources.title,
      content: knowledgeChunks.content,
      score: sql<number>`1 - (${distance})`,
    })
    .from(knowledgeChunks)
    .innerJoin(knowledgeSources, eq(knowledgeSources.id, knowledgeChunks.sourceId))
    .where(
      and(
        eq(knowledgeChunks.organizationId, db.organizationId),
        eq(knowledgeSources.status, "ready"),
        sql`${knowledgeChunks.metadata}->>'embeddingModel' = ${input.model}`,
        sql`${distance} <= ${1 - (input.minScore ?? 0)}`,
        input.locationId
          ? or(isNull(knowledgeChunks.locationId), eq(knowledgeChunks.locationId, input.locationId))
          : isNull(knowledgeChunks.locationId),
      ),
    )
    .orderBy(distance)
    .limit(input.limit ?? 5);
  return rows.map((r) => ({ ...r, score: Number(r.score) }));
}
