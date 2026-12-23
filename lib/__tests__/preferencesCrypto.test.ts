import { describe, expect, it } from "vitest";

import {
  decryptPreferences,
  encryptPreferences,
  PreferencesCryptoError,
  PREFERENCES_EXPORT_FORMAT,
} from "@/lib/preferencesCrypto";

async function expectCryptoError(
  promise: Promise<unknown>,
  code: "invalid-format" | "wrong-passphrase" | "corrupt"
) {
  await expect(promise).rejects.toMatchObject({
    name: "PreferencesCryptoError",
    code,
  });
}

describe("preferences encryption", () => {
  it("round-trips supported preference values", async () => {
    const payload = {
      settings: {
        notifications: { maturityReminder: true, fundingAlerts: false },
        tour: { completed: true, lastSeen: "2026-12-23" },
        concentration: { thresholds: { debtor: 41, jurisdiction: 42, riskTier: 43 } },
      },
      addressBook: [{ address: "GABC", label: "Treasury" }],
    };
    const encrypted = await encryptPreferences(payload, "correct horse");
    expect(encrypted.format).toBe(PREFERENCES_EXPORT_FORMAT);
    expect(encrypted.checksum).toBeTypeOf("string");
    expect(JSON.stringify(payload)).not.toContain(encrypted.data);
    await expect(decryptPreferences(JSON.stringify(encrypted), "correct horse")).resolves.toEqual(
      payload
    );
  });

  it("returns wrong-passphrase for an incorrect passphrase", async () => {
    const encrypted = await encryptPreferences({ settings: {} }, "correct horse");
    await expectCryptoError(
      decryptPreferences(JSON.stringify(encrypted), "incorrectly"),
      "wrong-passphrase"
    );
  });

  it("detects tampered ciphertext as corrupt", async () => {
    const encrypted = await encryptPreferences({ settings: {} }, "correct horse");
    const tampered = { ...encrypted, data: `${encrypted.data.slice(0, -4)}AAAA` };
    await expectCryptoError(
      decryptPreferences(JSON.stringify(tampered), "correct horse"),
      "corrupt"
    );
  });

  it("rejects malformed backup containers and encodings", async () => {
    await expectCryptoError(decryptPreferences("not-json", "correct horse"), "invalid-format");
    await expectCryptoError(
      decryptPreferences(
        JSON.stringify({ format: PREFERENCES_EXPORT_FORMAT, salt: "bad!", iv: "", data: "" }),
        "correct horse"
      ),
      "invalid-format"
    );
  });

  it("rejects missing fields and truncated crypto values", async () => {
    await expectCryptoError(
      decryptPreferences(JSON.stringify({ format: PREFERENCES_EXPORT_FORMAT }), "correct horse"),
      "invalid-format"
    );
    await expectCryptoError(
      decryptPreferences(
        JSON.stringify({
          format: PREFERENCES_EXPORT_FORMAT,
          salt: btoa("x".repeat(16)),
          iv: btoa("x".repeat(12)),
          data: btoa("x".repeat(15)),
        }),
        "correct horse"
      ),
      "invalid-format"
    );
  });

  it("rejects decrypted non-JSON and non-object payloads", async () => {
    const payload = new TextEncoder().encode("plain text");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const material = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode("correct horse"),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    const key = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: salt as BufferSource, iterations: 210_000, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt"]
    );
    const cipher = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      payload
    );
    const toBase64 = (bytes: Uint8Array) =>
      btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
    const envelope = {
      format: PREFERENCES_EXPORT_FORMAT,
      salt: toBase64(salt),
      iv: toBase64(iv),
      data: toBase64(new Uint8Array(cipher)),
    };
    await expectCryptoError(
      decryptPreferences(JSON.stringify(envelope), "correct horse"),
      "corrupt"
    );
  });

  it("validates passphrase boundaries and does not leak state", async () => {
    await expect(encryptPreferences({}, "")).rejects.toBeInstanceOf(PreferencesCryptoError);
    const first = await encryptPreferences({ value: 1 }, "same passphrase");
    const second = await encryptPreferences({ value: 2 }, "same passphrase");
    expect(first.data).not.toBe(second.data);
    await expect(decryptPreferences(JSON.stringify(first), "same passphrase")).resolves.toEqual({
      value: 1,
    });
  });
});
