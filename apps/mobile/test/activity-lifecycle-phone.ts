import { randomUUID } from "node:crypto";
import { workOrderLists } from "@hum/session";
import { DeviceStore, httpTransport } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { auditApi } from "../src/audit/api.ts";
import { auditMemory } from "../src/audit/memory.ts";
import type { RecordActivity } from "../src/audit/ui.tsx";
import type { SyncLane } from "../src/sync/lane.ts";
import { syncLane } from "../src/sync/lane.ts";
import { workOrdersOf } from "../src/work-orders/store.ts";
import { running, shipped } from "./activity-unavailable-rig.ts";

// One phone in a process of its own (#1701), so ending the process is a cold
// start: its store on a real file, the shipped sync lane, Activity hooks and
// memory, over HTTP to a running Hum. `signIn` and `signOut` follow the order
// of the session effect in SignedIn.tsx, which needs the phone itself.

type Net = "on" | "off" | "held";
export interface SignInOptions {
  base: string;
  token: string;
  file: string;
  personId: string;
  siteId: string;
  identity?: string;
  net?: Partial<Record<"sync" | "audit", Net>>;
}
/** What the phone shows and holds of one work order. */
export interface Seen {
  /** The work order's title in the list, which is how a person opens it. */
  listed: string | null;
  gone: boolean;
  comments: string[];
  photos: number;
  history: number;
  /** The tab's own count, or null for none. */
  count: number | null;
  entries: number;
  connection: string;
  stored: { order: "live" | "removed" | null; comments: number };
}

const files = ["comments/Thread.tsx"] as const;
const { useRecordActivity } = shipped("audit/ui.tsx", files) as {
  useRecordActivity: (a: unknown, t: string, id: string) => RecordActivity;
};
const { PhoneComments } = shipped("comments/Thread.tsx", files) as {
  PhoneComments: { _currentValue: unknown };
};

const net: Record<"sync" | "audit", Net> = { sync: "on", audit: "on" };
const kind = (url: string) => (url.includes("/audit") ? "audit" : "sync");
const send = (async (url: string, init: RequestInit = {}) => {
  const say = net[kind(url)];
  if (say === "off") throw new TypeError("no connection");
  if (say === "held")
    await new Promise((_, reject) =>
      init.signal?.addEventListener("abort", () =>
        reject(new TypeError("stopped")),
      ),
    );
  return fetch(url, init);
}) as never;

let given: SignInOptions;
let store: DeviceStore | null = null;
let lane: SyncLane | null = null;
let connection = "online";
let writes = 0;
let shown: RecordActivity | null = null;
let page: ReturnType<typeof running<string>> | null = null;
let on = "";
let paints: Seen[] = [];

function look(): Seen {
  const listed = store
    ? Object.values(
        workOrderLists(
          workOrdersOf(
            store,
            given.siteId,
            { id: given.personId, name: "Mina Park", role: "Manager" },
            [],
          ).orders,
        ) as unknown as Record<string, unknown>,
      )
        .flat()
        .find((o) => (o as { id?: string })?.id === on)
    : undefined;
  const row = store?.record("work_order", on);
  const views = shown?.thread?.views ?? [];
  return {
    listed: (listed as { title?: string } | undefined)?.title ?? null,
    gone: shown?.gone ?? false,
    comments: views.map((v) => v.body ?? "").sort(),
    photos: views.reduce((n, v) => n + v.photos.length, 0),
    history: views.reduce((n, v) => n + (v.history?.length ?? 0), 0),
    count: shown?.all ?? null,
    entries: shown?.trail?.entries.length ?? 0,
    connection,
    stored: {
      order: !row ? null : row.data.deleted_at ? "removed" : "live",
      comments: store?.confirmedRecords("comment").length ?? 0,
    },
  };
}

const does = {
  signIn(options: SignInOptions) {
    given = options;
    connection = "online";
    Object.assign(net, { sync: "on", audit: "on" }, options.net);
    const opened = DeviceStore.open(nodeSqliteDriver(options.file));
    store = opened;
    lane = syncLane({
      syncIdentity: options.identity,
      store: opened,
      transport: httpTransport({
        syncIdentity: options.identity,
        baseUrl: options.base,
        token: () => options.token,
        fetch: send,
      }),
      linkUp: true,
      active: true,
      onStatus: (status) => {
        connection = status.connection;
      },
      onSynced: () => {},
      onLost: () => {},
    });
    lane.sync();
  },
  signOut() {
    page?.close();
    page = null;
    shown = null;
    auditMemory.clear();
    lane?.retire();
    lane = null;
    store?.close();
    store = null;
  },
  async open(id: string): Promise<Seen> {
    page?.close();
    on = id;
    paints = [];
    page = running((order: string) => {
      const access = {
        api: auditApi(given.base, given.token, given.siteId, {
          fetch: send,
          timeoutMs: 1_000,
        }),
        scope: {
          server: given.base,
          personId: given.personId,
          siteId: given.siteId,
          access: "-|Manager",
        },
        online: connection === "online",
        maySee: true,
        writes,
        unsent: () => false,
        onGone: () => lane?.sync(),
        onLost() {},
      };
      PhoneComments._currentValue = {
        store,
        viewer: { id: given.personId, name: "Mina Park", roles: ["Manager"] },
        siteId: given.siteId,
        zone: "UTC",
        write() {},
      };
      shown = useRecordActivity(access, "work_order", order);
      paints.push(look());
    });
    await page(id);
    return paints[0] ?? look();
  },
  async look() {
    await page?.(on);
    return look();
  },
  /** Reads Activity again, as after any save here. */
  async again() {
    writes += 1;
    await page?.(on);
    return look();
  },
  net(next: Partial<typeof net>) {
    Object.assign(net, next);
  },
  /** Syncs, and waits for that sync to end. */
  sync: () =>
    new Promise<string>((done) => lane?.sync("sync", (_, how) => done(how))),
  active: (now: boolean) => lane?.setActive(now),
  comment(body: string) {
    return store?.create("comment", given.siteId, {
      work_order_id: on,
      body,
      mentions: [],
      to_requester: false,
    }).record_id;
  },
  outbox: () => store?.outbox(),
  id: () => randomUUID(),
};
export type Phone = {
  [K in keyof typeof does]: (
    ...args: Parameters<(typeof does)[K]>
  ) => Promise<Awaited<ReturnType<(typeof does)[K]>>>;
};

process.on("message", async (told: unknown) => {
  const { n, name, args } = told as {
    n: number;
    name: keyof typeof does;
    args: unknown[];
  };
  try {
    const run = does[name] as (...given: unknown[]) => unknown;
    process.send?.({ n, value: await run(...args) });
  } catch (error) {
    process.send?.({ n, error: String((error as Error).stack) });
  }
});
