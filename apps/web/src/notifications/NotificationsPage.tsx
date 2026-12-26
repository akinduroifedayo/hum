import { notificationSettingsCopy } from "@hum/session";
import { iconSize } from "@hum/tokens";
import { useEffect, useRef } from "react";
import type { NotificationView } from "../notifications-api.ts";
import { notificationsCopy as words } from "../notifications-copy.ts";
import type { ApprovalsWaiting, WaitingView } from "../notifications-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { NotificationList } from "./NotificationList.tsx";
import { MarkAllRead } from "./NotificationsPanel.tsx";
import type { Notifications } from "./useNotifications.ts";

/**
 * The full list as a page: `Open full list` from the panel, or the header
 * bell below 768px. `Back` returns to where the person was.
 */
export function NotificationsPage({
  notifications,
  timeZone,
  onBack,
  onOpenRow,
  approvals,
  onOpenWaiting,
  onOpenSettings,
}: {
  notifications: Notifications;
  timeZone: string;
  onBack: () => void;
  onOpenRow: (row: NotificationView) => void;
  approvals: ApprovalsWaiting;
  onOpenWaiting: (key: WaitingView["key"]) => void;
  onOpenSettings?: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  return (
    <main className="notif-page">
      <div className="notif-page-column">
        <button
          type="button"
          className="notif-text-btn notif-back"
          onClick={onBack}
        >
          <Icon id="chevron-right" size={iconSize.compact} />
          {words.back}
        </button>
        <header className="notif-panel-head notif-page-head">
          <h1
            ref={headingRef}
            className="hum-type-title-page notif-title-text"
            tabIndex={-1}
          >
            {words.title}
          </h1>
          {notifications.feed.load === "failed" ? null : (
            <MarkAllRead notifications={notifications} />
          )}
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
        </header>
        <NotificationList
          fullPage
          notifications={notifications}
          timeZone={timeZone}
          onOpenRow={onOpenRow}
          approvals={approvals}
          onOpenWaiting={onOpenWaiting}
          onOpenSettings={onOpenSettings}
        />
      </div>
    </main>
  );
}
