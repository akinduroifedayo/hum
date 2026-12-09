import { iconSize } from "@hum/tokens";
import { createContext, useContext } from "react";
import { mailServiceCopy as words } from "../mail-service-copy.ts";
import { Icon } from "../shell/Icon.tsx";

/**
 * The tray's `Connections › Mail service` row (#413). The Shell provides it
 * only to Admins, so every settings page's tray shows the row without each
 * page passing it along.
 */
export const MailServiceTrayContext = createContext<{
  /** `Off`, `On` or `Failed`; null until the status is known. */
  meta: string | null;
  onOpen: () => void;
} | null>(null);

export function MailServiceTrayRow({ current }: { current: boolean }) {
  const row = useContext(MailServiceTrayContext);
  if (!row) return null;
  const content = (
    <>
      <Icon id="mail" size={iconSize.small} />
      {words.title()}
      {row.meta === null ? null : (
        <span className="settings-count">{row.meta}</span>
      )}
    </>
  );
  return (
    <>
      <p className="settings-group">{words.connections()}</p>
      {current ? (
        <span className="settings-item is-current" aria-current="page">
          {content}
        </span>
      ) : (
        <button type="button" className="settings-item" onClick={row.onOpen}>
          {content}
        </button>
      )}
    </>
  );
}
