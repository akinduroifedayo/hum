import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { it } from "node:test";
import {
  AUTOMATIC_READ_HEADER,
  openingBacklogView,
} from "@hum/session";
import { agentProposalsApi } from "../src/agent-proposals/api.ts";
import { auditApi } from "../src/audit/api.ts";
import { type Pages, useAuditPages } from "../src/audit/pages.ts";
import type { AuditFilter } from "../src/audit/types.ts";
import { automaticReads } from "../src/auth/server.ts";
import { monitorApi, shortagesRead } from "../src/home/monitor-api.ts";
import { partsApi } from "../src/parts/api.ts";
import { phonePurchases } from "../src/parts/purchase-order-api.ts";

// What the phone reads again by itself, or without showing what Hum says of
// an approval, says so, so it tells nobody of a rejection and their start
// with no signal stands (#1488, Approval rule 7).

const SERVER = "https://hum.example.test";
type Net = (url: string, init: RequestInit) => Promise<Response>;

/** A server that answers `body`, and who each read was from. */
function server(body: unknown = null) {
  const asked: string[] = [];
  const fetch: Net = async (url, init) => {
    const automatic =
      new Headers(init.headers).get(AUTOMATIC_READ_HEADER) === "1";
    asked.push(`${automatic ? "timer" : "person"} ${new URL(url).pathname}`);
    return body === null
      ? Response.json({ error: "server_error" }, { status: 500 })
      : Response.json(body);
  };
  return { fetch, asked: () => asked.splice(0) };
}
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

it("says so for Home's timers, and not for what a person opens", async () => {
  const { fetch, asked } = server();
  const { signal } = new AbortController();
  for (const [by, net] of [
    ["person", fetch],
    ["timer", automaticReads(fetch)],
  ] as const) {
    const at = [SERVER, "token", "s1", { fetch: net }] as const;
    await monitorApi(...at).widget(
      "assigned_work",
      openingBacklogView.filters,
      signal,
    );
    await shortagesRead(...at)(signal);
    assert.deepEqual(asked(), [
      `${by} /api/sites/s1/monitor/assigned_work`,
      `${by} /api/sites/s1/monitor/shortages`,
    ]);
  }
});

it("takes one field of a work order as nobody's look at it", async () => {
  const { fetch, asked } = server();
  await agentProposalsApi(SERVER, "token", { fetch }).agentFields("w1");
  await phonePurchases(SERVER, "token", { fetch }).serviceBookings(
    "w1",
    new AbortController().signal,
  );
  await partsApi(SERVER, "token", { fetch }).assignedBinCount?.("w1");
  assert.deepEqual(asked(), Array(3).fill("timer /api/work-orders/w1"));
});

type Slot = { value?: unknown; deps?: readonly unknown[]; stop?: unknown };
const internals = createRequire(import.meta.url)(
  "react",
).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
/** Runs a hook as React would, without a screen. */
function running<Given>(hook: (given: Given) => void) {
  const slots: Slot[] = [];
  let at = 0;
  let due: (() => void)[] = [];
  const slot = (value: () => unknown): Slot => {
    const i = at++;
    slots[i] ??= { value: value() };
    return slots[i];
  };
  const hooks = {
    useRef: (value: unknown) => slot(() => ({ current: value })).value,
    useState(initial: unknown) {
      const s = slot(() => initial);
      const set = (next: unknown) => {
        s.value = typeof next === "function" ? next(s.value) : next;
      };
      return [s.value, set];
    },
    useEffect(run: () => unknown, deps: readonly unknown[]) {
      const s = slot(() => undefined);
      if (s.deps?.every((dep, i) => Object.is(dep, deps[i]))) return;
      s.deps = deps;
      due.push(() => {
        if (typeof s.stop === "function") s.stop();
        s.stop = run();
      });
    },
  };
  return async (given: Given) => {
    for (let turn = 0; turn < 4; turn++) {
      at = 0;
      due = [];
      const was = internals.H;
      internals.H = hooks;
      try {
        hook(given);
      } finally {
        internals.H = was;
      }
      for (const run of due) run();
      await settle();
      await settle();
    }
  };
}

it("reads a record's Activity again as the timer after a sync and once a connection is back", async () => {
  const { fetch, asked } = server({
    entries: [],
    total: 0,
    nextCursor: null,
    timeZone: "America/Chicago",
    people: [],
    activityCounts: {},
  });
  const api = auditApi(SERVER, "token", "s1", { fetch });
  const scope = {
    server: SERVER,
    personId: "p-1",
    siteId: "s1",
    access: "-|Manager",
  };
  let pages!: Pages;
  let given = {
    online: true,
    filter: { table: "work_order", record: "w1" } as AuditFilter,
    writes: 0,
  };
  const turn = running(({ online, filter, writes }: typeof given) => {
    pages = useAuditPages(
      { api, scope, online, onLost: () => assert.fail("nothing was lost") },
      filter,
      writes,
    );
  });
  const after = async (change: Partial<typeof given>) => {
    given = { ...given, ...change };
    await turn(given);
    return asked().map((ask) => ask.split(" ")[0]);
  };
  assert.deepEqual(await after({}), ["person"], "opening the record");
  assert.deepEqual(await after({ writes: 1 }), ["timer"], "after a sync");
  assert.deepEqual(await after({ online: false }), []);
  assert.deepEqual(await after({ online: true }), ["timer"], "back online");
  pages.retry();
  assert.deepEqual(await after({}), ["person"], "Try again");
  assert.deepEqual(
    await after({ filter: { ...given.filter, activity: "Status" } }),
    ["person"],
    "a filter",
  );
  assert.deepEqual(
    await after({ filter: { table: "work_order", record: "w2" } }),
    ["person"],
    "another record",
  );
});

it("reads it as the person's when it was opened with no connection", async () => {
  const { fetch, asked } = server();
  const api = auditApi(SERVER, "token", "s1", { fetch });
  const scope = {
    server: SERVER,
    personId: "p-2",
    siteId: "s1",
    access: "-|Manager",
  };
  const turn = running((online: boolean) => {
    useAuditPages({ api, scope, online, onLost() {} }, { record: "w3" }, 0);
  });
  await turn(false);
  await turn(true);
  assert.deepEqual(asked(), ["person /api/sites/s1/audit"]);
});
