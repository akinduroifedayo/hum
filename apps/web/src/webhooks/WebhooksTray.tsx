import { t } from "@hum/i18n/web";
import { iconSize } from "@hum/tokens";
import { createContext, useContext } from "react";
import { Icon } from "../shell/Icon.tsx";

/** Settings › Webhooks in every settings page's tray. The Shell gives it to the site's Admins only. */
export const WebhooksTrayContext = createContext<{
  onOpen: () => void;
} | null>(null);

export function WebhooksTrayRow({ current }: { current: boolean }) {
  const row = useContext(WebhooksTrayContext);
  if (!row) return null;
  const content = (
    <>
      <Icon id="link" size={iconSize.small} />
      {t("web.webhooks.title")}
    </>
  );
  return current ? (
    <span className="settings-item is-current" aria-current="page">
      {content}
    </span>
  ) : (
    <button type="button" className="settings-item" onClick={row.onOpen}>
      {content}
    </button>
  );
}
