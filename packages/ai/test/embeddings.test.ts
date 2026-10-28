import { EMBEDDING_DIMENSIONS } from "@ai-asistan/shared";
import { describe, expect, it, vi } from "vitest";
import { getEmbeddingProvider, HashingEmbeddingProvider, VoyageEmbeddingProvider } from "../src/embeddings";

const cosine = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0);

describe("HashingEmbeddingProvider", () => {
  const provider = new HashingEmbeddingProvider();

  it("returns normalized vectors of the database size", async () => {
    const [v] = await provider.embed(["Saç kesimi kaç para?"]);
    expect(v).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(cosine(v!, v!)).toBeCloseTo(1);
  });

  it("ranks text sharing words (ignoring Turkish case and suffixes) above unrelated text", async () => {
    const [query, prices, parking] = await provider.embed([
      "FİYATI ne kadar saç kesiminin?",
      "Fiyatlarımız: saç kesimi 350 TL, fön 200 TL.",
      "Otoparkımız binanın arkasındadır.",
    ]);
    expect(cosine(query!, prices!)).toBeGreaterThan(cosine(query!, parking!));
  });

  it("scores related text above its relevance threshold and unrelated text below it", async () => {
    const [query, payment, parking] = await provider.embed([
      "kartla ödeyebilir miyim?",
      "Kredi kartı ile ödeme kabul ediyoruz.",
      "Otoparkımız binanın arkasındadır.",
    ]);
    expect(cosine(query!, payment!)).toBeGreaterThan(provider.minRelevance);
    expect(cosine(query!, parking!)).toBeLessThan(provider.minRelevance);
  });
});

describe("VoyageEmbeddingProvider", () => {
  it("batches requests and returns vectors in input order", async () => {
    const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init!.body)) as { input: string[]; input_type: string };
      expect(body.input_type).toBe("query");
      // Out of order on purpose; the provider must sort by index
      const data = body.input.map((_, index) => ({ index, embedding: [index, 0, 0] })).reverse();
      return new Response(JSON.stringify({ data }), { status: 200 });
    });
    const provider = new VoyageEmbeddingProvider("key", "voyage-3.5", 3, fetchFn as typeof fetch);
    const texts = Array.from({ length: 130 }, (_, i) => `t${i}`);
    const vectors = await provider.embed(texts, "query");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(vectors).toHaveLength(130);
    expect(vectors[1]).toEqual([1, 0, 0]);
    expect(vectors[129]).toEqual([1, 0, 0]);
  });

  it("fails loudly on an HTTP error", async () => {
    const fetchFn = vi.fn(async () => new Response("nope", { status: 429 }));
    const provider = new VoyageEmbeddingProvider("key", "voyage-3.5", 3, fetchFn as typeof fetch);
    await expect(provider.embed(["a"], "document")).rejects.toThrow("HTTP 429");
  });
});

describe("getEmbeddingProvider", () => {
  it("uses Voyage when a key is set", () => {
    expect(getEmbeddingProvider({ VOYAGE_API_KEY: "k", EMBEDDING_MODEL: "voyage-3.5" }).model).toBe(
      "voyage-3.5",
    );
  });

  it("falls back to local embeddings outside production", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(getEmbeddingProvider({ NODE_ENV: "development" }).model).toBe("local-hashing-v2");
  });

  it("refuses to run production without a key", () => {
    expect(() => getEmbeddingProvider({ NODE_ENV: "production" })).toThrow("VOYAGE_API_KEY");
  });

  it("rejects a dimension that does not match the database", () => {
    expect(() => getEmbeddingProvider({ EMBEDDING_DIM: "512" })).toThrow("does not match");
  });
});
