import { describe, expect, it } from "vitest";
import { parsePriceRange, parsePriceToMinor } from "../src/price";

describe("parsePriceToMinor", () => {
  it("reads Turkish and English number formats", () => {
    expect(parsePriceToMinor("1.250,50")).toBe(125050);
    expect(parsePriceToMinor("1250.50")).toBe(125050);
    expect(parsePriceToMinor("1.250 TL")).toBe(125000);
    expect(parsePriceToMinor("ücretsiz değil")).toBeNull();
  });
});

describe("parsePriceRange", () => {
  it("reads a single price or a range as owners write it", () => {
    expect(parsePriceRange("350")).toEqual({ minMinor: 35000, maxMinor: null });
    expect(parsePriceRange("350-600")).toEqual({ minMinor: 35000, maxMinor: 60000 });
    expect(parsePriceRange("1.200 – 2.500 TL")).toEqual({ minMinor: 120000, maxMinor: 250000 });
  });

  it("rejects backwards or broken ranges", () => {
    expect(parsePriceRange("600-350")).toBeNull();
    expect(parsePriceRange("350-")).toBeNull();
    expect(parsePriceRange("1-2-3")).toBeNull();
  });
});
