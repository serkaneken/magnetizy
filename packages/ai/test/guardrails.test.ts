import { describe, expect, it } from "vitest";
import { findPrices, maskPii, unverifiedPrices } from "../src/guardrails";

describe("findPrices", () => {
  it("finds amounts next to a currency in Turkish and English formats", () => {
    expect(
      findPrices("Saç kesimi 350 TL, boya 1.250,50 ₺, fön ₺200. Gelin başı 2.500 lira. Paket 99.90 TRY."),
    ).toEqual([35000, 125050, 250000, 9990, 20000]);
  });

  it("ignores times, counts and phone numbers", () => {
    expect(findPrices("Yarın 14:30'da 2 kişilik yer var, 0532 000 00 00'dan arayın.")).toEqual([]);
  });

  it("treats a trailing period as punctuation", () => {
    expect(findPrices("Fiyatı 350 TL.")).toEqual([35000]);
  });
});

describe("unverifiedPrices", () => {
  it("passes catalog prices and blocks made-up ones", () => {
    const catalog = [35000, 20000];
    expect(unverifiedPrices("Saç kesimi 350 TL, fön 200 TL.", catalog)).toEqual([]);
    expect(unverifiedPrices("Saç kesimi 300 TL.", catalog)).toEqual([30000]);
  });
});

describe("maskPii", () => {
  it("masks card numbers that pass the Luhn check", () => {
    const { text, found } = maskPii("Kartım 4111 1111 1111 1111, çekin lütfen");
    expect(text).toBe("Kartım [kart numarası gizlendi], çekin lütfen");
    expect(found).toEqual(["card"]);
  });

  it("masks valid Turkish national ids but not other 11-digit numbers", () => {
    expect(maskPii("TC: 10000000146").found).toEqual(["national_id"]);
    expect(maskPii("Telefon: 05320000000").found).toEqual([]);
  });

  it("masks IBANs", () => {
    expect(maskPii("IBAN TR33 0006 1005 1978 6457 8413 26").text).toBe("IBAN [IBAN gizlendi]");
  });

  it("leaves ordinary messages alone", () => {
    expect(maskPii("Yarın 15:00 müsait misiniz?")).toEqual({
      text: "Yarın 15:00 müsait misiniz?",
      found: [],
    });
  });
});
