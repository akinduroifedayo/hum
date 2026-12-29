import { t } from "@hum/i18n/web";
import { iconSize } from "@hum/tokens";
import { createContext, useContext } from "react";
import { importCopy } from "../import-copy.ts";
import { Icon } from "../shell/Icon.tsx";

/**
 * The tray's `Import` row (#1471). The Shell provides it only to Admins, so
 * every settings page's tray shows the row without each page passing it along.
 */
export const ImportTrayContext = createContext<{ onOpen: () => void } | null>(
  null,
);

export function ImportTrayRow({ current }: { current: boolean }) {
  const row = useContext(ImportTrayContext);
  if (!row) return null;
  const content = (
    <>
      <Icon id="source-import" size={iconSize.small} />
      {importCopy.title()}
    </>
  );
  const find = t("web.import.findCombined");
  return current ? (
    <span
      className="settings-item is-current"
      aria-current="page"
      data-find={find}
    >
      {content}
    </span>
  ) : (
    <button
      type="button"
      className="settings-item"
      data-find={find}
      onClick={row.onOpen}
    >
      {content}
    </button>
  );
}
