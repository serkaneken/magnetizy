import { HashingEmbeddingProvider } from "@ai-asistan/ai";
import { withTenant, type TenantContext } from "@ai-asistan/db";
import { knowledgeSources } from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, resetTenants } from "@ai-asistan/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  createTextSource,
  createUrlSource,
  FetchPageError,
  ingestKnowledgeSource,
  listKnowledgeSources,
  searchKnowledge,
} from "../src/knowledge";

const embedder = new HashingEmbeddingProvider();
const all = (organizationId: string): TenantContext => ({ organizationId, locationScope: "all" });

async function search(ctx: TenantContext, query: string) {
  const [embedding] = await embedder.embed([query]);
  return withTenant(
    ctx,
    (db, tx) =>
      searchKnowledge(db, tx, {
        embedding: embedding!,
        model: embedder.model,
        minScore: embedder.minRelevance,
        limit: 3,
      }),
    appDb,
  );
}

describe("knowledge ingestion and search", () => {
  let a: TenantContext;
  let b: TenantContext;

  beforeEach(async () => {
    await resetTenants();
    a = all((await createOrg("org-a")).id);
    b = all((await createOrg("org-b")).id);
  });

  afterAll(closeAll);

  it("indexes a text source and finds the matching chunk", async () => {
    const source = await withTenant(
      a,
      (db) =>
        createTextSource(db, {
          title: "SSS",
          content:
            "Fiyatlarımız: saç kesimi 350 TL, fön 200 TL.\n\nOtoparkımız binanın arkasındadır, ücretsizdir.\n\nPazar günleri kapalıyız.",
        }),
      appDb,
    );

    expect(await ingestKnowledgeSource(a, source.id, { embedder, db: appDb })).toEqual({
      status: "ready",
      chunks: 1,
    });

    const [hit] = await search(a, "otopark var mı");
    expect(hit?.sourceTitle).toBe("SSS");
    expect(hit?.content).toContain("Otoparkımız");

    const [listed] = await withTenant(a, (db, tx) => listKnowledgeSources(db, tx), appDb);
    expect(listed).toMatchObject({ status: "ready", chunkCount: 1, title: "SSS" });
  });

  it("returns nothing when no chunk is relevant enough", async () => {
    const source = await withTenant(
      a,
      (db) =>
        createTextSource(db, { title: "SSS", content: "Otoparkımız binanın arkasında ve ücretsizdir." }),
      appDb,
    );
    await ingestKnowledgeSource(a, source.id, { embedder, db: appDb });
    expect(await search(a, "gelin başı fiyatı")).toEqual([]);
    expect(await search(a, "otopark var mı")).toHaveLength(1);
  });

  it("never returns another organization's chunks", async () => {
    const source = await withTenant(
      b,
      (db) => createTextSource(db, { title: "B", content: "Organizasyon B'nin gizli fiyat listesi burada." }),
      appDb,
    );
    await ingestKnowledgeSource(b, source.id, { embedder, db: appDb });

    expect(await search(a, "gizli fiyat listesi")).toEqual([]);
    expect(await search(b, "gizli fiyat listesi")).toHaveLength(1);
  });

  it("fetches URL sources, takes the page title and re-indexes without duplicates", async () => {
    const source = await withTenant(a, (db) => createUrlSource(db, { url: "https://salon.example" }), appDb);
    const fetchPage = async (url: string) => ({
      url,
      contentType: "html" as const,
      body: "<title>Yıldız Kuaför</title><body><p>Gelin başı paketi 2.500 TL.</p></body>",
    });

    await ingestKnowledgeSource(a, source.id, { embedder, fetchPage, db: appDb });
    await ingestKnowledgeSource(a, source.id, { embedder, fetchPage, db: appDb });

    const hits = await search(a, "gelin başı");
    expect(hits).toHaveLength(1);
    expect(hits[0]?.sourceTitle).toBe("Yıldız Kuaför");
  });

  it("records why a source failed", async () => {
    const source = await withTenant(a, (db) => createUrlSource(db, { url: "https://down.example" }), appDb);
    const result = await ingestKnowledgeSource(a, source.id, {
      embedder,
      db: appDb,
      fetchPage: async () => {
        throw new FetchPageError("http_error");
      },
    });
    expect(result).toEqual({ status: "failed", error: "http_error" });

    const [row] = await withTenant(
      a,
      (db) => db.select(knowledgeSources, eq(knowledgeSources.id, source.id)),
      appDb,
    );
    expect(row).toMatchObject({ status: "failed", error: "http_error" });
  });

  it("ignores chunks embedded by a different model", async () => {
    const source = await withTenant(
      a,
      (db) => createTextSource(db, { title: "SSS", content: "Kartla ödeme kabul ediyoruz, taksit yok." }),
      appDb,
    );
    await ingestKnowledgeSource(a, source.id, { embedder, db: appDb });
    const [embedding] = await embedder.embed(["kartla ödeme"]);
    const hits = await withTenant(
      a,
      (db, tx) => searchKnowledge(db, tx, { embedding: embedding!, model: "voyage-3.5" }),
      appDb,
    );
    expect(hits).toEqual([]);
  });

  it("does nothing for a source of another organization", async () => {
    const source = await withTenant(
      b,
      (db) => createTextSource(db, { title: "B", content: "Bu kaynak yalnızca B organizasyonuna ait." }),
      appDb,
    );
    expect(await ingestKnowledgeSource(a, source.id, { embedder, db: appDb })).toEqual({ status: "missing" });
  });
});
