import { createHmac } from "node:crypto";

const SECRET_PREFIX = "whsec_";

/** At least one, so that nothing is ever sent unsigned. */
export type WebhookSecrets = readonly [string, ...string[]];

function keyOf(secret: string): Buffer {
  const encoded = secret.slice(SECRET_PREFIX.length);
  const key = Buffer.from(encoded, "base64");
  if (
    !secret.startsWith(SECRET_PREFIX) ||
    key.toString("base64") !== encoded ||
    key.length < 24 ||
    key.length > 64
  )
    throw new Error(
      "a webhook signing secret is whsec_ and 24 to 64 bytes in base64",
    );
  return key;
}

/**
 * The Standard Webhooks headers for one send, signed with each secret (v1,
 * HMAC-SHA256; Webhook rule 4, #1490). `body` must be the exact bytes sent.
 */
export function signWebhook(
  secrets: WebhookSecrets,
  id: string,
  sentAt: Date,
  body: Buffer,
) {
  // A "." in the ID could move the line between ID, time and body.
  if (!/^[\w-]+$/.test(id))
    throw new Error("a webhook delivery ID is letters, digits, _ and - only");
  const timestamp = String(Math.floor(sentAt.getTime() / 1000));
  return {
    "webhook-id": id,
    "webhook-timestamp": timestamp,
    "webhook-signature": secrets
      .map((secret) => {
        const mac = createHmac("sha256", keyOf(secret))
          .update(`${id}.${timestamp}.`)
          .update(body)
          .digest("base64");
        return `v1,${mac}`;
      })
      .join(" "),
  };
}
