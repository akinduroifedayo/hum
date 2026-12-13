import { t } from "@hum/i18n/web";
import type { EmailUpdates } from "@hum/session";

export function requesterReach(updates: EmailUpdates | undefined): string {
  if (updates === "on") return t("web.comments.reachByEmail");
  return updates === "none"
    ? t("web.comments.reachWithoutEmail")
    : t("web.comments.reachStatusOnly");
}
