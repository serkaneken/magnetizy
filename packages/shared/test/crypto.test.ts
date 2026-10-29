import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { decrypt, encrypt, lookupHash } from "../src/crypto";

beforeAll(() => {
  process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");
});

describe("crypto", () => {
  it("round-trips and never repeats a ciphertext", () => {
    const a = encrypt("+905320000000");
    const b = encrypt("+905320000000");
    expect(a).not.toBe(b);
    expect(decrypt(a)).toBe("+905320000000");
  });

  it("detects tampering", () => {
    const parts = encrypt("secret").split(".");
    parts[3] = Buffer.from("other").toString("base64url");
    expect(() => decrypt(parts.join("."))).toThrow();
  });

  it("hashes deterministically for lookups", () => {
    expect(lookupHash("905320000000")).toBe(lookupHash("905320000000"));
    expect(lookupHash("905320000000")).not.toBe(lookupHash("905320000001"));
  });
});
