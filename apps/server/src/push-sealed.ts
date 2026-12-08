import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";

/**
 * Sealed text for a self-hosted push (#414, Notifications rule 10). The phone
 * makes a P-256 key pair and keeps the private half; the server seals the
 * short text to its public half, so the relay, Apple and Google carry only
 * ciphertext. One fresh key pair per push (ECIES):
 *
 *   ephemeral public key (65) | iv (12) | AES-256-GCM ciphertext | tag (16)
 *
 * base64url-encoded. The AES key is HKDF-SHA256 over the ECDH secret, salted
 * with the ephemeral public key, with `hum push sealed v1:<wake_id>` as info,
 * so a sealed body only opens for the wake it was sent with.
 */

/** A P-256 public key, uncompressed (65 bytes), base64url: 87 characters. */
export const SEALED_KEY = /^[A-Za-z0-9_-]{87}$/;

export function isSealedKey(value: unknown): value is string {
  if (typeof value !== "string" || !SEALED_KEY.test(value)) return false;
  const raw = Buffer.from(value, "base64url");
  if (raw.length !== 65 || raw[0] !== 0x04) return false;
  try {
    // Refuses a point that isn't on the curve.
    const probe = createECDH("prime256v1");
    probe.generateKeys();
    probe.computeSecret(raw);
    return true;
  } catch {
    return false;
  }
}

export function sealedInfo(wakeId: string): Buffer {
  return Buffer.from(`hum push sealed v1:${wakeId}`, "utf8");
}

export function sealText(
  publicKey: string,
  wakeId: string,
  plaintext: string,
): string {
  const ecdh = createECDH("prime256v1");
  const ephemeral = ecdh.generateKeys();
  const secret = ecdh.computeSecret(Buffer.from(publicKey, "base64url"));
  const key = Buffer.from(
    hkdfSync("sha256", secret, ephemeral, sealedInfo(wakeId), 32),
  );
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([ephemeral, iv, body, cipher.getAuthTag()]).toString(
    "base64url",
  );
}
