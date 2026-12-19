import { beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { decryptSecret, encryptSecret } from "./crypto";

beforeAll(() => {
  process.env.GMAIL_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});

describe("crypto token vault", () => {
  it("round-trips plaintext through AES-256-GCM", () => {
    const payload = encryptSecret("refresh-token-abc_123");
    expect(payload).not.toContain("refresh-token");
    expect(payload.split(":")).toHaveLength(3);
    expect(decryptSecret(payload)).toBe("refresh-token-abc_123");
  });

  it("uses a fresh IV for every encryption", () => {
    expect(encryptSecret("same")).not.toBe(encryptSecret("same"));
  });

  it("rejects tampered ciphertext and auth tag", () => {
    const [iv, tag, ciphertext] = encryptSecret("secret").split(":");
    const flippedTag = Buffer.from(tag!, "base64");
    flippedTag[0] = flippedTag[0]! ^ 0xff;
    expect(() => decryptSecret(`${iv}:${flippedTag.toString("base64")}:${ciphertext}`)).toThrow();
    const flippedCipher = Buffer.from(ciphertext!, "base64");
    flippedCipher[0] = flippedCipher[0]! ^ 0xff;
    expect(() => decryptSecret(`${iv}:${tag}:${flippedCipher.toString("base64")}`)).toThrow();
  });

  it("rejects malformed payloads", () => {
    expect(() => decryptSecret("not-a-payload")).toThrow();
  });
});
