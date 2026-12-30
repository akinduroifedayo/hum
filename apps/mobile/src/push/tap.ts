import { type RowTarget, recordTarget } from "../inbox/notifications.ts";
import type { NotificationView } from "../inbox/notifications-api.ts";
import type { TapTarget } from "./receive.ts";

/**
 * What a tapped push does in the shell (#414, DESIGN.md "Push
 * notifications"). Pure, so Node tests run it; `PhoneShell` carries it out.
 *
 * A record's push first opens the record's site when that isn't the open
 * one and the person has it (`switchSite`, a site code); the shell asks
 * again once the site is open. Then the Inbox opens: at the record, as its
 * feed row would (the rule 9 fetching state named by the push's code), at the
 * approval that a waiting one's push names (#1488), or,
 * for a placeholder, a record the phone opens no page for, or an approval or
 * a paused rule whose site is missing or not one it knows the person has, at
 * the top of the feed.
 */
export interface TapPlan {
  switchSite: string | null;
  tab: "inbox";
  scrollToTop: boolean;
  open:
    | Exclude<RowTarget, { kind: "none" }>
    | { kind: "approval"; id: string }
    | null;
}

export interface TapPlace {
  /** The open site. */
  siteId: string;
  /** The sites the person has, as this phone last heard. */
  sites: readonly { id: string; code: string }[];
  /** The open site's saved feed rows. */
  rows: readonly NotificationView[];
  onPhone: (table: string, id: string) => boolean;
}

const INBOX_TOP: TapPlan = {
  switchSite: null,
  tab: "inbox",
  scrollToTop: true,
  open: null,
};

export function tapPlan(tap: TapTarget, here: TapPlace): TapPlan {
  if (tap.kind !== "record") return INBOX_TOP;
  const target = tap.approvalId
    ? { kind: "approval" as const, id: tap.approvalId }
    : recordTarget(tap, here.rows, here.onPhone);
  if (target.kind === "none") return INBOX_TOP;
  const elsewhere =
    tap.siteId !== null && tap.siteId !== here.siteId
      ? here.sites.find((site) => site.id === tap.siteId)
      : undefined;
  // Hum is asked for these by ID at the open site, so that must be their own.
  const asksHum =
    target.kind === "approval" || target.table === "automation_rule";
  if (asksHum && !elsewhere && tap.siteId !== here.siteId) return INBOX_TOP;
  if (elsewhere)
    return {
      switchSite: elsewhere.code,
      tab: "inbox",
      scrollToTop: false,
      open: null,
    };
  return { switchSite: null, tab: "inbox", scrollToTop: false, open: target };
}
