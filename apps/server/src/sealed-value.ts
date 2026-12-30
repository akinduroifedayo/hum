import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * A secret as the database keeps it: `v1:<nonce>:<tag>:<ciphertext>`, sealed
 * with AES-256-GCM. `boundTo` says where it belongs, so a value copied to
 * another row doesn't open there.
 */
export function sealValue(key: Buffer, boundTo: string, value: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(boundTo));
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    ...[nonce, cipher.getAuthTag(), ciphertext].map((part) =>
      part.toString("base64"),
    ),
  ].join(":");
}

/** Throws when the key, the place or the value isn't the one it was sealed with. */
export function openValue(
  key: Buffer,
  boundTo: string,
  stored: string,
): string {
  const [version, nonce, tag, ciphertext] = stored.split(":");
  if (version !== "v1" || !nonce || !tag || !ciphertext)
    throw new Error("Invalid stored secret");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(nonce, "base64"),
    { authTagLength: 16 },
  );
  decipher.setAAD(Buffer.from(boundTo));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
