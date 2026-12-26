import {
  type NotificationView,
  parseUpgradeOrdersPage,
  type UpgradeOrder,
  type UpgradeOrdersPage,
  upgradeOrdersPath,
} from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { automaticReads, humFetch } from "../auth/server.ts";
import { type RowTarget, rowTarget } from "./notifications.ts";

type Page = UpgradeOrdersPage | "gone" | "unsupported" | "denied" | "failed";

export function upgradeReader(
  server: string,
  token: string,
  options: ApiOptions = {},
) {
  const send = automaticReads(options.fetch ?? humFetch);
  return async (
    id: string,
    site: string,
    after: string | null,
    signal: AbortSignal,
  ): Promise<Page> => {
    let status = 0;
    const call = apiCaller(server, (body) => ({ body }), {
      ...options,
      fetch: async (url, init) => {
        const reply = await send(url, init);
        status = reply.status;
        return reply;
      },
    });
    const answer = await call(
      upgradeOrdersPath(id, site, after),
      { method: "GET", secret: true, token, signal },
      (value) => value,
    );
    if (answer.kind === "refused" && status === 404) {
      // A Hum before the route answers in plain text, including behind its web shell.
      const { body } = answer.error;
      return body &&
        typeof body === "object" &&
        "error" in body &&
        body.error === "not_found" &&
        Object.keys(body).length === 1
        ? "gone"
        : "unsupported";
    }
    if (status === 401 || status === 403) return "denied";
    if (answer.kind !== "ok") return "failed";
    const body = answer.value;
    if (body && typeof body === "object" && "count" in body && body.count === 0)
      return "gone";
    try {
      return parseUpgradeOrdersPage(body);
    } catch {
      return "unsupported";
    }
  };
}

interface List {
  id: string;
  site: string;
  count: number;
  feedCount: number;
  orders: UpgradeOrder[];
  next: string | null;
  state: "loading" | "ready" | "failed" | "folded" | "gone";
  /** A new request to place focus. Null order means the disclosure. */
  focus?: { order: string | null };
}

type Ask = { after: string | null; reloaded?: boolean; seek?: string };

/** Private to this session, site and set of roles. Nothing here enters the feed shelf. */
export function upgradeList(
  read: ReturnType<typeof upgradeReader>,
  refresh: () => void,
  approvals: () => void,
) {
  const listeners = new Set<() => void>();
  let list: List | null = null;
  let request: AbortController | null = null;
  let online = false;
  let retry: Ask | null = null;
  let focused: string | null = null;
  // Keep a focused link mounted through a replacement spanning several pages.
  let replacement: UpgradeOrder[] | null = null;
  function show(next: List | null) {
    if (!next?.orders.length) replacement = null;
    list = next;
    for (const notify of listeners) notify();
  }
  function stop() {
    request?.abort();
    request = null;
  }
  function close() {
    stop();
    focused = null;
    retry = null;
    show(null);
  }

  // A request holds only identifiers while waiting. A late answer can
  // neither reach a new opening nor retain the previous list's titles.
  async function load(ask: Ask): Promise<void> {
    if (!list) return;
    stop();
    if (ask.after === null) replacement = null;
    retry = ask;
    const pending = new AbortController();
    request = pending;
    show({ ...list, focus: undefined, state: online ? "loading" : "failed" });
    if (!online || !list) return;
    const page = await read(list.id, list.site, ask.after, pending.signal);
    if (request !== pending || !list) return;
    request = null;
    if (page === "failed") {
      show({ ...list, state: "failed" });
      return;
    }
    if (page === "denied") {
      close();
      refresh();
      return;
    }
    if (page === "gone" || page === "unsupported") {
      retry = null;
      focused = null;
      show({
        ...list,
        state: page === "gone" ? "gone" : "folded",
        orders: [],
        next: null,
      });
      refresh();
      if (page === "unsupported") approvals();
      return;
    }

    // Keep the current links until the replacement arrives. One restart
    // per action suffices even if another decision races the replacement.
    if (!ask.reloaded && page.count !== list.count) {
      list = { ...list, count: page.count };
      return load({ after: null, reloaded: true, seek: ask.seek });
    }
    const orders = new Map<string, UpgradeOrder>();
    if (ask.after !== null)
      for (const order of replacement ?? list.orders)
        orders.set(order.id, order);
    for (const order of page.orders)
      if (!orders.has(order.id)) orders.set(order.id, order);
    const next = {
      ...list,
      count: page.count,
      orders: [...orders.values()],
      next: page.next,
    };
    if (ask.reloaded && focused && !orders.has(focused) && page.next !== null) {
      replacement = next.orders;
      list = { ...list, count: page.count };
      return load({ ...ask, after: page.next });
    }
    replacement = null;
    if (ask.seek && !orders.has(ask.seek) && page.next !== null) {
      list = next;
      return load({ ...ask, after: page.next });
    }
    retry = null;
    const focus = ask.seek
      ? { order: orders.has(ask.seek) ? ask.seek : null }
      : focused && !orders.has(focused)
        ? { order: null }
        : undefined;
    if (focus) focused = null;
    show({ ...next, state: "ready", focus });
  }

  function start(row: NotificationView, seek?: string) {
    if (row.kind !== "approval_upgrade_summary" || !row.site_id) return;
    const count = row.what.params.count ?? 0;
    stop();
    focused = null;
    list = {
      id: row.id,
      site: row.site_id,
      count,
      feedCount: count,
      orders: [],
      next: null,
      state: "loading",
    };
    return load({ after: null, seek });
  }

  return {
    snapshot: () => list,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    close,
    connect(value: boolean) {
      online = value;
      if (!online && list?.state === "loading") {
        stop();
        show({ ...list, state: "failed" });
      }
    },
    reconcile(rows: readonly NotificationView[]) {
      if (!list) return;
      const row = rows.find(
        (r) => r.id === list?.id && r.site_id === list.site,
      );
      const count = row?.what.params.count;
      if (!count) return close();
      if (list.state === "gone" || count === list.feedCount) return;
      list = { ...list, feedCount: count };
      if (count === list.count) return;
      list = { ...list, count };
      if (list.state === "folded") return show(list);
      return load({ after: null, reloaded: true, seek: retry?.seek });
    },
    focus(order: string, on: boolean) {
      if (on) focused = order;
      else if (focused === order) focused = null;
    },
    reopen(row: NotificationView, order: string) {
      return start(row, order);
    },
    toggle(row: NotificationView) {
      if (list?.id === row.id && list.state !== "folded") {
        stop();
        focused = null;
        retry = null;
        show({
          ...list,
          state: "folded",
          orders: [],
          next: null,
          focus: undefined,
        });
        return;
      }
      return start(row);
    },
    more() {
      if (list?.state === "failed" && retry) return load(retry);
      if (list?.state === "ready" && list.next !== null)
        return load({ after: list.next });
    },
    target(
      order: UpgradeOrder,
      onPhone: (table: string, id: string) => boolean,
    ): RowTarget | null {
      if (!list?.orders.includes(order)) return null;
      const target = rowTarget(
        {
          record_table: "work_order",
          record_id: order.id,
          code: order.code,
          title: order.title,
          comment_id: null,
        },
        onPhone,
      );
      return target.kind === "none" ? null : { ...target, siteId: list.site };
    },
  };
}

export type UpgradeList = ReturnType<typeof upgradeList>;

/** The Inbox origin of a work order, owned by one signed-in session. A site
 * selection dispatches a profile change synchronously. Only its very next
 * commit may open the order. No titles or list data survive the departure. */
export function upgradeJourney() {
  let origin: { site: string; id: string; order: string } | null = null;
  let switching = false;
  function forget() {
    origin = null;
    switching = false;
  }
  return {
    forget,
    leave(
      store: UpgradeList,
      order: string,
      here: string,
      switchTo: (site: string) => boolean,
    ) {
      forget();
      const list = store.snapshot();
      if (!list?.orders.some((o) => o.id === order)) return false;
      const { site, id } = list;
      switching = site !== here;
      if (switching && !switchTo(site)) {
        forget();
        return false;
      }
      origin = { site, id, order };
      store.close();
      return !switching;
    },
    arrive(site: string, inInbox: boolean, feedVisible: boolean) {
      if (!origin) return null;
      if (!inInbox || origin.site !== site) {
        forget();
        return null;
      }
      if (switching) {
        switching = false;
        return { kind: "open" as const, order: origin.order };
      }
      if (!feedVisible) return null;
      const back = origin;
      forget();
      return { kind: "back" as const, ...back };
    },
  };
}
