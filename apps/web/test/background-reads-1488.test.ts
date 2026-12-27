import assert from "node:assert/strict";
import { after, afterEach, before, it, type TestContext } from "node:test";
import {
  AUTOMATIC_READ_HEADER,
  defaultPrioritySetting,
  MONITOR_REFRESH_MS,
  sampleSession,
  withRole,
} from "@hum/session";
import { type Fetch, writeSignal } from "../src/api-call.ts";
import { createAuditApi } from "../src/audit-api.ts";
import type { WorkOrders } from "../src/work-orders/useWorkOrders.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";
import { mount, type Props, unmountAll } from "./drive-component.ts";
import { settle } from "./drive-form.ts";

// What the web reads again by itself says so, and what a person opens doesn't,
// so only what they open tells them of a rejection (#1488, Approval rule 7).

const { useWorkOrders } = await import("../src/work-orders/useWorkOrders.ts");
const { AssetWork } = await import("../src/work-orders/AssetWork.tsx");
const { AuditContext, useRecordActivity } = await import(
  "../src/audit/RecordActivity.tsx"
);
const { useAuditTrail } = await import("../src/audit/useAuditTrail.ts");
const { createHomeVisit, useHomeMonitor } = await import(
  "../src/home/useHome.ts"
);

const page = globalThis as { document?: unknown; window?: unknown };
before(() => {
  page.document = {
    visibilityState: "visible",
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  page.window ??= globalThis;
});
afterEach(unmountAll);
after(() => {
  delete page.document;
});

/** A server that answers `body`, and who each read was from. */
function server(body: unknown = null) {
  const asked: string[] = [];
  let answer = body;
  const fetchImpl: Fetch = async (input, init) => {
    const { pathname } = new URL(String(input), "http://hum.test");
    const automatic =
      new Headers(init?.headers).get(AUTOMATIC_READ_HEADER) === "1";
    asked.push(`${automatic ? "timer" : "person"} ${pathname}`);
    return answer === null
      ? Response.json({ error: "server_error" }, { status: 500 })
      : Response.json(answer);
  };
  return {
    fetchImpl,
    says: (next: unknown) => {
      answer = next;
    },
    /** What was asked for since the last look. */
    asked: () => asked.splice(0),
  };
}
/** Runs a hook, or draws a part, until nothing more changes. */
function running(type: Parameters<typeof mount>[0], first: Props) {
  let props = first;
  const drawn = mount(type, props);
  const turn = async (next: Props = {}) => {
    props = { ...props, ...next };
    drawn.update(props);
    for (let i = 0; i < 3; i++) {
      drawn.tree();
      await settle();
    }
  };
  return turn;
}

const ORDERS = {
  work_orders: [],
  sub_types: [],
  priority_setting: defaultPrioritySetting,
  shifts: [],
  crews: [],
  people: [],
};

it("says so in a work order, an asset's work and the audit trail when no person asked", async () => {
  const { fetchImpl, asked } = server();
  const works = createWorkOrdersApi(fetchImpl);
  const audit = createAuditApi(fetchImpl);
  for (const automatic of [undefined, false, true]) {
    await works.detail("w1", automatic);
    await works.forAsset("a1", automatic);
    await audit.page("s1", {}, automatic);
    const by = automatic ? "timer" : "person";
    assert.deepEqual(asked(), [
      `${by} /api/work-orders/w1`,
      `${by} /api/assets/a1/work-orders`,
      `${by} /api/sites/s1/audit`,
    ]);
  }
});

function openWorks(fetchImpl: Fetch, online: boolean) {
  let works!: WorkOrders;
  const turn = running(
    (given) => {
      works = useWorkOrders(given as never);
      return null;
    },
    {
      api: createWorkOrdersApi(fetchImpl),
      siteId: "s1",
      online,
      active: true,
      refreshProjection: false,
      watchQueue: false,
    },
  );
  return { turn, works: () => works };
}

it("reads the work orders again as the timer once a connection is back", async () => {
  const { fetchImpl, asked } = server(ORDERS);
  const { turn } = openWorks(fetchImpl, true);
  await turn();
  const LIST = "/api/sites/s1/work-orders";
  assert.deepEqual(asked(), [`person ${LIST}`], "opening the page");
  await turn({ online: false });
  asked();
  await turn({ online: true });
  assert.deepEqual(asked(), [`timer ${LIST}`]);
  await turn({ active: false });
  await turn({ active: true });
  assert.deepEqual(asked(), [`person ${LIST}`], "coming back to the page");
});

it("reads them as the person's when the page was opened with no connection", async () => {
  const { fetchImpl, asked } = server();
  const { turn } = openWorks(fetchImpl, false);
  await turn();
  asked();
  await turn({ online: true });
  assert.deepEqual(asked(), ["person /api/sites/s1/work-orders"]);
});

it("reads one work order, and the list, for a person or by itself", async () => {
  const { fetchImpl, asked } = server(ORDERS);
  const { turn, works } = openWorks(fetchImpl, true);
  await turn();
  asked();
  await works().loadDetail("w1");
  await works().loadDetail("w1", true);
  works().reload();
  works().reloadAutomatically();
  await turn();
  assert.deepEqual(asked(), [
    "person /api/work-orders/w1",
    "timer /api/work-orders/w1",
    "person /api/sites/s1/work-orders",
    "timer /api/sites/s1/work-orders",
  ]);
});

it("reads an asset's work again as the timer when the asset changed under it", async () => {
  const { fetchImpl, asked } = server({
    work_orders: [],
    child_assets: 0,
    downtime_work_order_ids: [],
    cancel_reasons: {},
  });
  const asset = { id: "a1", version: 1, name: "Example Press" };
  const turn = running(AssetWork as never, {
    api: createWorkOrdersApi(fetchImpl),
    asset,
    assets: [],
    timeZone: "America/Chicago",
    mayCorrect: false,
    online: true,
    onOpen() {},
    onOpenRow() {},
    onDowntimeChanged() {},
  });
  await turn();
  assert.deepEqual(asked(), ["person /api/assets/a1/work-orders"]);
  await turn({ asset: { ...asset, version: 2 } });
  assert.deepEqual(asked(), ["timer /api/assets/a1/work-orders"]);
  await turn({ asset: { ...asset, id: "a2" } });
  assert.deepEqual(asked(), ["person /api/assets/a2/work-orders"]);
});

const TRAIL = {
  entries: [],
  total: 0,
  nextCursor: null,
  timeZone: "America/Chicago",
  people: [],
  activityCounts: {},
};

it("reads a record's Activity again as the timer after a save and once a connection is back", async (t) => {
  const { fetchImpl, asked } = server(TRAIL);
  const audits = () => asked().filter((path) => path.endsWith("/audit"));
  const context = AuditContext as unknown as { _currentValue: unknown };
  t.after(() => {
    context._currentValue = null;
  });
  const shell = {
    api: createAuditApi(fetchImpl),
    session: withRole(sampleSession, "Manager"),
    scope: "org/p-1/s1",
    siteId: "s1",
    timeZone: "America/Chicago",
    onSignedOut() {},
  };
  let record: ReturnType<typeof useRecordActivity> = null;
  const turn = running(
    ({ id, online }) => {
      context._currentValue = { ...shell, online };
      record = useRecordActivity("pm", id, "Example PM");
      return null;
    },
    { id: "r1", online: true },
  );
  const AUDIT = "/api/sites/s1/audit";
  await turn();
  assert.deepEqual(audits(), [`person ${AUDIT}`], "opening the record");
  writeSignal.announce();
  await turn();
  assert.deepEqual(audits(), [`timer ${AUDIT}`], "after a save");
  await turn({ online: false });
  await turn({ online: true });
  assert.deepEqual(audits(), [`timer ${AUDIT}`], "back online");
  const shown = () => record ?? assert.fail("no Activity");
  shown().retry();
  await turn();
  assert.deepEqual(audits(), [`person ${AUDIT}`], "Try again");
  shown().readAgain();
  await turn();
  assert.deepEqual(audits(), [`timer ${AUDIT}`]);
  shown().setKind("Status");
  await turn();
  assert.deepEqual(audits(), [`person ${AUDIT}`], "a filter");
  await turn({ id: "r2" });
  assert.deepEqual(audits(), [`person ${AUDIT}`], "another record");
});

it("reads the audit trail again as the timer once a connection is back", async () => {
  const { fetchImpl, asked } = server(TRAIL);
  let trail!: ReturnType<typeof useAuditTrail>;
  const kept = new Map<string, string>();
  const store = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
  const nothing = () => {};
  const turn = running(
    (given) => {
      trail = useAuditTrail(given as never);
      return null;
    },
    {
      api: createAuditApi(fetchImpl),
      store,
      scope: "org/p-1/s1",
      siteId: "s1",
      timeZone: "America/Chicago",
      online: true,
      onSignedOut: nothing,
      onRefused: nothing,
    },
  );
  const AUDIT = "/api/sites/s1/audit";
  await turn();
  assert.deepEqual(asked(), [`person ${AUDIT}`]);
  await turn({ online: false });
  await turn({ online: true });
  assert.deepEqual(asked(), [`timer ${AUDIT}`]);
  trail.reload();
  await turn();
  assert.deepEqual(asked(), [`person ${AUDIT}`]);
});

it("asks for Home's widgets as the timer each minute", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { fetchImpl, asked } = server();
  t.mock.method(globalThis, "fetch", fetchImpl);
  const turn = running(
    ({ visit, quiet }) => {
      useHomeMonitor("s1", visit, quiet);
      return null;
    },
    { visit: createHomeVisit(), quiet: { current: false } },
  );
  const by = () => [...new Set(asked().map((ask) => ask.split(" ")[0]))];
  await turn();
  assert.deepEqual(by(), ["person"]);
  t.mock.timers.tick(MONITOR_REFRESH_MS);
  await turn();
  assert.deepEqual(by(), ["timer"]);
});
