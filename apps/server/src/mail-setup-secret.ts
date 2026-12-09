import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export function sealMailPassword(
  key: Buffer,
  siteId: string,
  password: string,
): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(`hum-mail:${siteId}`));
  const ciphertext = Buffer.concat([
    cipher.update(password, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    ...[nonce, cipher.getAuthTag(), ciphertext].map((part) =>
      part.toString("base64"),
    ),
  ].join(":");
}

export function openMailPassword(
  key: Buffer,
  siteId: string,
  stored: string,
): string {
  const [version, nonce, tag, ciphertext] = stored.split(":");
  if (version !== "v1" || !nonce || !tag || !ciphertext)
    throw new Error("Invalid stored mail password");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(nonce, "base64"),
  );
  decipher.setAAD(Buffer.from(`hum-mail:${siteId}`));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export function sealMailPayload(
  key: Buffer,
  siteId: string,
  deliveryId: string,
  payload: string,
): string {
  return sealMailPassword(key, `${siteId}:delivery:${deliveryId}`, payload);
}

export function openMailPayload(
  key: Buffer,
  siteId: string,
  deliveryId: string,
  ciphertext: string,
): string {
  return openMailPassword(key, `${siteId}:delivery:${deliveryId}`, ciphertext);
}
