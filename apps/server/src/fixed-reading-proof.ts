import { createPublicKey, verify } from "node:crypto";

export interface FixedReadingContext {
  approvalId: string;
  siteId: string;
  agentId: string;
  keyId: string;
  meterId: string;
  sourceRevision: string;
  mappingRevision: string;
  minimum: number;
  maximum: number;
}

export interface FixedReadingEvent {
  eventId: string;
  value: number;
  recordedAt: string;
}

export function fixedReadingMessage(
  context: FixedReadingContext,
  event: FixedReadingEvent,
): Buffer {
  return Buffer.from(
    JSON.stringify([
      "hum.fixed-meter-reading.v1",
      context.approvalId,
      context.siteId,
      context.agentId,
      context.keyId,
      context.meterId,
      context.sourceRevision,
      context.mappingRevision,
      context.minimum,
      context.maximum,
      event.eventId,
      event.value,
      event.recordedAt,
    ]),
  );
}

export function fixedReadingPublicKey(encoded: string) {
  if (!/^[A-Za-z0-9_-]{59}$/.test(encoded)) return null;
  try {
    const key = createPublicKey({
      key: Buffer.from(encoded, "base64url"),
      format: "der",
      type: "spki",
    });
    if (key.asymmetricKeyType !== "ed25519") return null;
    return key.export({ format: "der", type: "spki" }).toString("base64url") ===
      encoded
      ? key
      : null;
  } catch {
    return null;
  }
}

export function verifyFixedReading(
  encodedKey: string,
  context: FixedReadingContext,
  event: FixedReadingEvent,
  signature: string,
): boolean {
  if (
    !Number.isFinite(event.value) ||
    event.value < context.minimum ||
    event.value > context.maximum
  )
    return false;
  if (!/^[A-Za-z0-9_-]{86}$/.test(signature)) return false;
  const bytes = Buffer.from(signature, "base64url");
  const key = fixedReadingPublicKey(encodedKey);
  return (
    key !== null &&
    bytes.toString("base64url") === signature &&
    verify(null, fixedReadingMessage(context, event), key, bytes)
  );
}
