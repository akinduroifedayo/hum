import type { HomeDestinations, Session } from "@hum/session";
import {
  type AddAction,
  addActions,
  reaches,
  type TabId,
  tabLayout,
} from "../shell/tabs.ts";

/** What the phone's shell already opens, on iOS and Android alike. */
export interface PhoneDestinations {
  session: Session;
  /** The add actions that can open now. */
  ready: Record<AddAction, boolean>;
  runAdd: (action: AddAction) => void;
  selectTab: (tab: TabId) => void;
  openWeek: (() => void) | undefined;
  openInboxList: (list: "requests" | "conflicts") => void;
  openScreen: (screen: "people" | "sites") => void;
  openPurchases: (() => void) | undefined;
  openMyRequests: (() => void) | undefined;
  /** Inbox's own unread, without what waits for review, and request updates. */
  unread: { inbox: number; requests: number };
}

export function phoneHomeDestinations({
  session,
  ready,
  runAdd,
  selectTab,
  openWeek,
  openInboxList,
  openScreen,
  openPurchases,
  openMyRequests,
  unread,
}: PhoneDestinations): HomeDestinations {
  const who = {
    held: session.rolesAt[session.currentSiteCode] ?? [],
    guest: session.guest !== undefined,
  };
  const layout = tabLayout(who);
  const adds = addActions(who);
  const to = (open: (() => void) | undefined) => open && { open };
  const add = (action: AddAction) =>
    ready[action] && adds.includes(action)
      ? { open: () => runAdd(action) }
      : undefined;
  const on = (tab: TabId, open: () => void) =>
    reaches(layout, tab) ? { open } : undefined;
  const inbox = on("inbox", () => selectTab("inbox"));
  return {
    new_work_order: add("work-order"),
    assign_work: to(openWeek),
    report_problem: add("request"),
    flag_equipment: add("flag"),
    request_triage: on("inbox", () => openInboxList("requests")),
    work_order_review: on("work", () => selectTab("work")),
    conflict_review: on("inbox", () => openInboxList("conflicts")),
    purchase_approvals: to(openPurchases),
    people: { open: () => openScreen("people") },
    site_settings: { open: () => openScreen("sites") },
    inbox: inbox && { ...inbox, unread: { count: unread.inbox, more: false } },
    my_requests: openMyRequests && {
      open: openMyRequests,
      unread: { count: unread.requests, more: false },
    },
  };
}
