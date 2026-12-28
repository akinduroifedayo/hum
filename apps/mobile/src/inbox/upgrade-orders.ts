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

type Page =
  | (UpgradeOrdersPage & { version?: string })
  | "gone"
  | "unsupported"
  | "denied"
  | "failed";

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
    let version: string | undefined;
    const call = apiCaller(server, (body) => ({ body }), {
      ...options,
      fetch: async (url, init) => {
        const reply = await send(url, init);
        status = reply.status;
        version = reply.headers.get("X-Hum-Orders-Version") ?? undefined;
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
      return { ...parseUpgradeOrdersPage(body), version };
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
  version?: string;
  orders: UpgradeOrder[];
  next: string | null;
  state: "loading" | "ready" | "failed" | "folded" | "gone";
  /** A null order means the disclosure unless retry is set. */
  focus?: { order: string | null; retry?: boolean; back?: boolean };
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
  let visible = true;
  let checking = false;
  let follow: "back" | "button" | null = null;
  let destination: List["focus"];
  let retry: Ask | null = null;
  let focused: string | null = null;
  // Keep a focused link mounted through a replacement spanning several pages.
  let replacement: UpgradeOrder[] | null = null;
  function show(next: List | null) {
    if (!next?.orders.length) replacement = null;
    list = next;
    destination = next?.focus;
    for (const notify of listeners) notify();
  }
  function stop() {
    request?.abort();
    request = null;
    checking = false;
  }
  function focusMoved() {
    follow = null;
    destination = undefined;
  }
  function close() {
    stop();
    focusMoved();
    focused = null;
    retry = null;
    show(null);
  }

  function failed() {
    if (!list || !retry) return;
    // After a known change the old links cannot be trusted, including
    // when the connection drops halfway through restoring a focused link.
    const discard = retry.reloaded;
    const focus =
      follow === "button"
        ? { order: null, retry: true }
        : discard && focused
          ? { order: null }
          : undefined;
    follow = null;
    if (discard) {
      focused = null;
      retry = { ...retry, after: null };
    }
    show({
      ...list,
      ...(discard && { orders: [], next: null, version: undefined }),
      state: "failed",
      focus,
    });
  }

  // A check never replaces the person's retry cursor or publishes a
  // loading state. A press can supersede it, never the reverse.
  async function load(ask: Ask, check = false): Promise<void> {
    if (!list) return;
    stop();
    if (!check) {
      if (ask.after === null) replacement = null;
      retry = ask;
      if (!online) return failed();
    }
    const pending = new AbortController();
    request = pending;
    checking = check;
    if (!check) show({ ...list, focus: undefined, state: "loading" });
    if (!list || request !== pending) return;
    const page = await read(list.id, list.site, ask.after, pending.signal);
    if (request !== pending || !list) return;
    request = null;
    checking = false;
    if (page === "failed") {
      if (!check) failed();
      return;
    }
    if (page === "denied") {
      close();
      refresh();
      return;
    }
    if (page === "gone" || page === "unsupported") {
      retry = null;
      focusMoved();
      focused = null;
      show({
        ...list,
        focus: undefined,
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
    const changed =
      page.count !== list.count ||
      (list.version !== undefined &&
        page.version !== undefined &&
        list.version !== page.version);
    if (check && !changed) return;
    // A changed background check already has the fresh first page.
    const replacing = check || ask.reloaded;
    if (!replacing && changed) {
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
      version: ask.after === null ? page.version : list.version,
      orders: [...orders.values()],
      next: page.next,
    };
    if (replacing && focused && !orders.has(focused) && page.next !== null) {
      replacement = next.orders;
      list = { ...list, count: page.count, version: next.version };
      return load({ ...ask, after: page.next, reloaded: true });
    }
    replacement = null;
    if (ask.seek && !orders.has(ask.seek) && page.next !== null) {
      list = next;
      return load({ ...ask, after: page.next });
    }
    retry = null;
    const oldIds =
      follow === "button" && !ask.seek
        ? new Set(list.orders.map((o) => o.id))
        : null;
    const focus = oldIds
      ? { order: next.orders.find((o) => !oldIds.has(o.id))?.id ?? null }
      : ask.seek && follow
        ? { order: orders.has(ask.seek) ? ask.seek : null, back: true }
        : focused && !orders.has(focused)
          ? { order: null }
          : undefined;
    follow = null;
    if (focus) focused = null;
    show({ ...next, state: "ready", focus });
  }

  function start(row: NotificationView, seek?: string) {
    if (row.kind !== "approval_upgrade_summary" || !row.site_id) return;
    const count = row.what.params.count ?? 0;
    stop();
    focusMoved();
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
    if (seek) follow = "back";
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
    watch(value: boolean) {
      visible = value;
      if (!visible) {
        if (checking) stop();
        focusMoved();
      }
    },
    focusMoved,
    wantsFocus(target: NonNullable<List["focus"]>) {
      return visible && target === destination;
    },
    connect(value: boolean) {
      online = value;
      if (!online && checking) stop();
      if (!online && list?.state === "loading") {
        stop();
        failed();
      }
    },
    reconcile(rows: readonly NotificationView[], refreshed = false) {
      if (!list) return;
      const row = rows.find(
        (r) => r.id === list?.id && r.site_id === list.site,
      );
      const count = row?.what.params.count;
      if (!count) return close();
      if (list.state === "gone") return;
      if (count === list.feedCount) {
        if (
          refreshed &&
          visible &&
          online &&
          !request &&
          list.version &&
          (list.state === "ready" || list.state === "failed")
        )
          return load({ after: null }, true);
        return;
      }
      list = { ...list, feedCount: count };
      if (count === list.count) return;
      list = { ...list, count };
      if (list.state === "folded") return show(list);
      return load({ after: null, reloaded: true, seek: retry?.seek });
    },
    focus(order: string, on: boolean) {
      if (on) {
        focusMoved();
        focused = order;
      } else if (focused === order) focused = null;
    },
    reopen(row: NotificationView, order: string) {
      return start(row, order);
    },
    toggle(row: NotificationView) {
      if (list?.id === row.id && list.state !== "folded") {
        stop();
        focusMoved();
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
      const ask =
        list?.state === "failed"
          ? retry
          : list?.state === "ready" && list.next !== null
            ? { after: list.next }
            : null;
      if (!ask) return;
      focused = null;
      follow = "button";
      return load(ask);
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
          ...(order.title_by && { title_by: order.title_by }),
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
