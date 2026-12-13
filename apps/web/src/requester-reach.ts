import { t } from "@hum/i18n/web";
import type { EmailUpdates } from "@hum/session";

/**
 * The line under `To requester` (#410, #288): it promises an email only
 * while the requester's updates are on. Stopped, or a site with no mail
 * service, reads as the status page alone.
 */
export function requesterReach(updates: EmailUpdates | undefined): string {
  if (updates === "on") return t("web.comments.reachByEmail");
  return updates === "none"
    ? t("web.comments.reachWithoutEmail")
    : t("web.comments.reachStatusOnly");
}
