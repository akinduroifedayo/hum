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
}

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
  function show(next: List | null) {
    list = next;
    for (const notify of listeners) notify();
  }
  function close() {
    request?.abort();
    request = null;
    show(null);
  }

  async function load(from: List) {
    if (!online) {
      show({ ...from, state: "failed" });
      return;
    }
    const pending = new AbortController();
    request = pending;
    show({ ...from, state: "loading" });
    let orders = new Map(from.orders.map((o) => [o.id, o]));
    let after = from.next;
    let count = from.count;
    for (;;) {
      const page = await read(from.id, from.site, after, pending.signal);
      if (request !== pending) return;
      if (page === "failed") {
        show({ ...from, state: "failed" });
        return;
      }
      if (page === "denied") {
        close();
        refresh();
        return;
      }
      if (page === "gone" || page === "unsupported") {
        show({
          ...from,
          state: page === "gone" ? "gone" : "folded",
          orders: [],
          next: null,
        });
        refresh();
        if (page === "unsupported") approvals();
        return;
      }
      // A decision can remove even the last id of the previous page.
      // Rebuild the requested range before replacing any links on screen.
      if (after && page.count !== count) {
        orders = new Map();
        after = null;
        continue;
      }
      count = page.count;
      for (const order of page.orders) orders.set(order.id, order);
      if (page.next && page.next === after) {
        show({ ...from, state: "failed" });
        return;
      }
      after = page.next;
      if (!after || orders.size > from.orders.length) break;
    }
    show({
      ...from,
      state: "ready",
      count,
      orders: [...orders.values()],
      next: after,
    });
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
        request?.abort();
        request = null;
        show({ ...list, state: "failed" });
      }
    },
    reconcile(rows: readonly NotificationView[]) {
      if (!list) return;
      const row = rows.find(
        (r) => r.id === list?.id && r.site_id === list.site,
      );
      if (
        !row ||
        (row.what.params.count !== list.feedCount &&
          row.what.params.count !== list.count)
      )
        close();
    },
    async toggle(row: NotificationView) {
      if (row.kind !== "approval_upgrade_summary" || !row.site_id) return;
      const current = list?.id === row.id ? list : null;
      close();
      if (current && current.state !== "folded") {
        show({ ...current, state: "folded", orders: [], next: null });
        return;
      }
      await load({
        id: row.id,
        site: row.site_id,
        feedCount: current?.feedCount ?? row.what.params.count ?? 0,
        count: current?.count ?? row.what.params.count ?? 0,
        state: "loading",
        orders: [],
        next: null,
      });
    },
    async more() {
      if (
        list &&
        (list.state === "failed" || (list.state === "ready" && list.next))
      )
        await load(list);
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
