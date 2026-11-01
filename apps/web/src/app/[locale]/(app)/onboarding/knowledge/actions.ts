"use server";

import { getEmbeddingProvider } from "@ai-asistan/ai";
import { withTenant } from "@ai-asistan/db";
import {
  answerKnowledgeGap,
  createPdfSource,
  createTextSource,
  createUrlSource,
  deleteKnowledgeSource,
  dismissKnowledgeGap,
  enqueueIngest,
  gapAnswerSchema,
  MAX_SOURCE_CHARS,
  pdfToText,
  resetKnowledgeSource,
  searchKnowledge,
  textSourceSchema,
  urlSourceSchema,
  type KnowledgeMatch,
} from "@ai-asistan/engines/knowledge";
import { LOCALES } from "@ai-asistan/shared";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireOrganizationManager } from "@/lib/session";

export type KnowledgeActionState =
  | { ok: true }
  | { error: "invalid_url" | "invalid_text" | "invalid_pdf" | "pdf_no_text" | "queue_unavailable" }
  | null;

const localeSchema = z.enum(LOCALES);
const idSchema = z.uuid();
const MAX_PDF_BYTES = 10 * 1024 * 1024;

// Server Actions can't read the route's locale; the client binds it as the first argument
async function manager(rawLocale: string) {
  return requireOrganizationManager(localeSchema.parse(rawLocale));
}

/** Queues indexing after the source's transaction has committed, so the worker can read it. */
async function enqueue(organizationId: string, sourceId: string): Promise<KnowledgeActionState> {
  try {
    await enqueueIngest({ organizationId, sourceId });
  } catch (e) {
    // The source stays "pending" and can be retried from the list
    console.error("[knowledge] enqueue failed", e);
    refresh();
    return { error: "queue_unavailable" };
  }
  refresh();
  return { ok: true };
}

export async function addUrlSourceAction(
  rawLocale: string,
  _prev: KnowledgeActionState,
  formData: FormData,
): Promise<KnowledgeActionState> {
  const { tenant } = await manager(rawLocale);
  const parsed = urlSourceSchema.safeParse({ url: formData.get("url") });
  if (!parsed.success) return { error: "invalid_url" };
  const source = await withTenant(tenant, (db) => createUrlSource(db, parsed.data));
  return enqueue(tenant.organizationId, source.id);
}

export async function addTextSourceAction(
  rawLocale: string,
  _prev: KnowledgeActionState,
  formData: FormData,
): Promise<KnowledgeActionState> {
  const { tenant } = await manager(rawLocale);
  const parsed = textSourceSchema.safeParse({
    title: formData.get("title"),
    content: formData.get("content"),
  });
  if (!parsed.success) return { error: "invalid_text" };
  const source = await withTenant(tenant, (db) => createTextSource(db, parsed.data));
  return enqueue(tenant.organizationId, source.id);
}

export async function addPdfSourceAction(
  rawLocale: string,
  _prev: KnowledgeActionState,
  formData: FormData,
): Promise<KnowledgeActionState> {
  const { tenant } = await manager(rawLocale);
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_PDF_BYTES)
    return { error: "invalid_pdf" };

  // Parse before opening a transaction: PDF parsing can take a while
  let text: string;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") return { error: "invalid_pdf" };
    text = await pdfToText(bytes);
  } catch {
    return { error: "invalid_pdf" };
  }
  // Scanned PDFs have no text layer; OCR is out of scope for now
  if (text.length < 20) return { error: "pdf_no_text" };

  const title = file.name.replace(/\.pdf$/i, "").trim() || "PDF";
  const source = await withTenant(tenant, (db) =>
    createPdfSource(db, { title, content: text.slice(0, MAX_SOURCE_CHARS) }),
  );
  return enqueue(tenant.organizationId, source.id);
}

export async function deleteSourceAction(rawLocale: string, sourceId: string): Promise<void> {
  const { tenant } = await manager(rawLocale);
  await withTenant(tenant, (db) => deleteKnowledgeSource(db, idSchema.parse(sourceId)));
  refresh();
}

export async function retrySourceAction(rawLocale: string, sourceId: string): Promise<KnowledgeActionState> {
  const { tenant } = await manager(rawLocale);
  const id = idSchema.parse(sourceId);
  const found = await withTenant(tenant, (db) => resetKnowledgeSource(db, id));
  if (!found) return null;
  return enqueue(tenant.organizationId, id);
}

export async function searchKnowledgeAction(rawLocale: string, query: string): Promise<KnowledgeMatch[]> {
  const { tenant } = await manager(rawLocale);
  const q = z.string().trim().min(2).max(300).safeParse(query);
  if (!q.success) return [];
  // Embed outside the transaction: it is an HTTP call when Voyage is configured
  const embedder = getEmbeddingProvider();
  const [embedding] = await embedder.embed([q.data], "query");
  if (!embedding) return [];
  return withTenant(tenant, (db, tx) =>
    searchKnowledge(db, tx, {
      embedding,
      model: embedder.model,
      minScore: embedder.minRelevance,
      limit: 3,
    }),
  );
}

/** The owner answers a question the assistant could not; the answer is indexed like any source. */
export async function answerGapAction(rawLocale: string, input: unknown): Promise<KnowledgeActionState> {
  const { tenant } = await manager(rawLocale);
  const parsed = gapAnswerSchema.safeParse(input);
  if (!parsed.success) return { error: "invalid_text" };
  const sourceId = await withTenant(tenant, (db) => answerKnowledgeGap(db, parsed.data));
  if (!sourceId) {
    refresh();
    return { ok: true };
  }
  return enqueue(tenant.organizationId, sourceId);
}

export async function dismissGapAction(rawLocale: string, id: string): Promise<KnowledgeActionState> {
  const { tenant } = await manager(rawLocale);
  if (!idSchema.safeParse(id).success) return { error: "invalid_text" };
  await withTenant(tenant, (db) => dismissKnowledgeGap(db, id));
  refresh();
  return { ok: true };
}
