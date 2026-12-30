import { t } from "@hum/i18n/web";
import { priorityCopy } from "./priority-copy.ts";

/**
 * Settings pages that ask before anything leaves them with unsaved edits
 * (DESIGN.md "Leaving with unsaved edits": the Hold-reasons discard dialog).
 * Each reports its own state through `onDirty`; the Shell asks with `LeaveDialog`.
 */
export const LEAVE_GUARDED_PAGES = [
  "priority",
  "hold-reasons",
  "close-out",
  "purchase-approval-settings",
  "notification-settings",
  "notification-defaults",
  "ai",
  "labour",
  "mail-service",
  "webhooks",
  "machine-feeds",
  "import",
  "pms",
  "reports",
  "automation-rules",
] as const;

export type LeaveGuardedPage = (typeof LEAVE_GUARDED_PAGES)[number];

export type DirtyPages = Readonly<Partial<Record<LeaveGuardedPage, boolean>>>;

export function isLeaveGuarded(page: string): page is LeaveGuardedPage {
  return (LEAVE_GUARDED_PAGES as readonly string[]).includes(page);
}

/** Whether leaving the open page asks first. */
export function asksBeforeLeaving(page: string, dirty: DirtyPages): boolean {
  return isLeaveGuarded(page) && dirty[page] === true;
}

/** One page's report; the same object back when nothing changed. */
export function markDirty(
  dirty: DirtyPages,
  page: LeaveGuardedPage,
  value: boolean,
): DirtyPages {
  if ((dirty[page] === true) === value) return dirty;
  return { ...dirty, [page]: value };
}

/** The leave dialog's sentence for the page being left, at its site. */
export function leaveIntro(page: LeaveGuardedPage, site: string): string {
  switch (page) {
    case "priority":
      return priorityCopy.leaveIntro(site);
    case "hold-reasons":
      return t("web.leave-guard.intro.hold-reasons", { site });
    case "purchase-approval-settings":
      return t("web.purchase-approval.leave", { site });
    case "close-out":
      return t("web.leave-guard.intro.close-out", { site });
    case "notification-settings":
      return t("web.leave-guard.intro.notification-settings", { site });
    case "notification-defaults":
      return t("web.leave-guard.intro.notification-defaults", { site });
    case "ai":
      return t("web.leave-guard.intro.ai", { site });
    case "labour":
      return t("web.leave-guard.intro.labour", { site });
    case "mail-service":
      return t("web.leave-guard.intro.mail-service", { site });
    case "webhooks":
      return t("web.webhooks.leave", { site });
    case "machine-feeds":
      return t("web.machineFeeds.leave", { site });
    case "import":
      return t("web.import.leave", { site });
    case "pms":
      return t("web.leave-guard.intro.pms", { site });
    case "reports":
      return t("web.leave-guard.intro.reports", { site });
    case "automation-rules":
      return t("web.leave-guard.intro.automation-rules", { site });
  }
}
