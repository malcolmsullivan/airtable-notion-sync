import { describe, it, expect } from "vitest";
import { createHmac, randomBytes } from "node:crypto";

import { verifyAirtableSignature } from "../src/webhook/server";

function sign(macSecretBase64: string, body: string): string {
  const key = Buffer.from(macSecretBase64, "base64");
  return "hmac-sha256=" + createHmac("sha256", key).update(body, "utf8").digest("base64");
}

describe("verifyAirtableSignature", () => {
  const secret = randomBytes(32).toString("base64"); // a 32-byte MAC secret like Airtable issues
  const body = '{"base":{"id":"appX"},"webhook":{"id":"achX"},"timestamp":"2026-06-02T00:00:00.000Z"}';

  it("accepts a correct MAC", () => {
    expect(verifyAirtableSignature(secret, body, sign(secret, body))).toBe(true);
  });

  it("rejects a tampered body", () => {
    expect(verifyAirtableSignature(secret, `${body} `, sign(secret, body))).toBe(false);
  });

  it("rejects a wrong secret", () => {
    const other = randomBytes(32).toString("base64");
    expect(verifyAirtableSignature(secret, body, sign(other, body))).toBe(false);
  });
});
