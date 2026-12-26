import type { WebhookQueue } from "./webhook-delivery.ts";

// What webhooks need from parts of Hum that aren't built yet (#1490).

/**
 * The record an event is about, as far as the webhook's role may see it
 * (Webhook rules 2 and 3). Null means the role may see none of it, and marks
 * the event for good. While this is undefined no event is read or sent, and
 * each waits.
 */
export const webhookPayload: WebhookQueue["webhookPayload"] | undefined =
  undefined;

/**
 * Whether a site's workspace may send (Webhook rule 8). Nothing makes one
 * read-only yet: that comes with Hum Cloud's trial (`specs/hum-cloud.md`,
 * scope item 12).
 */
export const workspaceMaySend: WebhookQueue["maySend"] = async () => true;
