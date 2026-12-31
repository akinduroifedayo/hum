import { t } from "@hum/i18n/web";
import { iconSize } from "@hum/tokens";
import { createContext, useContext } from "react";
import { Icon } from "../shell/Icon.tsx";

/** Settings › Machine feeds in every settings page's tray. The Shell gives it to the site's Admins only. */
export const MachineFeedsTrayContext = createContext<{
  onOpen: () => void;
} | null>(null);

export function MachineFeedsTrayRow({ current }: { current: boolean }) {
  const row = useContext(MachineFeedsTrayContext);
  if (!row) return null;
  const content = (
    <>
      <Icon id="source-sensor" size={iconSize.small} />
      {t("web.machineFeeds.title")}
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
