import { EMBEDDING_DIMENSIONS } from "@ai-asistan/shared";
import { z } from "zod";

/** Documents and queries are embedded differently by retrieval models. */
export type EmbeddingInput = "document" | "query";

export interface EmbeddingProvider {
  /**
   * Stored with every chunk. Vectors from different models are not comparable, so search
   * only matches chunks embedded by the current model.
   */
  readonly model: string;
  /** Cosine similarity below which a chunk is treated as unrelated; scales differ per model. */
  readonly minRelevance: number;
  embed(texts: string[], input: EmbeddingInput): Promise<number[][]>;
}

const voyageResponse = z.object({
  data: z.array(z.object({ index: z.number().int(), embedding: z.array(z.number()) })),
});

const VOYAGE_BATCH = 128;

/** Voyage AI embeddings (multilingual, handles Turkish). */
export class VoyageEmbeddingProvider implements EmbeddingProvider {
  // Initial value; calibrate against the eval set once real customer questions exist
  readonly minRelevance = 0.3;

  constructor(
    private readonly apiKey: string,
    readonly model: string,
    private readonly dimensions: number = EMBEDDING_DIMENSIONS,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async embed(texts: string[], input: EmbeddingInput): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += VOYAGE_BATCH) {
      out.push(...(await this.batch(texts.slice(i, i + VOYAGE_BATCH), input)));
    }
    return out;
  }

  private async batch(texts: string[], input: EmbeddingInput): Promise<number[][]> {
    const res = await this.fetchFn("https://api.voyageai.com/v1/embeddings", {
      method: "POST",
      headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        input: texts,
        model: this.model,
        input_type: input,
        output_dimension: this.dimensions,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Voyage embeddings failed with HTTP ${res.status}`);
    const { data } = voyageResponse.parse(await res.json());
    const vectors = data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
    if (vectors.length !== texts.length || vectors.some((v) => v.length !== this.dimensions)) {
      throw new Error("Voyage returned an unexpected number or size of embeddings");
    }
    return vectors;
  }
}

/** Folds Turkish letters and case so "Fiyatı" and "fiyati" match. */
function tokens(text: string): string[] {
  const words = text
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1);
  // Turkish is agglutinative: a 4-letter prefix lets "kartla" match "kartı" and "fiyatlar" match "fiyatı"
  return words.flatMap((w) => (w.length > 4 ? [w, `${w.slice(0, 4)}~`] : [w]));
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Local, offline embeddings for development and tests: hashed bag of words. Matches on
 * shared words only (no meaning), but needs no API key and sends no data anywhere.
 */
export class HashingEmbeddingProvider implements EmbeddingProvider {
  // Bump the version whenever tokenization changes: old vectors stop matching new queries
  readonly model = "local-hashing-v2";
  // Bag of words: anything sharing a word stem scores above this, unrelated text scores ~0
  readonly minRelevance = 0.03;

  constructor(private readonly dimensions: number = EMBEDDING_DIMENSIONS) {}

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const v = new Array<number>(this.dimensions).fill(0);
      for (const token of tokens(text)) {
        const h = fnv1a(token);
        const i = h % this.dimensions;
        v[i] = (v[i] ?? 0) + (h & 0x80000000 ? -1 : 1);
      }
      const norm = Math.hypot(...v) || 1;
      return v.map((x) => x / norm);
    });
  }
}

const embeddingEnv = z.object({
  VOYAGE_API_KEY: z.string().optional(),
  EMBEDDING_MODEL: z.string().min(1).default("voyage-3.5"),
  EMBEDDING_DIM: z.coerce.number().int().default(EMBEDDING_DIMENSIONS),
  NODE_ENV: z.string().optional(),
});

let warned = false;

/** Voyage when VOYAGE_API_KEY is set; the local fallback outside production; otherwise an error. */
export function getEmbeddingProvider(env: NodeJS.ProcessEnv = process.env): EmbeddingProvider {
  const cfg = embeddingEnv.parse(env);
  if (cfg.EMBEDDING_DIM !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `EMBEDDING_DIM=${cfg.EMBEDDING_DIM} does not match the database column (${EMBEDDING_DIMENSIONS})`,
    );
  }
  if (cfg.VOYAGE_API_KEY) return new VoyageEmbeddingProvider(cfg.VOYAGE_API_KEY, cfg.EMBEDDING_MODEL);
  if (cfg.NODE_ENV === "production") throw new Error("VOYAGE_API_KEY is required in production");
  if (!warned) {
    console.warn("[ai] VOYAGE_API_KEY is not set; using local hashing embeddings (keyword match only)");
    warned = true;
  }
  return new HashingEmbeddingProvider();
}
