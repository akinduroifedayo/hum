import { t } from "@hum/i18n/web";
import { iconSize } from "@hum/tokens";
import { createContext, useContext } from "react";
import { toFinishText } from "../restored-model.ts";
import { Icon } from "../shell/Icon.tsx";

/**
 * The tray's `Full export` row (#1466), with the lines a restore left to
 * finish (#1487). The Shell provides it only to Admins of all sites, so every
 * settings page's tray shows the row without each page passing it along.
 */
export const FullExportTrayContext = createContext<{
  toFinish: number;
  onOpen: () => void;
} | null>(null);

export function FullExportTrayRow({ current }: { current: boolean }) {
  const row = useContext(FullExportTrayContext);
  if (!row) return null;
  const content = (
    <>
      <Icon id="download" size={iconSize.small} />
      {t("web.fullExport.title")}
      {row.toFinish > 0 ? (
        <span className="settings-count">{toFinishText(row.toFinish)}</span>
      ) : null}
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
