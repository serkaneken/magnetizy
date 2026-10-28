import { describe, expect, it } from "vitest";
import { chunkText, normalizeText } from "../src/chunking";

describe("normalizeText", () => {
  it("collapses spaces but keeps paragraph breaks", () => {
    expect(normalizeText("  Merhaba   dünya \r\n\r\n\r\n\n Fiyat\tlistesi  ")).toBe(
      "Merhaba dünya\n\nFiyat listesi",
    );
  });
});

describe("chunkText", () => {
  it("keeps short text in one chunk", () => {
    expect(chunkText("Saç kesimi 350 TL.\n\nFön 200 TL.")).toEqual(["Saç kesimi 350 TL.\nFön 200 TL."]);
  });

  it("returns nothing for blank text", () => {
    expect(chunkText(" \n\n ")).toEqual([]);
  });

  it("never exceeds maxChars and loses no words", () => {
    const sentence = (i: number) => `Bu ${i}. cümle, salonumuz hakkında bilgi verir.`;
    const text = Array.from({ length: 12 }, (_, p) =>
      Array.from({ length: 6 }, (_, s) => sentence(p * 6 + s)).join(" "),
    ).join("\n\n");
    const chunks = chunkText(text, { maxChars: 300, overlapChars: 60 });
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(300);
    for (let i = 0; i < 72; i++) {
      expect(chunks.some((c) => c.includes(`Bu ${i}. cümle`))).toBe(true);
    }
  });

  it("repeats the end of a chunk at the start of the next", () => {
    const text =
      "Birinci paragraf burada bitiyor ve önemli bir bilgi var.\n\nİkinci paragraf yeni bir konu anlatıyor.";
    const [first, second] = chunkText(text, { maxChars: 70, overlapChars: 25 });
    expect(first).toBe("Birinci paragraf burada bitiyor ve önemli bir bilgi var.");
    const [overlap, rest] = second!.split("\n");
    expect(overlap!.length).toBeGreaterThan(0);
    expect(first!.endsWith(` ${overlap}`)).toBe(true);
    expect(rest).toBe("İkinci paragraf yeni bir konu anlatıyor.");
  });

  it("cuts words longer than a chunk", () => {
    const chunks = chunkText("x".repeat(250), { maxChars: 100, overlapChars: 0 });
    expect(chunks).toEqual(["x".repeat(100), "x".repeat(100), "x".repeat(50)]);
  });
});
