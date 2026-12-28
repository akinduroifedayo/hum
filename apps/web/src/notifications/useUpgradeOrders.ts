import { type NotificationView, UPGRADE_PAGE_SIZE } from "@hum/session";
import { useLayoutEffect, useRef, useState } from "react";
import type { NotificationsApi, OrdersPage } from "../notifications-api.ts";

type View = {
  page: OrdersPage | null;
  status: "loading" | "ready" | "failed";
};
const initial: View = { page: null, status: "loading" };

export type DetailCount = {
  feed: NotificationView["what"];
  count: number;
  refusedCount?: number;
};

export interface OrdersProps {
  returnOrder?: string;
  site: string;
  count: number;
  check: string;
  online: boolean;
  load: NotificationsApi["upgradeOrders"];
  report: (value: DetailCount) => void;
  refresh: () => void;
}

/** When the whole row goes, return to the active filter without changing it. */
export function focusOutsideSummary(node: HTMLElement | null) {
  const owner = node?.closest(".notif-row");
  if (owner?.contains(document.activeElement))
    owner
      .closest(".notif-list")
      ?.querySelector<HTMLButtonElement>(
        ".notif-filters button[aria-checked=true]",
      )
      ?.focus();
}

/** Only the open disclosure checks its projection, even when the feed poll failed.
 * Keep a verified prefix across transient failures. A new version invalidates
 * the whole prefix, including when the last page has the same count. */
export function useUpgradeOrders(
  { id: notification, what }: NotificationView,
  {
    site,
    count,
    check,
    online,
    load,
    report,
    refresh,
    returnOrder,
  }: OrdersProps,
) {
  const list = useRef<HTMLUListElement>(null);
  const [view, show] = useState<View>(initial);
  const [request, ask] = useState(0);
  const saved = useRef(initial);
  const pages = useRef(1);
  const userAction = useRef(false);
  const focus = useRef<{
    id?: string;
    top: number | null;
    index: number;
  } | null>(returnOrder ? { id: returnOrder, top: null, index: -1 } : null);
  const height = useRef(0);
  const previous = useRef({
    site,
    notification,
    what,
    count,
    check,
    online,
    request,
  });

  function more() {
    const size = saved.current.page?.orders.length ?? 0;
    if (saved.current.status === "ready")
      pages.current = Math.ceil(size / UPGRADE_PAGE_SIZE) + 1;
    // The paging or retry button goes away while its request is pending.
    list.current?.focus({ preventScroll: true });
    userAction.current = true;
    focus.current = { top: 0, index: size };
    ask((n) => n + 1);
  }

  useLayoutEffect(() => {
    const was = previous.current;
    previous.current = {
      site,
      notification,
      what,
      count,
      check,
      online,
      request,
    };
    const switched = was.site !== site || was.notification !== notification;
    const poll =
      !switched &&
      was.request === request &&
      (was.check !== check || was.count !== count || was.what !== what);
    const background = poll || !was.online;
    let current = true;
    if (switched) {
      saved.current = initial;
      pages.current = 1;
      focus.current = null;
      height.current = 0;
      userAction.current = false;
      show(initial);
    }

    // Reserve the list's space while replacing it. Keep only a focus anchor,
    // never the old titles or click targets, once a change is known.
    function invalidate() {
      const node = list.current;
      const active = document.activeElement;
      if (node && !height.current) {
        height.current = node.offsetHeight;
        if (active instanceof HTMLElement && node.contains(active)) {
          if (!userAction.current)
            focus.current = {
              id: active.dataset.order,
              top: active.getBoundingClientRect().top,
              index: -1,
            };
          node.focus({ preventScroll: true });
        }
      }
      saved.current = initial;
      show(initial);
    }

    if (
      !switched &&
      was.what !== what &&
      saved.current.page &&
      saved.current.page.count !== count
    )
      invalidate();

    async function read() {
      let page = saved.current.page;
      // Check a single page per poll, irrespective of how far the person paged.
      let after = background || !page?.version ? null : page.next;
      if (!background || !page) show({ page, status: "loading" });
      let restarts = 0;
      for (;;) {
        const result = await load(notification, site, after, background);
        if (!current) return;
        if (!result.ok) {
          const error = result.error.error;
          if (
            error === "not_found" ||
            error === "no_inbox" ||
            error === "signed_out" ||
            error === "session_ended"
          ) {
            focusOutsideSummary(list.current);
            invalidate();
            report({ feed: what, count: 0, refusedCount: count });
            refresh();
            return;
          }
          if (poll && page && !userAction.current && after === null) return;
          saved.current = { page, status: "failed" };
          break;
        }
        const fresh = result.value;
        report({ feed: what, count: fresh.count });
        if (
          page &&
          (fresh.version !== page.version || fresh.count !== page.count)
        ) {
          invalidate();
          page = null;
          if (after !== null) {
            // During continuous changes, settle on a fresh first page
            // instead of chasing a moving boundary indefinitely.
            restarts++;
            after = null;
            continue;
          }
        }
        if (after === null && page && fresh.version) {
          if (poll && !userAction.current) return;
        } else {
          page =
            after && page
              ? { ...fresh, orders: [...page.orders, ...fresh.orders] }
              : fresh;
        }
        // Only the server knows the request order. Seek by identity, even
        // when an earlier request has a larger work order UUID.
        const wanted = focus.current?.id;
        if (
          !page.next ||
          restarts > 1 ||
          (page.orders.length >= pages.current * UPGRADE_PAGE_SIZE &&
            (!wanted || page.orders.some((order) => order.id === wanted)))
        ) {
          saved.current = { page, status: "ready" };
          pages.current = Math.max(
            1,
            Math.ceil(page.orders.length / UPGRADE_PAGE_SIZE),
          );
          break;
        }
        after = page.next;
      }
      height.current = 0;
      userAction.current = false;
      show(saved.current);
    }
    if (online) void read();
    else show(saved.current);
    return () => {
      current = false;
    };
  }, [
    site,
    notification,
    what,
    count,
    load,
    check,
    report,
    refresh,
    online,
    request,
  ]);

  useLayoutEffect(() => {
    const node = list.current;
    const target = focus.current;
    if (!node || !target) return;
    if (view.status === "loading") {
      if (userAction.current && document.activeElement === node)
        node
          .querySelector<HTMLElement>('[role="status"]')
          ?.focus({ preventScroll: true });
      return;
    }
    focus.current = null;
    const active = document.activeElement;
    if (
      active &&
      active !== document.body &&
      active !== node &&
      !node.contains(active) &&
      !(target.top === null && active.matches(".notif-title-text"))
    )
      return;
    const links = [...node.querySelectorAll<HTMLButtonElement>("[data-order]")];
    const button = target.id
      ? links.find((link) => link.dataset.order === target.id)
      : view.status === "failed"
        ? node.querySelector<HTMLButtonElement>(".hum-btn")
        : links[target.index];
    if (button && target.id && target.top !== null) {
      button.focus({ preventScroll: true });
      const scroller =
        node.closest(".notif-panel-body") ?? node.closest(".notif-page");
      if (scroller)
        scroller.scrollTop += button.getBoundingClientRect().top - target.top;
    } else (button ?? (node.previousElementSibling as HTMLElement))?.focus();
  }, [view]);

  return { ...view, list, height: height.current, more };
}
