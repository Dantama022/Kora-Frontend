/**
 * Passphrase-based encryption for exported local preferences (#1241).
 *
 * Exports can contain wallet addresses and private notes, so they are never
 * written as plain JSON. Uses Web Crypto: PBKDF2-SHA256 → AES-GCM-256.
 */

export const PREFERENCES_EXPORT_FORMAT = "kora-prefs-v1";
const PBKDF2_ITERATIONS = 210_000;
const MIN_PASSPHRASE_LENGTH = 8;

export type PreferencesCryptoErrorCode = "invalid-format" | "wrong-passphrase" | "corrupt";

export class PreferencesCryptoError extends Error {
  constructor(
    public readonly code: PreferencesCryptoErrorCode,
    message: string,
    public readonly cause?: unknown
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "PreferencesCryptoError";
  }
}

export function isPreferencesCryptoError(error: unknown): error is PreferencesCryptoError {
  return error instanceof PreferencesCryptoError;
}

export interface EncryptedPreferences {
  format: typeof PREFERENCES_EXPORT_FORMAT;
  salt: string;
  iv: string;
  data: string;
  checksum?: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(value)
  ) {
    throw new PreferencesCryptoError(
      "invalid-format",
      "The encrypted backup contains invalid base64 data."
    );
  }
  try {
    const decoded = atob(value);
    if (toBase64(Uint8Array.from(decoded, (c) => c.charCodeAt(0))) !== value) {
      throw new PreferencesCryptoError(
        "invalid-format",
        "The encrypted backup contains non-canonical base64 data."
      );
    }
    return Uint8Array.from(decoded, (c) => c.charCodeAt(0));
  } catch (error) {
    if (error instanceof PreferencesCryptoError) throw error;
    throw new PreferencesCryptoError(
      "invalid-format",
      "The encrypted backup contains invalid base64 data.",
      error
    );
  }
}

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptPreferences(
  payload: unknown,
  passphrase: string
): Promise<EncryptedPreferences> {
  if (typeof passphrase !== "string" || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new PreferencesCryptoError(
      "wrong-passphrase",
      "The passphrase does not meet the application requirements."
    );
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    throw new PreferencesCryptoError("corrupt", "Preferences payload must be a JSON object.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  let cipher: ArrayBuffer;
  try {
    cipher = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      new TextEncoder().encode(JSON.stringify(payload))
    );
  } catch (error) {
    throw new PreferencesCryptoError("corrupt", "Preferences could not be encrypted.", error);
  }
  const data = toBase64(new Uint8Array(cipher));
  const checksum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return {
    format: PREFERENCES_EXPORT_FORMAT,
    salt: toBase64(salt),
    iv: toBase64(iv),
    data,
    checksum: toBase64(new Uint8Array(checksum)),
  };
}

/**
 * Decrypts an exported file. Throws on a malformed file or wrong passphrase.
 */
export async function decryptPreferences(raw: string, passphrase: string): Promise<unknown> {
  if (typeof passphrase !== "string" || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new PreferencesCryptoError(
      "wrong-passphrase",
      "The passphrase does not meet the application requirements."
    );
  }

  let envelope: Partial<EncryptedPreferences>;
  try {
    envelope = JSON.parse(raw) as Partial<EncryptedPreferences>;
  } catch (error) {
    throw new PreferencesCryptoError("invalid-format", "The backup is not valid JSON.", error);
  }
  if (
    envelope === null ||
    typeof envelope !== "object" ||
    Array.isArray(envelope) ||
    envelope.format !== PREFERENCES_EXPORT_FORMAT ||
    typeof envelope.salt !== "string" ||
    typeof envelope.iv !== "string" ||
    typeof envelope.data !== "string"
  ) {
    throw new PreferencesCryptoError(
      "invalid-format",
      "The backup is not a valid Kora encrypted preferences container."
    );
  }

  let salt: Uint8Array;
  let iv: Uint8Array;
  let data: Uint8Array;
  let checksum: Uint8Array | null = null;
  try {
    salt = fromBase64(envelope.salt);
    iv = fromBase64(envelope.iv);
    data = fromBase64(envelope.data);
    if (envelope.checksum !== undefined) {
      if (typeof envelope.checksum !== "string") {
        throw new PreferencesCryptoError(
          "invalid-format",
          "The backup checksum has an invalid type."
        );
      }
      checksum = fromBase64(envelope.checksum);
    }
  } catch (error) {
    if (error instanceof PreferencesCryptoError) throw error;
    throw new PreferencesCryptoError(
      "invalid-format",
      "The backup contains invalid encoded fields.",
      error
    );
  }

  if (salt.length !== 16 || iv.length !== 12 || data.length < 16) {
    throw new PreferencesCryptoError(
      "invalid-format",
      "The backup contains truncated cryptographic fields."
    );
  }

  if (checksum) {
    if (checksum.length !== 32) {
      throw new PreferencesCryptoError("corrupt", "The backup checksum is malformed.");
    }
    const actual = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(envelope.data));
    const actualBytes = new Uint8Array(actual);
    if (
      actualBytes.length !== checksum.length ||
      actualBytes.some((byte, index) => byte !== checksum[index])
    ) {
      throw new PreferencesCryptoError("corrupt", "The encrypted backup was modified.");
    }
  }

  let key: CryptoKey;
  try {
    key = await deriveKey(passphrase, salt);
  } catch (error) {
    throw new PreferencesCryptoError(
      "corrupt",
      "The backup could not initialize decryption.",
      error
    );
  }

  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      data as BufferSource
    );
  } catch (error) {
    throw new PreferencesCryptoError(
      "wrong-passphrase",
      "The passphrase is incorrect or the ciphertext is otherwise invalid.",
      error
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(plain));
  } catch (error) {
    throw new PreferencesCryptoError(
      "corrupt",
      "The decrypted preferences payload is not valid JSON.",
      error
    );
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    throw new PreferencesCryptoError(
      "corrupt",
      "The decrypted preferences payload has an invalid structure."
    );
  }
  return payload;
}
