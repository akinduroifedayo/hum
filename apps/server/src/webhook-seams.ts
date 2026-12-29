import type { WebhookQueue } from "./webhook-delivery.ts";

// What webhooks need from a part of Hum that isn't built yet (#1490).

/**
 * Whether a site's workspace may send (Webhook rule 8). Nothing makes one
 * read-only yet: that comes with Hum Cloud's trial (`specs/hum-cloud.md`,
 * scope item 12).
 */
export const workspaceMaySend: WebhookQueue["maySend"] = async () => true;
