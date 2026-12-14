import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PmComplianceCyclesAnswer, PmCycleOutcome } from "@hum/session";
import * as session from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import type { ComplianceError } from "../src/pm-compliance/api.ts";
import { complianceCache } from "../src/pm-compliance/cache.ts";
import * as copy from "../src/pm-compliance/copy.ts";
import * as model from "../src/pm-compliance/model.ts";
import { complianceStore } from "../src/pm-compliance/store.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

// The #523 phone report drawn over its real store, with the API answering as
// the server does: `due` asks for no outcome, so left-out cycles come too.

const { PM_COMPLIANCE_START } = model;

const cycle = (
  outcome: PmCycleOutcome,
  over: Record<string, unknown> = {},
) => ({
  pm: {
    id: `pm-${outcome}`,
    number: "PM-0121",
    name: `Service ${outcome}`,
    kind: "asset",
    mode: "fixed",
  },
  asset: { id: "as1", name: "Case Sealer CS-3", code: "CS-3" },
  crew: { id: "c1", name: "Packaging crew" },
  cycle: 1,
  due_on: "2026-11-20",
  due_reading: null,
  on: "2026-11-20",
  outcome,
  still_open: false,
  work_order: null,
  done_on: null,
  window_closed_on: null,
  days_after_window: null,
  reason: null,
  by: null,
  at: null,
  ...over,
});

const route = (asset: string) =>
  cycle("on_time", {
    pm: {
      id: "route",
      number: "PM-0300",
      name: "Compressor round",
      kind: "route",
      mode: "fixed",
    },
    asset: { id: asset, name: `Air Compressor ${asset}`, code: asset },
    done_on: "2026-11-20",
  });

const range = { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" };
const definition = { metric: "Metric words.", target: null, route: "Route." };
const everyCycle = session.parsePmComplianceCyclesAnswer({
  range,
  definition,
  cycles: [
    route("AC-1"),
    route("AC-2"),
    cycle("late", { done_on: "2026-11-24", still_open: true }),
    cycle("paused"),
    cycle("switched_off"),
  ],
});

const totals = {
  due: 3,
  left_out: 2,
  rate: 67,
  counts: {
    on_time: 2,
    early: 0,
    late: 1,
    overdue: 0,
    skipped: 0,
    paused: 1,
    switched_off: 1,
  },
  shares: { on_time: 67, early: 0, late: 33, overdue: 0, skipped: 0 },
};
const report = session.parsePmComplianceAnswer({
  range,
  site: {
    ...totals,
    target: null,
    state: "no_target_set",
    more_on_time_needed: null,
  },
  crews: [],
  assets: [],
  switched_off: { pms: 0, cycles: 0, list: [] },
  assets_with_cycles: 0,
  definition,
});

type Reply<T> = Answer<T, ComplianceError>;
const refused = { kind: "refused", error: { error: "not_found" } } as const;

function phone() {
  const saved = new Map<string, string>();
  const cache = complianceCache(
    {
      get: (key) => saved.get(key) ?? null,
      set: (key, value) => void saved.set(key, value),
      clear: () => saved.clear(),
    },
    { server: "https://hum.example.test", personId: "p1", siteId: "s1" },
  );
  const replies = {
    summary: { kind: "ok", value: report } as Reply<typeof report>,
    cycles: {
      kind: "ok",
      value: everyCycle,
    } as Reply<PmComplianceCyclesAnswer>,
  };
  const store = complianceStore({
    api: {
      summary: async () => replies.summary,
      cycles: async () => replies.cycles,
    },
    cache,
    now: () => 1,
    onLost: () => assert.fail("no session ends here"),
  });
  return { store, replies, saved };
}

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const parts = [
  "Banner",
  "EmptyBlock",
  "FormSheet",
  "InfoRow",
  "Layer",
  "LoadFailedNote",
  "MetaLine",
  "Note",
  "OptionSheet",
  "PushedPage",
  "SecondaryAction",
  "Section",
  "SkeletonRows",
];
const extra = {
  ...session,
  ...copy,
  ...model,
  LEFT_OUT: ["paused", "switched_off"],
  noStore: {},
  nativeLift: () => ({}),
  tabLabels: { home: "Home" },
  usePad: () => ({}),
  useSyncExternalStore: (_: unknown, version: () => number) => version(),
  ...Object.fromEntries(parts.map((name) => [name, stub(name)])),
};
const world: World = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced" } as never,
};

const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === name)
    .map((p) => p.props);

function opened(store: ReturnType<typeof phone>["store"]) {
  const m = mount(
    world,
    "pm-compliance/PmComplianceScreens.tsx",
    "PmComplianceReport",
    extra,
  );
  const props = {
    store,
    timeZone: "America/Chicago",
    online: true,
    covered: false,
    onClose: () => {},
    onOpenPm: () => {},
  };
  return async () => {
    m.show(() => props);
    await new Promise((done) => setImmediate(done));
    const drawn = m.show(() => props).at(-1);
    assert.ok(drawn);
    return drawn;
  };
}

const openDue = (drawn: Drawn) => {
  const row = named(drawn, "InfoRow").find(
    (p) => p.label === copy.cyclesTitle("due"),
  );
  assert.ok(row);
  (row.onPress as () => void)();
};

describe("the PM compliance report on a phone", () => {
  it("opens only the due cycles from Due cycles, as many as its count", async () => {
    const { store } = phone();
    const show = opened(store);
    openDue(await show());
    const drawn = await show();
    const rows = named(drawn, "CycleRow").map(
      (p) => (p.cycle as { outcome: string }).outcome,
    );
    assert.deepEqual(rows, ["on_time", "on_time", "late"]);
    assert.equal(rows.length, report.site.due);
    const page = named(drawn, "PushedPage").find(
      (p) => p.title === copy.cyclesTitle("due"),
    );
    assert.match(String(page?.detail), /^3 cycles/);
  });

  it("keeps two stops of one route cycle apart", async () => {
    const { store } = phone();
    const show = opened(store);
    openDue(await show());
    const keys = named(await show(), "CycleRow").map((p) => p.key);
    assert.equal(new Set(keys).size, keys.length);
  });

  it("says a refresh failed above the numbers it keeps, and tries again", async () => {
    const { store, replies } = phone();
    await store.loadSummary(PM_COMPLIANCE_START);
    replies.summary = { kind: "unreachable" };
    const show = opened(store);
    const failed = await show();
    assert.equal(named(failed, "ReportBody").length, 1);
    const note = named(failed, "LoadFailedNote")[0];
    assert.equal(note?.title, copy.complianceCopy.loadFailed);
    replies.summary = { kind: "ok", value: report };
    assert.ok(note);
    (note.action as { onPress: () => void }).onPress();
    const back = await show();
    assert.equal(named(back, "LoadFailedNote").length, 0);
    assert.equal(named(back, "ReportBody").length, 1);
  });

  it("drops the report and every copy when Hum refuses its cycles", async () => {
    const { store, replies, saved } = phone();
    const show = opened(store);
    const first = await show();
    assert.ok(saved.size > 0);
    replies.summary = refused;
    replies.cycles = refused;
    openDue(first);
    const drawn = await show();
    assert.equal(named(drawn, "ReportBody").length, 0);
    assert.equal(named(drawn, "CycleRow").length, 0);
    assert.equal(saved.size, 0);
    assert.equal(store.summary(PM_COMPLIANCE_START).status, "gone");
  });

  it("keeps the report when only one list of cycles is refused", async () => {
    const { store, replies } = phone();
    const show = opened(store);
    const first = await show();
    replies.cycles = refused;
    openDue(first);
    const drawn = await show();
    assert.equal(named(drawn, "ReportBody").length, 1);
    assert.equal(store.summary(PM_COMPLIANCE_START).status, "ok");
  });
});
