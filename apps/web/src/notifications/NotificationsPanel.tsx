import { notificationSettingsCopy } from "@hum/session";
import { iconSize } from "@hum/tokens";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import type { NotificationView } from "../notifications-api.ts";
import { notificationsCopy as words } from "../notifications-copy.ts";
import {
  type ApprovalsWaiting,
  PANEL_EXIT_MS,
  type WaitingView,
} from "../notifications-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { NotificationList } from "./NotificationList.tsx";
import type { Notifications } from "./useNotifications.ts";

/** `Mark all read`, while something shown is unread and the list loaded. */
export function MarkAllRead({
  notifications: n,
}: {
  notifications: Notifications;
}) {
  const any =
    n.feed.load === "loaded" &&
    (n.unread.count > 0 || n.feed.rows.some((r) => r.unread));
  return any ? (
    <button type="button" className="notif-text-btn" onClick={n.markAllRead}>
      <Icon id="check" size={iconSize.compact} />
      {words.markAllRead}
    </button>
  ) : null;
}

/**
 * The web panel (DESIGN.md "Notifications (#409)", board 409-01): 400px,
 * anchored to the sidebar edge over the tray, no scrim. Esc, close or a
 * click outside closes it; Esc and close return focus to the bell.
 */
export function NotificationsPanel({
  open,
  notifications,
  timeZone,
  bellRef,
  onClose,
  onOpenFullList,
  onOpenRow,
  approvals,
  onOpenWaiting,
  onOpenSettings,
}: {
  open: boolean;
  notifications: Notifications;
  timeZone: string;
  bellRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onOpenFullList: () => void;
  onOpenRow: (row: NotificationView) => void;
  approvals: ApprovalsWaiting;
  onOpenWaiting: (key: WaitingView["key"]) => void;
  onOpenSettings?: () => void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [shown, setShown] = useState(open);

  // The exit plays for 120ms before the panel leaves the page.
  useEffect(() => {
    if (open) {
      setShown(true);
      return;
    }
    const timer = setTimeout(() => setShown(false), PANEL_EXIT_MS);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (open && shown) headingRef.current?.focus();
  }, [open, shown]);

  const closeToBell = () => {
    onClose();
    bellRef.current?.focus();
  };
  const closeRef = useRef(closeToBell);
  closeRef.current = closeToBell;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      closeRef.current();
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target)) return;
      if (bellRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, bellRef]);

  if (!shown && !open) return null;
  const failed = notifications.feed.load === "failed";
  return (
    <aside
      ref={panelRef}
      id="notifications-panel"
      className={`notif-panel${open ? " is-open" : " is-closing"}`}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
    >
      <header className="notif-panel-head">
        <h2
          id={titleId}
          ref={headingRef}
          className="notif-title-text"
          tabIndex={-1}
        >
          {words.title}
        </h2>
        {failed ? null : <MarkAllRead notifications={notifications} />}
        {onOpenSettings ? (
          <button
            type="button"
            className="notif-icon-btn"
            aria-label={notificationSettingsCopy.settings}
            onClick={onOpenSettings}
          >
            <Icon id="gear" size={iconSize.small} />
          </button>
        ) : null}
        <button
          type="button"
          className="notif-icon-btn"
          aria-label={words.close}
          onClick={closeToBell}
        >
          <Icon id="close" size={iconSize.small} />
        </button>
      </header>
      <div className="notif-panel-body">
        <NotificationList
          notifications={notifications}
          timeZone={timeZone}
          onOpenRow={onOpenRow}
          approvals={approvals}
          onOpenWaiting={onOpenWaiting}
          onOpenSettings={onOpenSettings}
        />
      </div>
      {failed ? null : (
        <footer className="notif-panel-foot">
          <span>{words.everyDevice}</span>
          <button
            type="button"
            className="notif-text-btn"
            onClick={onOpenFullList}
          >
            {words.openFullList}
            <Icon id="chevron-right" size={iconSize.compact} />
          </button>
        </footer>
      )}
    </aside>
  );
}
