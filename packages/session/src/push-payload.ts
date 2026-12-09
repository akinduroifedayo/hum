import { t } from "@hum/i18n/session";

/**
 * What Apple's and Google's push services carry from the relay to a phone
 * signed in to a self-hosted Hum (#414, Notifications rule 10): the wake's
 * random ID and, in sealed mode, ciphertext only that phone can open. No
 * record words ride along, so the phone fetches or opens its text, or shows
 * the placeholder.
 */

/** The provider data keys: APNs top-level keys, FCM data keys. */
export const PUSH_DATA_KEYS = {
  wake: "hum_wake",
  sealed: "hum_sealed",
  scope: "hum_scope",
} as const;

export interface PushWake {
  wakeId: string;
  /** Sealed text for this phone's key; null for a wake that fetches. */
  sealed: string | null;
}

export const WAKE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// The relay's bound on the encoded body before it reaches a provider.
export const SEALED_TEXT = /^[A-Za-z0-9_-]{1,3072}$/;

export function isSealedText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    SEALED_TEXT.test(value) &&
    value.length % 4 !== 1
  );
}

/** An opaque APNs source, scoped to this server installation and phone. */
export function isPushScope(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** A push's Hum data, from APNs `userInfo` or FCM `data`; null when it isn't one. */
export function parsePushData(raw: unknown): PushWake | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return null;
  const data = raw as Record<string, unknown>;
  const wakeId = data[PUSH_DATA_KEYS.wake];
  if (typeof wakeId !== "string" || !WAKE_ID.test(wakeId)) return null;
  const sealed = data[PUSH_DATA_KEYS.sealed];
  if (sealed === undefined || sealed === null) return { wakeId, sealed: null };
  return isSealedText(sealed) ? { wakeId, sealed } : null;
}

/**
 * The words a push shows when the phone has no text for it: identical on
 * iOS and Android, naming no site, code, title, count or person.
 */
export function pushPlaceholder(): { title: string; body: string } {
  return {
    title: t("session.push.placeholder.title"),
    body: t("session.push.placeholder.body"),
  };
}
