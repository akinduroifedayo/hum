import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import * as meterCopy from "../src/meters/copy.ts";
import { noneConfirmed } from "../src/meters/view.ts";
import {
  checklistLoadOf,
  checklistOf,
  recordResult,
} from "../src/work-orders/checklist.ts";
import { checklistCopy } from "../src/work-orders/copy.ts";
import { routeRunCopy } from "../src/work-orders/route-copy.ts";
import * as route from "../src/work-orders/route-run.ts";
import * as view from "../src/work-orders/route-run-view.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

// The #522 run as the phone draws it, over a real device store: the card on
// the work order, All checkpoints, one checkpoint and the skip sheet. Shared
// parts (step list, sheet, fields, buttons) are stand-ins that keep their
// props, so a test reads what each is given and presses it.

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const site = uuid(2);
const order = {
  id: uuid(2531),
  site_id: site,
  asset_id: null,
  status: "in_progress",
};
const me = { id: uuid(5), name: "Dana Reyes" };
const at = "2026-12-12T16:42:00.000Z";
const cp = (n: number) => uuid(100 + n);
const assetId = (n: number) => uuid(200 + n);
const step = (n: number) => uuid(300 + n);
const meter = uuid(400);

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: {
    site_id: site,
    version: 1,
    field_versions: {},
    deleted_at: null,
    ...data,
  },
});

let store: DeviceStore;
const pull = (rows: SyncedRow[]) =>
  store.applyPull({
    sites: [site],
    pages: [{ site_id: site, cursor: "next", more: false, rows }],
  });

// 1 has a required step, 2 a required reading, 3 is left out, 4 is bare.
beforeEach(() => {
  store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  pull([
    ...[1, 2, 3, 4].map((n) =>
      row("asset", {
        id: assetId(n),
        name: `Air Compressor AC-${n}`,
        code: `AC-${n}`,
        location_id: uuid(3),
        state: "in_service",
      }),
    ),
    ...[1, 2, 3, 4].map((n) =>
      row("work_order_checkpoint", {
        id: cp(n),
        work_order_id: order.id,
        position: n,
        asset_id: assetId(n),
        state: n === 3 ? "left_out" : "active",
        readings: n === 2 ? [{ meter_id: meter, required: true }] : [],
      }),
    ),
    row("checklist_step", {
      id: step(1),
      work_order_id: order.id,
      checkpoint_id: cp(1),
      position: 1,
      section: "",
      title: "Check the belt guard",
      kind: "pass_fail",
      required: true,
    }),
    row("meter", {
      id: meter,
      asset_id: assetId(2),
      name: "Run hours",
      kind: "counter",
      unit: "hr",
      flag_multiple: 3,
      created_at: "2026-01-01T00:00:00.000Z",
    }),
  ]);
});
afterEach(() => store.close());

const list = () => checklistOf(store, order, me);
const runNow = () => {
  const run = route.routeRunOf(store, order, list(), me);
  assert.ok(run);
  return run;
};
const pass = () => {
  const found = list().steps.find((s) => s.id === step(1));
  assert.ok(found);
  assert.ok(recordResult(store, order, found, { outcome: "pass" }, at).ok);
};
const stop = (n: number) => {
  const found = runNow().checkpoints.find((c) => c.id === cp(n));
  assert.ok(found);
  return found;
};

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const spoken: string[] = [];
const names = [
  "ScreenBar",
  "BarButton",
  "ActivityLink",
  "BarPrimary",
  "PinnedAction",
  "PinnedActionBar",
  "ScrollView",
  "TextInput",
  "Unit",
  "PrimaryButton",
  "TextButton",
  "NoConnectionBanner",
  "LoadFailedNote",
  "ChecklistStepList",
  "RefusedFeedback",
  "Pending",
  "RecordTag",
  "FormSheet",
  "FieldGroup",
  "Field",
];
const extra = {
  ...session,
  ...meterCopy,
  ...route,
  ...view,
  t,
  noneConfirmed,
  checklistCopy,
  checklistLoadOf,
  words: routeRunCopy,
  AccessibilityInfo: {
    announceForAccessibility: (text: string) => spoken.push(text),
  },
  ...Object.fromEntries(names.map((name) => [name, stub(name)])),
  Signal: function Signal(props: Record<string, unknown>) {
    return h("HumText", { type: "body", children: props.children });
  },
  PinnedBarScope: function PinnedBarScope(props: {
    bar: unknown;
    children: (clearance: number) => unknown;
  }) {
    return h("View", { children: [props.children(80), props.bar] });
  },
};

const worldOf = (
  fontScale = 1,
  platform: World["platform"] = "ios",
): World => ({
  platform,
  fontScale,
  width: 390,
  sync: { kind: "synced" } as never,
});

const words = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(words).join("")
    : typeof children === "string" || typeof children === "number"
      ? String(children)
      : "";
const said = (drawn: Drawn) =>
  drawn.parts
    .filter((p) => p.type === "HumText")
    .map((p) => words(p.props.children));
const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === name)
    .map((p) => p.props);
const only = (drawn: Drawn, name: string) => {
  const found = named(drawn, name);
  assert.equal(found.length, 1, name);
  return found[0] as Record<string, unknown>;
};
const press = (props: Record<string, unknown>) =>
  (props.onPress as () => void)();
const presses = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "Press").map((p) => p.props);
const last = (frames: Drawn[]) => frames.at(-1) as Drawn;

const assetOf = (id: string) => {
  const n = [1, 2, 3, 4].find((k) => assetId(k) === id);
  return { name: `Pump ${n}`, code: `PU-${n}`, place: "Packaging › Line 3" };
};
const calls: string[] = [];
const screenOf = (over: Record<string, unknown> = {}) => ({
  order,
  run: runNow(),
  checklist: list(),
  data: { syncFailed: false, retry: () => {}, hasInboxItem: () => false },
  route: {
    complete: (o: typeof order, id: string) =>
      route.completeCheckpoint(store, o, list(), id, at, me),
    recordReading: (o: typeof order, id: string, value: number) =>
      route.recordRouteReading(store, o, id, value, at),
  },
  connection: "online",
  timeZone: "America/Chicago",
  personId: me.id,
  canRecord: true,
  canComplete: true,
  activity: { label: "Activity · 4", onPress: () => calls.push("activity") },
  assetOf,
  roleOf: () => "Technician",
  onContinue: (from: string | null) => calls.push(`continue ${from}`),
  onCompleteOrder: () => calls.push("close out"),
  ...over,
});
beforeEach(() => {
  calls.length = 0;
  spoken.length = 0;
});

function checkpoint(
  n: number,
  over: Record<string, unknown> = {},
  world = worldOf(),
) {
  const mounted = mount(
    world,
    "work-orders/RouteRun.tsx",
    "CheckpointScreen",
    extra,
  );
  return () =>
    last(
      mounted.show(() => ({
        screen: screenOf(over),
        checkpoint: stop(n),
        covered: false,
        orders: [],
        canFollowUp: true,
        backLabel: "WO-2531",
        onBack: () => {},
        onAll: () => calls.push("all"),
        onSkip: () => calls.push("skip"),
        onDone: (asset: string) => calls.push(`done ${asset}`),
        onMessage: (text: string) => calls.push(text),
      })),
    );
}
const checkpoints = (over: Record<string, unknown> = {}) =>
  last(
    mount(
      worldOf(),
      "work-orders/RouteRun.tsx",
      "CheckpointsScreen",
      extra,
    ).show(() => ({
      screen: screenOf(over),
      backLabel: "WO-2531",
      onBack: () => {},
      onOpen: (id: string) => calls.push(`open ${id}`),
    })),
  );

describe("the route card on the work order", () => {
  const card = (open = true) =>
    said(
      last(
        mount(worldOf(), "work-orders/RouteRun.tsx", "RouteCard", extra).show(
          () => ({ run: runNow(), open, lifted: true, assetOf }),
        ),
      ),
    );
  it("gives the next stop, its work and the progress", () => {
    assert.deepEqual(card(), [
      "Next · Checkpoint 1 of 4",
      "Pump 1",
      "1 step · no readings",
      "0 of 3 done · 1 left out",
    ]);
  });
  it("keeps only the progress once the work order is closed", () => {
    assert.deepEqual(card(false), ["0 of 3 done · 1 left out"]);
  });
});

describe("All checkpoints", () => {
  it("lists every stop in order, and the one left out can't be opened", () => {
    pass();
    route.completeCheckpoint(store, order, list(), cp(1), at, me);
    const drawn = checkpoints();
    assert.deepEqual(
      presses(drawn).map((p) => p.label),
      [
        "1, Pump 1 PU-1, Done, Saved on device",
        "2, Pump 2 PU-2, To do, No steps, 1 reading",
        "4, Pump 4 PU-4, To do, No steps or readings",
      ],
    );
    assert.ok(said(drawn).includes("Left out · asset paused"));
    press(presses(drawn)[2] as Record<string, unknown>);
    press(only(drawn, "BarPrimary"));
    assert.deepEqual(calls, [`open ${cp(4)}`, "continue null"]);
  });

  it("offers Complete work order once every stop is done or skipped", () => {
    for (const n of [1, 2, 4])
      assert.ok(
        route.skipCheckpoint(store, order, list(), cp(n), "No key", at, me).ok,
      );
    const drawn = checkpoints();
    assert.ok(
      said(drawn).includes(
        "All checkpoints handled · 0 done · 3 skipped · 1 left out",
      ),
    );
    const primary = only(drawn, "BarPrimary");
    assert.equal(primary.label, "Complete work order");
    press(primary);
    assert.deepEqual(calls, ["close out"]);
    assert.equal(
      named(checkpoints({ canComplete: false }), "BarPrimary").length,
      0,
    );
  });

  it("shows a reader the list and no action", () => {
    const drawn = checkpoints({ canRecord: false, canComplete: false });
    assert.equal(presses(drawn).length, 3);
    assert.equal(named(drawn, "BarPrimary").length, 0);
    assert.equal(named(drawn, "ActivityLink").length, 1);
  });

  it("offline, says how many wait on this phone", () => {
    pass();
    route.completeCheckpoint(store, order, list(), cp(1), at, me);
    const drawn = checkpoints({ connection: "offline" });
    assert.equal(only(drawn, "NoConnectionBanner").body, "Queued · 2");
  });
});

describe("one checkpoint", () => {
  it("holds Complete until the required step is in, and goes to it", () => {
    const show = checkpoint(1);
    const held = show();
    assert.ok(said(held).includes("Checkpoint 1 of 4"));
    assert.ok(said(held).includes("1 required step left"));
    assert.equal(only(held, "ChecklistStepList").canRecord, true);
    const primary = only(held, "BarPrimary");
    assert.equal(primary.dimmed, true);
    press(primary);
    assert.equal(stop(1).shown, "to_do");
    assert.equal(spoken.length, 1);

    pass();
    const ready = only(show(), "BarPrimary");
    assert.equal(ready.dimmed, false);
    press(ready);
    assert.equal(stop(1).shown, "done");
    assert.deepEqual(calls, ["done Pump 1 PU-1"]);
  });

  it("records the meter reading, then lets the checkpoint finish", () => {
    const show = checkpoint(2);
    const field = only(show(), "TextInput");
    (field.onChangeText as (text: string) => void)("14,352");
    const save = named(show(), "StepButton").find(
      (b) => b.label === checklistCopy.saveReading,
    );
    assert.ok(save);
    press(save);
    assert.equal(stop(2).readings[0]?.value?.value, 14352);
    const after = show();
    const lines = said(after);
    const kept = lines.indexOf("14,352 hr");
    assert.ok(kept >= 0);
    assert.equal(lines[kept + 1], checklistCopy.required, "still Required");
    assert.equal(named(after, "TextInput").length, 0);
    assert.equal(only(after, "BarPrimary").dimmed, false);
    // The saved row itself opens the reading again.
    const row = presses(after).find((b) => b.hint === "Change reading");
    assert.ok(row);
    press(row);
    const again = show();
    assert.equal(named(again, "TextInput").length, 1);
    assert.equal(stop(2).readings[0]?.value?.value, 14352);
  });

  it("refuses a reading that isn't a number and keeps what was typed", () => {
    const show = checkpoint(2);
    (only(show(), "TextInput").onChangeText as (text: string) => void)("abc");
    const save = named(show(), "StepButton").find(
      (b) => b.label === checklistCopy.saveReading,
    );
    assert.ok(save);
    press(save);
    const after = show();
    assert.equal(only(after, "TextInput").value, "abc");
    assert.ok(said(after).includes(t("mobile.meters.numberError")));
    assert.equal(stop(2).readings[0]?.value, null);
  });

  it("once skipped, shows the reason and who, and goes on", () => {
    route.skipCheckpoint(store, order, list(), cp(4), "Guard locked", at, me);
    const drawn = checkpoint(4)();
    for (const text of [
      "Skipped",
      "Guard locked",
      "Dana Reyes · Technician · Sat 12 Dec, 10:42",
    ])
      assert.ok(said(drawn).includes(text), text);
    assert.equal(named(drawn, "PrimaryButton").length, 0, "no second skip");
    press(only(drawn, "BarPrimary"));
    assert.deepEqual(calls, [`continue ${cp(4)}`]);
  });

  it("offers no pads, skip or Complete to a reader", () => {
    const drawn = checkpoint(1, { canRecord: false, canComplete: false })();
    assert.equal(only(drawn, "ChecklistStepList").canRecord, false);
    assert.equal(named(drawn, "PrimaryButton").length, 0);
    assert.equal(named(drawn, "BarPrimary").length, 0);
  });

  it("offline, lists the other finished stops still to send", () => {
    pass();
    route.completeCheckpoint(store, order, list(), cp(1), at, me);
    const drawn = checkpoint(2, { connection: "offline" })();
    assert.equal(only(drawn, "NoConnectionBanner").body, "Queued · 2");
    assert.ok(said(drawn).includes("Done · Saved on device"));
    assert.ok(said(drawn).includes(routeRunCopy.offline));
  });

  it("at large text pins one action and moves the rest into the page", () => {
    const drawn = checkpoint(1, {}, worldOf(2))();
    assert.equal(only(drawn, "PinnedAction").dimmed, true);
    assert.equal(only(drawn, "ActivityLink").row, true);
    assert.ok(said(drawn).includes("1 required step left"));
  });
});

describe("a late entry", () => {
  const late = (more: Record<string, Json> = {}) =>
    pull([
      row("sync_conflict", {
        id: uuid(900),
        route: "review_queue",
        table_name: "checkpoint_result",
        record_id: uuid(901),
        status: "open",
        detail: true,
        late_reason: "closed",
        late_at: "2026-12-08T12:02:00.000Z",
        late_was: null,
        entry_op: "create",
        entry_fields: {
          work_order_id: order.id,
          checkpoint_id: cp(4),
          status: "done",
          recorded_at: "2026-12-07T20:10:00.000Z",
        },
        change_id: uuid(902),
        client_person_id: me.id,
        client_name: me.name,
        client_made_at: "2026-12-07T20:10:00.000Z",
        client_made_offline: true,
        client_received_at: "2026-12-08T12:02:00.000Z",
        ...more,
      }),
    ]);
  const closed = { canRecord: false, canComplete: false };

  it("waits for a Supervisor, with both times", () => {
    late();
    const text = said(checkpoint(4, closed)());
    for (const line of [
      "Late entry",
      "Waiting for a Supervisor",
      "You recorded this checkpoint offline and it arrived late, so a Supervisor reviews it before it counts.",
      "Recorded Mon 7 Dec, 14:10 · Sent Tue 8 Dec, 06:02",
    ])
      assert.ok(text.includes(line), line);
    assert.ok(
      said(checkpoints(closed)).includes(
        "Late entry · Waiting for a Supervisor",
      ),
    );
  });

  it("once rejected, quotes the reason, who and when", () => {
    late({
      status: "resolved",
      resolution: "rejected",
      resolved_by: uuid(6),
      resolved_name: "Sam Kim",
      resolved_at: "2026-12-08T15:15:00.000Z",
      reject_reason: "Checked again on Tuesday",
    });
    const text = said(
      checkpoint(4, { ...closed, roleOf: () => "Supervisor" })(),
    );
    for (const line of [
      "Late entry rejected",
      "“Checked again on Tuesday”",
      "Sam Kim · Supervisor · Tue 8 Dec, 09:15",
      "Your entry is kept in the activity but does not count for this checkpoint.",
    ])
      assert.ok(text.includes(line), line);
  });
});

it("the skip sheet needs a reason, and shows why it couldn't be kept", () => {
  const given: string[] = [];
  const mounted = mount(
    worldOf(),
    "work-orders/RouteRun.tsx",
    "SkipCheckpointSheet",
    extra,
  );
  const show = () =>
    last(
      mounted.show(() => ({
        asset: "Pump 1 PU-1",
        onSkip: (reason: string) => {
          given.push(reason);
          return "This work order is closed";
        },
        onClose: () => {},
      })),
    );
  const type = (text: string) =>
    (only(show(), "Field").onChangeText as (text: string) => void)(text);
  const confirm = () =>
    only(show(), "FormSheet").confirm as {
      label: string;
      disabled: boolean;
      onPress: () => void;
    };
  assert.equal(confirm().disabled, true);
  type("   ");
  assert.equal(confirm().disabled, true);
  type("x".repeat(session.MAX_WORK_ORDER_REASON_LENGTH + 1));
  assert.equal(confirm().disabled, true);
  assert.ok(only(show(), "Field").error);
  type("Guard locked");
  assert.deepEqual(
    [confirm().label, confirm().disabled],
    ["Skip checkpoint", false],
  );
  confirm().onPress();
  assert.deepEqual(given, ["Guard locked"]);
  assert.equal(only(show(), "Field").error, "This work order is closed");
});

it("the finding sheet needs a reason or a work order (#1701)", () => {
  const given: unknown[] = [];
  const show = (kind: "link" | "no_action", work: unknown[] = []) => {
    const mounted = mount(
      worldOf(),
      "work-orders/FindingSheet.tsx",
      "FindingSheet",
      {
        ...extra,
        words: session.findingWords,
        ChoiceField: stub("ChoiceField"),
        OptionSheet: stub("OptionSheet"),
      },
    );
    return () =>
      last(
        mounted.show(() => ({
          kind,
          number: 4,
          work,
          onSave: (answer: unknown) => {
            given.push(answer);
            return "Someone was first";
          },
          onClose: () => {},
        })),
      );
  };
  const confirmOf = (drawn: ReturnType<ReturnType<typeof show>>) =>
    only(drawn, "FormSheet").confirm as {
      disabled: boolean;
      onPress: () => void;
    };
  const why = show("no_action");
  assert.equal(confirmOf(why()).disabled, true);
  (only(why(), "Field").onChangeText as (v: string) => void)("  ");
  assert.equal(confirmOf(why()).disabled, true);
  (only(why(), "Field").onChangeText as (v: string) => void)("Guard was off");
  confirmOf(why()).onPress();
  assert.equal(only(why(), "Field").error, "Someone was first");

  const job = { id: "wo-9", code: "WO-1060", title: "Fix", title_by: null };
  const link = show("link", [job]);
  assert.equal(confirmOf(link()).disabled, true);
  (only(link(), "ChoiceField").onPress as () => void)();
  (only(link(), "OptionSheet").onPick as (v: string) => void)("wo-9");
  assert.equal(only(link(), "ChoiceField").value, "WO-1060 · Fix");
  confirmOf(link()).onPress();
  assert.deepEqual(given, [
    { kind: "no_action", reason: "Guard was off" },
    { kind: "link", linked_work_order_id: "wo-9" },
  ]);

  const none = show("link")();
  assert.equal(confirmOf(none).disabled, true);
  assert.ok(said(none).includes(session.findingWords.noWork));
});

describe("the run's words", () => {
  it("draws one segment a stop, the open one current while it is to do", () => {
    route.skipCheckpoint(store, order, list(), cp(4), "Guard locked", at, me);
    const looks = (current: string | null) =>
      view.segmentsOf(runNow(), current).map((s) => s.look);
    assert.deepEqual(looks(cp(2)), ["to_do", "current", "left_out", "skipped"]);
    assert.deepEqual(looks(cp(4)), ["to_do", "to_do", "left_out", "skipped"]);
  });

  it("warns on a done stop with a failed step or a reading outside limits", () => {
    const line = view.checkpointLine({
      ...stop(1),
      shown: "done",
      failed: 1,
      outside: 2,
    });
    assert.deepEqual(line, {
      icon: "warning",
      tone: "amber",
      text: "Done · 1 step failed · 2 readings outside limits",
    });
  });

  it("names the reading still on this phone, and a refused result", () => {
    route.recordRouteReading(store, order, meter, 14_352, at);
    route.completeCheckpoint(store, order, list(), cp(2), at, me);
    assert.equal(
      view.checkpointLine(stop(2)).text,
      "Done · 14,352 hr saved on device",
    );
    const change = store.outbox().at(-1)?.change;
    assert.ok(change);
    store.applyReceipts([
      {
        change_id: change.change_id,
        outcome: "refused",
        reason: "invalid",
        detail: "checkpoint_left_out",
      },
    ]);
    const refused = view.checkpointLine(stop(2));
    assert.equal(refused.tone, "redline");
    assert.equal(refused.text, routeRunCopy.notSaved);
  });

  it("tells someone else's late entry apart from your own", () => {
    const card = view.lateCardOf(
      {
        decision: "waiting",
        recorded_by: uuid(7),
        recorded_by_name: "Ravi Patel",
        recorded_at: at,
        sent_at: null,
      } as never,
      { id: me.id, timeZone: "America/Chicago", roleOf: () => null },
    );
    assert.match(card?.body ?? "", /^Ravi Patel recorded/);
  });
});
