import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import type { PmOutcome, PmRow, WorkOrder } from "@hum/session";
import * as session from "@hum/session";
import { spacing } from "@hum/tokens";
import { defaultPmsCopy } from "../src/asset-types/copy.ts";
import { readingText } from "../src/meters/copy.ts";
import { assetPmsFoot, assetPmsLook } from "../src/pms/asset-pms-look.ts";
import * as contents from "../src/pms/contents.ts";
import { pmCopy, pmFieldProblemText } from "../src/pms/copy.ts";
import * as meterForm from "../src/pms/meter-form.ts";
import * as meterPage from "../src/pms/meter-page.ts";
import * as text from "../src/pms/meter-text.ts";
import * as model from "../src/pms/model.ts";
import type { ProblemFocus } from "../src/pms/problem-focus.ts";
import * as controls from "../src/pms/state-controls.ts";
import type { PmNode } from "../src/pms/store.ts";
import {
  ASSET,
  info,
  motorStarts,
  noTime,
  now,
  PM,
  pmRow,
  RUN_HOURS,
  runHours,
  STARTS,
  today,
} from "./pm-meter-519-samples.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The #519 wiring drawn at screen level: the PM page body, a list row and a
// version's settings, each from `pmEntries` over synced rows as the phone
// reads them. Shared parts (rows, sections, notes, pills) are stand-ins
// that keep their props, so a test reads what each is given.

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];

const parts = [
  "InfoRow",
  "Section",
  "Note",
  "Footnote",
  "TextButton",
  "RowPill",
  "SecondaryAction",
  "ContentsSections",
  "PmFact",
  "PmHead",
  "RowNote",
  "ListRow",
  "LateOpen",
];

const extra = {
  ...session,
  ...contents,
  ...model,
  ...meterForm,
  ...meterPage,
  ...text,
  t,
  sessionText,
  pmCopy,
  ...Object.fromEntries(parts.map((name) => [name, stub(name)])),
  usePillInk: () => ({ icon: "check", color: "" }),
};

const world: World = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced" } as never,
};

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

/** Each row's label, value and words under it: the facts, then the settings. */
const rows = (drawn: Drawn) => [
  ...named(drawn, "PmFact").map((r) => [
    r.label,
    r.value,
    ((r.lines ?? []) as unknown[]).filter(Boolean).join("\n") || null,
  ]),
  ...named(drawn, "InfoRow").map((r) => [
    r.label,
    r.value ?? null,
    r.detail ?? null,
  ]),
];

const points = (drawn: Drawn) =>
  rows(drawn).flatMap((r) => (r[0] === pmCopy.nextDue ? [r[1]] : []));

const row = (drawn: Drawn, label: string) =>
  rows(drawn).find((r) => r[0] === label);

const last = (frames: Drawn[]) => frames.at(-1) as Drawn;

/** As a synced row reads: the scheduler's facts come from this phone. */
const synced = (over: Partial<PmRow> = {}): PmRow => {
  const { meter: _m, triggers: _t, opens_at: _o, ...pm } = pmRow(over);
  return pm;
};

const timeOnly = (): PmRow =>
  synced({
    meter_id: null,
    meter_interval: null,
    start_reading: null,
    next_due_reading: null,
  });

const node = (pm: PmRow, firstMeter = true): PmNode => ({
  pm,
  firstMeter,
  sync: "synced",
  skip: null,
  refusal: null,
});

const asset = {
  id: ASSET,
  name: "Air Compressor AC-2",
  code: "AC-2",
  location: null,
  state: "in_service" as const,
};

const order = (over: Record<string, unknown> = {}) =>
  ({
    id: "e0000000-0000-4000-8000-000000000001",
    code: "WO-1240",
    status: "scheduled",
    pm_meter: {
      pm_id: PM,
      cycle_index: 1,
      due_reading: 14_520,
      tolerance_reading: 50,
      reading_from: 14_470,
      reading_through: 14_570,
    },
    ...over,
  }) as unknown as WorkOrder;

const outcome = (over: Partial<PmOutcome> = {}): PmOutcome => ({
  id: "f0000000-0000-4000-8000-000000000001",
  pm_id: PM,
  cycle_index: 0,
  due_on: null,
  outcome: "on_time",
  ended_on: "2026-11-14",
  work_order_id: "e0000000-0000-4000-8000-000000000009",
  work_order_code: "WO-1101",
  reason: null,
  ...over,
});

function entryOf(
  pm: PmRow,
  more: {
    orders?: WorkOrder[];
    outcomes?: PmOutcome[];
    meters?: Map<string, ReturnType<typeof info>>;
    asset?: Partial<model.PmAsset>;
    /** The PM was on another meter before. */
    moved?: boolean;
  } = {},
) {
  const [entry] = model.pmEntries({
    nodes: [node(pm, !more.moved)],
    outcomes: more.outcomes ?? [],
    orders: more.orders ?? [],
    assets: [{ ...asset, ...more.asset }],
    siteShare: 0.1,
    meters: more.meters ?? new Map([[RUN_HOURS, info(14_280, 11.3)]]),
    today,
  });
  assert.ok(entry);
  return entry;
}

const data = (detail: unknown = null) => ({
  subTypes: [],
  crews: [],
  may: { build: true, skip: true, apply: true, editTolerance: false },
  online: true,
  timeZone: "America/Chicago",
  facts: { siteShare: 0.1 },
  meters: { of: () => [runHours, motorStarts] },
  reads: { get: () => null, put: () => {} },
  api: { detail: async () => ({ kind: "ok", value: detail }) },
  discard: () => {},
});

function page(entry: ReturnType<typeof entryOf>, detail: unknown = null) {
  const skips: unknown[] = [];
  const drawn = last(
    mount(
      world,
      "pms/PmsScreen.tsx",
      "PageBody",
      {
        ...extra,
        useRemote: () => ({
          view: detail
            ? { kind: "fresh", value: detail }
            : { kind: "needs_connection" },
        }),
        shown: (view: { kind: string; value?: unknown }) =>
          view.kind === "fresh" ? view.value : null,
      },
      ["pms/PmNextDue.tsx"],
    ).show(() => ({
      data: data(detail),
      entry,
      synced: false,
      onOpenWorkOrder: () => {},
      onSkip: (target: unknown) => skips.push(target),
      onEdit: () => {},
      onUndo: () => {},
      onPush: () => {},
    })),
  );
  return { drawn, skips };
}

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: new Date(now) });
});
afterEach(() => {
  mock.timers.reset();
});

describe("PM page: meter-only", () => {
  it("draws Next due from this phone's readings, Opens at under None, and the meter settings", () => {
    const { drawn } = page(entryOf(synced(noTime)));
    assert.deepEqual(points(drawn), ["14,520 hr"]);
    assert.deepEqual(row(drawn, "Open work order"), [
      "Open work order",
      "None open",
      "Opens at a confirmed 14,470 hr.",
    ]);
    assert.deepEqual(row(drawn, "Trigger"), ["Trigger", "Meter reading", null]);
    assert.deepEqual(row(drawn, "Interval"), [
      "Interval",
      "Every 500 hr",
      null,
    ]);
    assert.deepEqual(row(drawn, "Meter"), [
      "Meter",
      "Run hours · every 500 hr",
      null,
    ]);
    assert.deepEqual(row(drawn, "Start reading"), [
      "Start reading",
      "14,020 hr",
      null,
    ]);
    assert.deepEqual(row(drawn, "Lead"), ["Lead", "10% (50 hr)", null]);
    assert.equal(row(drawn, "Start date"), undefined);
    assert.equal(row(drawn, "Lead days"), undefined);
    assert.equal(row(drawn, "Tolerance")?.[1], "10% each side");
  });

  it("shows the open order's reading and window, and offers its skip with the due reading", () => {
    const { drawn, skips } = page(
      entryOf(synced(noTime), { orders: [order()] }),
    );
    const open = row(drawn, "Open work order");
    assert.equal(open?.[1], "WO-1240");
    assert.match(String(open?.[2]), /14,520 hr/);
    assert.match(String(open?.[2]), /14,470–14,570\u00a0hr/);
    // Read out in the order it is shown: the code, then what is under it.
    const fact = named(drawn, "PmFact").find(
      (r) => r.label === pmCopy.openWorkOrder,
    );
    assert.equal(fact?.spoken, `Open work order, WO-1240, ${open?.[2]}`);
    const skip = named(drawn, "SecondaryAction").find(
      (a) => a.label === pmCopy.skip,
    );
    assert.ok(skip, "no Skip");
    (skip.onPress as () => void)();
    const [target] = skips as { due_reading: number; order: unknown }[];
    assert.equal(target?.due_reading, 14_520);
    assert.ok(target?.order);
    assert.deepEqual(
      model.skipWords(target as never, meterPage.readingOf("hr")).question,
      "Skip cycle due 14,520 hr?",
    );
  });

  it("shows no unit and no invented name when the meter isn't on this phone", () => {
    const { drawn } = page(entryOf(synced(noTime), { meters: new Map() }));
    assert.deepEqual(row(drawn, "Meter"), ["Meter", "Every 500", null]);
    assert.deepEqual(row(drawn, "Lead"), ["Lead", "10% (50)", null]);
    assert.ok(!said(drawn).some((s) => s.includes("Run hours")));
  });

  it("shows the server's meter note on Next due", () => {
    const detail = {
      meter_note: {
        kind: "due_point_updated",
        work_order: {
          id: "e0000000-0000-4000-8000-000000000001",
          code: "WO-1240",
        },
        from: 14_520,
        to: 14_540,
        confirmed_at: "2026-12-07T15:00:00.000Z",
      },
    };
    const { drawn } = page(entryOf(synced(noTime)), detail);
    const [note] = named(drawn, "Note");
    assert.match(String(note?.body), /WO-1240/);
    assert.match(String(note?.body), /14,540 hr/);

    const waiting = page(
      entryOf(synced({ ...noTime, mode: "floating", next_due_reading: null }), {
        orders: [order()],
      }),
      detail,
    ).drawn;
    assert.equal(row(waiting, "Next due")?.[1], pmCopy.afterCompletion);
    assert.match(String(named(waiting, "Note")[0]?.body), /14,540 hr/);
  });

  it("names the reading and how the cycle ended in history", () => {
    const { drawn } = page(
      entryOf(synced(noTime), {
        outcomes: [
          outcome({
            due_reading: 14_020,
            ended_reading: 14_010,
          }),
        ],
      }),
    );
    const cycle = rows(drawn).find((r) => String(r[0]).includes("14,020 hr"));
    assert.ok(cycle, JSON.stringify(rows(drawn)));
    assert.match(String(cycle?.[2]), /WO-1101/);
  });

  it("gives an old cycle no unit after the PM moved to another meter", () => {
    const { drawn } = page(
      entryOf(synced(noTime), {
        moved: true,
        outcomes: [outcome({ due_reading: 14_020, ended_reading: 14_010 })],
      }),
    );
    const cycle = rows(drawn).find((r) => String(r[0]).includes("14,020"));
    assert.ok(cycle, JSON.stringify(rows(drawn)));
    assert.doesNotMatch(cycle.join(" "), /hr/);
    const ended = row(drawn, pmCopy.lastOutcome)?.[2];
    assert.match(String(ended), /14,010/);
    assert.doesNotMatch(String(ended), /hr/);
    assert.deepEqual(points(drawn), ["14,520 hr"]);
  });
});

describe("PM page: Last outcome with failed steps (#1059)", () => {
  const done = outcome({
    outcome: "late",
    due_on: "2026-10-30",
    ended_on: "2026-11-03",
    work_order_code: "WO-2391",
  });
  const metered = {
    due_reading: 14_020,
    ended_reading: 14_990,
    governing: "meter",
    meter_share: 1.2,
    time_share: 0.67,
    meter_interval: 500,
    time_interval_days: 90,
  } as const;

  it("takes the count from the server's detail of the same outcome", () => {
    const text = meterPage.lastOutcomeFailed(
      done,
      [{ ...done, failed_steps: 1 }],
      null,
    );
    assert.deepEqual(text, {
      title: "Complete with 1 failed step",
      detail: "Late · WO-2391 · Tue 3 Nov 2026",
    });
    const both = meterPage.lastOutcomeFailed(
      { ...done, ...metered },
      [{ ...done, failed_steps: 3 }],
      "hr",
    );
    assert.equal(both?.title, "Complete with 3 failed steps");
    assert.equal(
      both?.detail,
      "Late · WO-2391 · Tue 3 Nov 2026 at 14,990 hr\nMeter governed: 120% of 500 hr vs 67% of 90 days",
    );
  });

  it("says nothing without a count for this cycle", () => {
    const other = { ...done, id: "f0000000-0000-4000-8000-0000000000ff" };
    for (const detail of [
      undefined,
      [],
      [done],
      [{ ...done, failed_steps: 0 }],
      [{ ...other, failed_steps: 2 }],
    ])
      assert.equal(meterPage.lastOutcomeFailed(done, detail, null), null);
    const skipped = { ...done, outcome: "skipped" } as const;
    assert.equal(
      meterPage.lastOutcomeFailed(
        skipped,
        [{ ...skipped, failed_steps: 2 }],
        null,
      ),
      null,
    );
  });

  it("shows them on the row and reads them in the same order", () => {
    const entry = () => entryOf(synced(), { outcomes: [done] });
    const { drawn } = page(entry(), {
      outcomes: [{ ...done, failed_steps: 1 }],
    });
    assert.deepEqual(row(drawn, pmCopy.lastOutcome), [
      pmCopy.lastOutcome,
      "Complete with 1 failed step",
      "Late · WO-2391 · Tue 3 Nov 2026",
    ]);
    const info = named(drawn, "PmFact").find(
      (r) => r.label === pmCopy.lastOutcome,
    );
    assert.equal(
      info?.spoken,
      "Last outcome, Complete with 1 failed step, Late · WO-2391 · Tue 3 Nov 2026",
    );
    const plain = row(page(entry()).drawn, pmCopy.lastOutcome);
    assert.equal(plain?.[1], "Late");
    assert.deepEqual(
      row(page(entry(), { outcomes: [done] }).drawn, pmCopy.lastOutcome),
      plain,
    );
  });

  it("reads the detail again when a newer cycle syncs", () => {
    let reads = 0;
    const screen = mount(world, "pms/PmsScreen.tsx", "PageBody", extra, [
      "pms/PmNextDue.tsx",
      "pms/PmPages.tsx",
    ]);
    const at = {
      ...data(),
      api: {
        detail: () => {
          reads++;
          return new Promise(() => {});
        },
      },
    };
    const show = (outcomes: PmOutcome[]) =>
      screen.show(() => ({
        data: at,
        entry: entryOf(synced(), { outcomes }),
        synced: false,
        onOpenWorkOrder: () => {},
        onSkip: () => {},
        onEdit: () => {},
        onUndo: () => {},
        onPush: () => {},
      }));
    const older = outcome({ id: "f0000000-0000-4000-8000-0000000000aa" });
    show([older]);
    show([older]);
    assert.equal(reads, 1);
    show([older, { ...done, cycle_index: older.cycle_index + 1 }]);
    assert.equal(reads, 2);
  });
});

describe("PM page: the Fixed and Floating help (#1059)", () => {
  const noMeter = {
    meter_id: null,
    meter_interval: null,
    meter_start_reading: null,
    meter_lead_share: null,
    next_due_reading: null,
  };
  const cases: [string, Partial<PmRow>, string, string][] = [
    [
      "meter only",
      noTime,
      "Keep the original due readings.",
      "Count from completion.",
    ],
    [
      "whichever comes first",
      {},
      "The trigger that governs moves on one interval. The other restarts from where the cycle ends.",
      "Both restart from the completion date and reading.",
    ],
    [
      "time only",
      noMeter,
      "Due dates stay on the calendar",
      "The next due date counts from completion",
    ],
  ];
  for (const [name, pm, fixed, floating] of cases)
    it(`reads for ${name}`, () => {
      for (const [mode, help] of [
        ["fixed", fixed],
        ["floating", floating],
      ] as const) {
        const { drawn } = page(entryOf(synced({ ...pm, mode })));
        assert.equal(row(drawn, pmCopy.mode)?.[2], help, mode);
      }
    });
});

describe("PM page: whichever comes first", () => {
  it("lists both triggers with the combined lead and start date", () => {
    const { drawn } = page(entryOf(synced()));
    assert.deepEqual(row(drawn, "Trigger"), [
      "Trigger",
      "Whichever comes first",
      null,
    ]);
    assert.deepEqual(row(drawn, "Interval"), [
      "Interval",
      "Every 90 days or 500 hr",
      null,
    ]);
    assert.deepEqual(row(drawn, "Start date")?.[1], "Sat 14 Nov 2026");
    assert.deepEqual(row(drawn, "Lead"), [
      "Lead",
      "7 days · 10% (50 hr)",
      null,
    ]);
    assert.deepEqual(
      row(drawn, "Open work order")?.[2],
      "Opens at a confirmed 14,470 hr or on Fri 5 Feb, whichever comes first.",
    );
    assert.deepEqual(points(drawn), ["14,520 hr", "Fri 12 Feb 2027"]);
  });

  it("sets the meter point when the cycle ends while a fixed order is open", () => {
    const due = order({
      pm: {
        id: PM,
        cycle_index: 1,
        version: 1,
        due_on: "2027-02-12",
        tolerance_days: 9,
        group_key: null,
      },
      pm_meter: undefined,
    });
    const { drawn } = page(
      entryOf(synced({ next_due_reading: null, open_due_on: "2027-02-12" }), {
        orders: [due],
      }),
    );
    assert.ok(
      points(drawn).includes(sessionText("session.pm-meter.next.meterLater")),
    );
    assert.equal(row(drawn, "Open work order")?.[1], "WO-1240");
  });

  it("names the trigger that governed in history", () => {
    const { drawn } = page(
      entryOf(synced(), {
        outcomes: [
          outcome({
            due_on: "2026-11-14",
            due_reading: 14_020,
            ended_reading: 14_010,
            governing: "meter",
            meter_share: 0.94,
            time_share: 0.67,
            meter_interval: 500,
            time_interval_days: 90,
          }),
        ],
      }),
    );
    const cycle = rows(drawn).find((r) => String(r[0]).includes("14,020 hr"));
    assert.match(
      String(cycle?.[2]),
      /Meter governed: 94% of 500 hr vs 67% of 90 days/,
    );
  });
});

describe("PM page: time only reads as before", () => {
  it("keeps the #518 Next due, None and schedule rows", () => {
    const { drawn } = page(entryOf(timeOnly()));
    assert.deepEqual(row(drawn, "Open work order"), [
      "Open work order",
      "None open",
      null,
    ]);
    assert.deepEqual(row(drawn, "Trigger"), ["Trigger", "Time interval", null]);
    assert.deepEqual(row(drawn, "Interval"), [
      "Interval",
      "Every 90 days",
      null,
    ]);
    assert.equal(row(drawn, "Start date")?.[1], "Sat 14 Nov 2026");
    assert.equal(row(drawn, "Lead days")?.[1], "7 days");
    assert.equal(row(drawn, "Meter"), undefined);
    assert.equal(row(drawn, "Next due")?.[0], "Next due");
  });
});

describe("PM list row", () => {
  const draw = (entry: ReturnType<typeof entryOf>) =>
    last(
      mount(world, "pms/PmsScreen.tsx", "PmRow", extra, [
        "pms/PmDueLine.tsx",
      ]).show(() => ({ view: entry.view, entry, onPress: () => {} })),
    );
  const listed = (drawn: Drawn) => named(drawn, "ListRow")[0] ?? {};
  const label = (drawn: Drawn) => String(listed(drawn).label);
  const under = (drawn: Drawn) =>
    words(
      (listed(drawn).under as { props: { children: unknown } }).props.children,
    );

  it("reads a meter-only PM's interval, due reading and lead", () => {
    const drawn = draw(entryOf(synced(noTime)));
    assert.equal(under(drawn), "PM-0042 · Every 500 hr");
    assert.equal(listed(drawn).figure, "Due 14,520 hr");
    assert.match(label(drawn), /Every 500 hr/);
    assert.match(label(drawn), /14,520 hr/);
    assert.doesNotMatch(label(drawn), /Not scheduled/);
  });

  it("names the likely first trigger on a combined PM, and none with no forecast", () => {
    const likely = sessionText("session.pm-meter.likelyFirst");
    assert.match(label(draw(entryOf(synced()))), new RegExp(likely));
    const blind = draw(
      entryOf(synced(), {
        meters: new Map([[RUN_HOURS, info(14_280, null)]]),
      }),
    );
    assert.doesNotMatch(label(blind), new RegExp(likely));
    assert.match(label(blind), /14,520 hr/);
  });

  it("reads a time-only PM as on main", () => {
    const entry = entryOf(timeOnly());
    const drawn = draw(entry);
    assert.equal(under(drawn), "PM-0042 · Every 90 days");
    assert.equal(listed(drawn).figure, model.nextText(entry.view.next));
  });
});

describe("Version page settings", () => {
  const draw = (snapshot: PmRow, meter: meterPage.MeterName | null) =>
    last(
      mount(world, "pms/PmPages.tsx", "ScheduleRows", extra).show(() => ({
        snapshot,
        meter,
        data: { subTypes: [], crews: [], facts: { siteShare: 0.1 } },
      })),
    );
  const assetMeters = new Map([[RUN_HOURS, { name: "Run hours", unit: "hr" }]]);

  it("names the meter from the detail when its id matches, and shows the stored start reading", () => {
    const meter = meterPage.versionMeter(
      RUN_HOURS,
      { id: RUN_HOURS, name: "Run hours (new)", unit: "hr" },
      assetMeters,
    );
    const drawn = draw(synced({ ...noTime, start_reading: 13_900 }), meter);
    assert.equal(row(drawn, "Meter")?.[1], "Run hours (new) · every 500 hr");
    assert.equal(row(drawn, "Start reading")?.[1], "13,900 hr");
    assert.equal(row(drawn, "Trigger")?.[1], "Meter reading");
  });

  it("falls back to the asset's meter, then to bare numbers", () => {
    const old = "b0000000-0000-4000-8000-0000000000ff";
    const fromAsset = meterPage.versionMeter(
      RUN_HOURS,
      { id: old, name: "Old meter", unit: "cycles" },
      assetMeters,
    );
    assert.deepEqual(fromAsset, { name: "Run hours", unit: "hr" });
    const gone = meterPage.versionMeter(old, null, assetMeters);
    assert.equal(gone, null);
    const drawn = draw(synced({ meter_id: old }), gone);
    assert.equal(row(drawn, "Meter")?.[1], "Every 500");
    assert.equal(row(drawn, "Lead")?.[1], "7 days · 10% (50)");
    assert.equal(row(drawn, "Interval")?.[1], "Every 90 days or 500");
  });

  it("keeps a time-only version's rows", () => {
    const drawn = draw(timeOnly(), null);
    assert.equal(row(drawn, "Interval")?.[1], "Every 90 days");
    assert.equal(row(drawn, "Lead days")?.[1], "7 days");
    assert.equal(row(drawn, "Trigger"), undefined);
  });
});

describe("PM form on a meter PM", () => {
  const formParts = [
    "ScreenBar",
    "KeyboardAvoidingView",
    "BusyForm",
    "ScrollView",
    "Layer",
    "FieldGroup",
    "Field",
    "ChoiceField",
    "DateField",
    "SegmentedField",
    "PmTriggerSetup",
    "PmMeterPreview",
    "PinnedActionBar",
    "PrimaryButton",
  ];
  const announced: string[] = [];
  const focused: unknown[] = [];
  const formExtra = {
    ...extra,
    ...meterForm,
    pmFieldProblemText,
    ...Object.fromEntries(formParts.map((name) => [name, stub(name)])),
    PinnedBarScope: (props: {
      bar: unknown;
      children: (clearance: number | null) => unknown;
    }) => h("View", { children: [props.children(null), props.bar] }),
    useBottomInset: () => 0,
    useBackground: () => "#fff",
    useBack: () => {},
    // An edit has no `Draft with Hum` (#525); its own tests cover the hook.
    useDraftWithHum: () => ({ covers: false, entry: null, pages: null }),
    usePmDocuments: () => ({ view: { kind: "loading" }, retry: () => {} }),
    Keyboard: { dismiss: () => {} },
    AccessibilityInfo: {
      announceForAccessibility: (words: string) => announced.push(words),
      sendAccessibilityEvent: (node: unknown, kind: string) =>
        focused.push([node, kind]),
    },
  };

  function form(
    over: {
      meters?: readonly (typeof runHours)[];
      answer?: unknown;
      online?: boolean;
      pm?: PmRow;
      open?: WorkOrder;
    } = {},
  ) {
    const sent: unknown[] = [];
    const add = { context: {}, asset: {}, actions: {} };
    const entry = entryOf(over.pm ?? synced(noTime), {
      orders: over.open ? [over.open] : [],
    });
    const pms = {
      today,
      timeZone: "America/Chicago",
      online: over.online ?? true,
      facts: { siteShare: 0.1, assets: [asset] },
      meters: {
        of: () => over.meters ?? [runHours],
        failed: false,
        retry: () => {},
        add: () => add,
      },
      may: { build: true, skip: true, apply: true, editTolerance: false },
      api: {
        update: async (_id: string, body: unknown) => {
          sent.push(body);
          return (await over.answer) ?? { kind: "ok", value: {} };
        },
        create: async () => ({ kind: "unreachable" }),
        detail: async () => ({ kind: "unreachable" }),
      },
      reads: { get: () => null },
      subTypes: [],
      crews: [],
      onLost: () => {},
    };
    const saved: unknown[] = [];
    const m = mount(world, "pms/PmForm.tsx", "PmForm", formExtra, [
      "pms/problem-focus.ts",
    ]);
    const props = () => ({
      data: pms,
      entry,
      onSaved: (detail: unknown) => saved.push(detail),
      onGone: () => {},
      onClose: () => {},
    });
    const show = () => last(m.show(props));
    return { show, sent, saved, add };
  }

  const setup = (drawn: Drawn) => named(drawn, "PmTriggerSetup")[0] ?? {};
  const savePm = async (drawn: Drawn) => {
    const save = named(drawn, "PrimaryButton")[0] as {
      label: string;
      onPress: () => Promise<void>;
    };
    assert.equal(save.label, pmCopy.savePm);
    await save.onPress();
  };

  it("keeps Save PM in the bottom bar, and only Back beside the title", () => {
    const drawn = form().show();
    const bar = drawn.parts.find(
      (p) => typeof p.type === "function" && p.type.name === "PinnedActionBar",
    );
    assert.ok(bar, "the bottom bar");
    const saves = drawn.parts.filter(
      (p) =>
        typeof p.type === "function" &&
        p.type.name === "PrimaryButton" &&
        p.path.startsWith(bar.path),
    );
    assert.deepEqual(
      saves.map((p) => p.props.label),
      [pmCopy.savePm],
    );
    assert.equal(named(drawn, "ScreenBar")[0]?.trailing, undefined);
  });

  it("shows that it is saving, and saves once however often it is pressed", async () => {
    let answer: (value: unknown) => void = () => {};
    const f = form({
      answer: new Promise((done) => {
        answer = done;
      }),
    });
    const button = () => named(f.show(), "PrimaryButton")[0];
    assert.equal(button()?.loading, false);
    const first = savePm(f.show());
    assert.equal(button()?.loading, true);
    await savePm(f.show());
    assert.equal(f.sent.length, 1);
    answer({ kind: "ok", value: {} });
    await first;
    assert.equal(button()?.loading, false);
  });

  it("posts the meter trigger's settings and no time fields", async () => {
    const f = form();
    await savePm(f.show());
    const [body] = f.sent as Record<string, unknown>[];
    assert.ok(body, "nothing sent");
    assert.equal(body.meter_id, RUN_HOURS);
    assert.equal(body.meter_interval, 500);
    assert.equal(body.start_reading, 14_020);
    assert.equal(body.meter_lead_percent, 10);
    assert.equal(body.interval_days ?? null, null);
    assert.equal(f.saved.length, 1);
  });

  it("takes each failed save to the first field to fix, in view", async () => {
    announced.length = 0;
    focused.length = 0;
    const f = form();
    const scrolled: unknown[] = [];
    const node = (name: string, top: number) => ({
      name,
      focus: () => focused.push(name),
      measureLayout: (_: unknown, done: (x: number, y: number) => void) =>
        done(0, top),
    });
    const refs = (drawn: Drawn) => {
      const { ref } = named(drawn, "ScrollView")[0] as {
        ref: { current: unknown };
      };
      ref.current = {
        getInnerViewRef: () => ({}),
        scrollTo: (to: unknown) => scrolled.push(to),
      };
      const { problem } = setup(drawn) as { problem: ProblemFocus };
      problem.input("meter_interval")(node("interval", 640) as never);
      problem.choice("meter_id")(meter as never);
      return drawn;
    };
    const meter = node("meter", 580);
    const { onChange, onPickMeter } = setup(refs(f.show())) as {
      onChange: (field: string, text: string) => void;
      onPickMeter: (id: string) => void;
    };
    onChange("meter_lead_percent", "100");
    onChange("meter_interval", "");
    await savePm(refs(f.show()));
    refs(f.show());
    assert.equal(f.sent.length, 0);
    assert.deepEqual(announced, ["Fix 2 fields to save this PM"]);
    assert.deepEqual(focused, ["interval"]);
    assert.deepEqual(scrolled, [{ y: 640 - spacing["3xl"], animated: true }]);
    await savePm(refs(f.show()));
    refs(f.show());
    assert.deepEqual(focused, ["interval", "interval"]);
    // The meter opens a list: no keyboard, so the screen reader's focus.
    onPickMeter("");
    await savePm(refs(f.show()));
    refs(f.show());
    assert.deepEqual(focused.at(-1), [meter, "focus"]);
  });

  it("previews the PM's current next due on an edit that keeps the schedule", () => {
    type Preview = { kind: string; current: Record<string, unknown> | null };
    const previewOf = (f: ReturnType<typeof form>) =>
      named(f.show(), "PmMeterPreview")[0]?.preview as Preview;
    const moved = synced({ ...noTime, next_due_reading: 15_020 });
    const { current } = previewOf(form({ pm: moved }));
    assert.ok(current);
    assert.equal(current.kind, "points");
    assert.equal(
      (current.triggers as { meter: { due: number } }).meter.due,
      15_020,
    );
    const floating = synced({
      ...noTime,
      mode: "floating",
      next_due_reading: null,
    });
    const open = previewOf(form({ pm: floating, open: order() }));
    assert.deepEqual(open.current, { kind: "after_completion" });
  });

  it("shows a server refusal at its meter field", async () => {
    const f = form({
      answer: {
        kind: "refused",
        error: { error: "bad_request", field: "meter_interval" },
      },
    });
    await savePm(f.show());
    const block = setup(f.show()).block as {
      kind: string;
      errors: Record<string, string>;
    };
    assert.equal(block.kind, "ready");
    assert.equal(block.errors.meter_interval, pmCopy.fieldRefused);
  });

  it("offers Add meter for an asset with no meter, and holds the save", async () => {
    const f = form({ meters: [] });
    const drawn = f.show();
    assert.equal((setup(drawn).block as { kind: string }).kind, "none");
    assert.equal(setup(drawn).addMeter, f.add);
    await savePm(drawn);
    assert.equal(f.sent.length, 0);
  });

  it("picks the meter Add meter saved once the pull brings it", () => {
    const over: { meters: (typeof runHours)[] } = { meters: [] };
    const f = form(over);
    const added = setup(f.show()).onMeterAdded as () => void;
    added();
    f.show();
    assert.equal((setup(f.show()).block as { kind: string }).kind, "none");
    over.meters = [{ ...runHours, id: STARTS, name: "Fan hours" }];
    f.show();
    const { draft, block } = setup(f.show()) as {
      draft: { meter_id: string; meter_interval: string };
      block: { kind: string };
    };
    assert.equal(draft.meter_id, STARTS);
    assert.equal(draft.meter_interval, "500");
    assert.equal(block.kind, "ready");
  });

  it("offers no Add meter offline", () => {
    const drawn = form({ meters: [], online: false }).show();
    assert.equal(setup(drawn).addMeter, null);
  });
});

describe("a generated work order's PM group (#519)", () => {
  const made = { version: 2, code: "PM-0001", title: "Change oil" };
  const meter = { ...(order() as WorkOrder).pm_meter, ...made };
  const pm = {
    id: PM,
    cycle_index: 1,
    due_on: "2027-02-12",
    version: 2,
    tolerance_days: 9,
    on_time_from: "2027-02-03",
    on_time_through: "2027-02-21",
    group_key: "g",
    code: "PM-0001",
    title: "Change oil",
  };

  it("shows a meter-only order's PM, version, reading and window", () => {
    assert.deepEqual(
      meterPage.orderProvenance(order({ pm_meter: meter }), "hr"),
      {
        pmId: PM,
        name: "PM-0001 · Change oil",
        number: 2,
        version: "Version 2",
        due: "14,520 hr",
        window: "14,470–14,570\u00a0hr",
      },
    );
  });

  it("shows a combined order's reading and date, and the bare number without a unit", () => {
    const both = order({ pm_meter: meter, pm });
    assert.equal(
      meterPage.orderProvenance(both, "hr")?.due,
      "14,520 hr or Fri 12 Feb 2027",
    );
    assert.equal(
      meterPage.orderProvenance(both, null)?.due,
      "14,520 or Fri 12 Feb 2027",
    );
  });

  it("names a synced order's unit only when it can't be wrong", () => {
    const { orderUnit } = meterPage;
    const moved = { pm: pmRow({ meter_id: STARTS }), firstMeter: false };
    const both = [runHours, motorStarts];
    assert.equal(orderUnit({ pm: pmRow(), firstMeter: true }, both), "hr");
    assert.equal(orderUnit(moved, both), null);
    const alike = [runHours, { ...runHours, id: STARTS }];
    assert.equal(orderUnit(moved, alike), "hr");
    const timeNow = { pm: pmRow({ meter_id: null }), firstMeter: false };
    assert.equal(orderUnit(timeNow, [runHours]), "hr");
    assert.equal(orderUnit(moved, []), null);
    assert.equal(orderUnit(moved, null), null);
    assert.equal(orderUnit(undefined, both), null);
    // The server holds an open order's meter, so its unit is the PM's now.
    const starts = motorStarts.unit;
    assert.notEqual(starts, "hr");
    assert.equal(orderUnit(moved, both, true), starts);
    assert.equal(orderUnit(timeNow, both, true), null);
  });

  it("shows a time-only order as before", () => {
    const time = meterPage.orderProvenance(
      order({ pm_meter: undefined, pm }),
      null,
    );
    assert.equal(time?.due, "Fri 12 Feb 2027");
    assert.equal(time?.number, 2);
  });
});

describe("after a save on a meter PM (#519)", () => {
  it("names what the open order keeps, for a meter-only order", () => {
    const entry = entryOf(pmRow(), { orders: [order()] });
    const words = meterPage.savedOrderWords({ open: entry.open, pm: pmRow() });
    assert.match(words?.note?.body ?? "", /keeps its due reading, 14,520 hr/);
    assert.match(words?.due ?? "", /14,520 hr/);
    assert.equal(meterPage.savedOrderWords({ open: null, pm: pmRow() }), null);
  });
});

describe("a meter or combined PM that is paused or switched (#519 with #520)", () => {
  const meterOnly = () => synced({ ...noTime });
  const paused = { state: "out_of_service" as const };

  it("flags the open order of a paused meter-only PM", () => {
    const entry = entryOf(meterOnly(), { orders: [order()], asset: paused });
    const flag = model
      .stateNotes(entry, "UTC")
      .find((note) => note.key === "flag");
    assert.equal(flag?.title, "Planner flag · WO-1240 stays open");
    assert.equal(
      model.pausedLine(entry.view),
      "Out of service · WO-1240 flagged",
    );
    assert.equal(
      controls.orderFlag(order(), [meterOnly()], "out_of_service")?.title,
      "Planner flag · Asset Out of service",
    );
  });

  it("names the due reading when switching off and back on", () => {
    const { view } = entryOf(pmRow({ ...noTime }), { orders: [order()] });
    assert.match(
      controls.switchConfirm("off", view).body[0] ?? "",
      /WO-1240 stays open · Scheduled · Due .*14,520 hr/,
    );
    assert.match(
      controls.switchedText("on", pmRow({ ...noTime })),
      /Next due .*14,520 hr/,
    );
  });

  it("doesn't promise a next date on a floating meter-only PM", () => {
    const entry = entryOf(synced({ ...noTime, mode: "floating" }), {
      orders: [order()],
    });
    assert.deepEqual(model.stateNotes(entry, "UTC"), []);
  });
});

describe("the asset's page: PM rows (#1057)", () => {
  const drawnRow = (
    pm: PmRow,
    meters = new Map([[RUN_HOURS, info(14_280, 11.3)]]),
  ) => {
    const drawn = last(
      mount(world, "pms/AssetPmsSection.tsx", "AssetPmsSection", {
        ...extra,
        assetPmsLook,
        assetPmsFoot,
        defaultPmsCopy,
        readingText,
      }).show(() => ({
        data: {
          ...data(),
          today,
          held: true,
          facts: {
            nodes: [node(pm)],
            outcomes: [],
            orders: [],
            assets: [asset],
            siteShare: 0.1,
            meters,
          },
        },
        asset: { id: ASSET, name: "Air Compressor AC-2" },
        types: [],
        onOpen: () => {},
        onOpenWorkOrder: () => {},
        onMessage: () => {},
      })),
    );
    const spoken = named(drawn, "ListRow").map((r) => String(r.label));
    const line = named(drawn, "RowNote").find((n) =>
      String(n.text).startsWith("Every"),
    );
    const heading = drawn.parts.find(
      (p) => typeof p.type === "function" && p.type.name === "Section",
    );
    assert.ok(heading, "the PMs heading");
    return {
      line: String(line?.text),
      spoken,
      headingX: frame(heading.node).x,
    };
  };

  it("says in a card that an asset has none yet", () => {
    const drawn = last(
      mount(world, "pms/AssetPmsSection.tsx", "AssetPmsSection", {
        ...extra,
        assetPmsLook,
        assetPmsFoot,
        defaultPmsCopy,
        readingText,
      }).show(() => ({
        data: {
          ...data(),
          today,
          held: true,
          facts: {
            nodes: [],
            outcomes: [],
            orders: [],
            assets: [asset],
            siteShare: 0.1,
            meters: new Map(),
          },
        },
        asset: { id: ASSET, name: "Air Compressor AC-2" },
        types: [],
        onOpen: () => {},
        onOpenWorkOrder: () => {},
        onMessage: () => {},
      })),
    );
    const part = (name: string) =>
      drawn.parts.filter(
        (p) => typeof p.type === "function" && p.type.name === name,
      );
    const [card] = part("Panel");
    assert.ok(card, "a card");
    assert.equal(frame(card.node).x, 16);
    const line = drawn.parts.find(
      (p) => words(p.props.children) === defaultPmsCopy.assetNone,
    );
    assert.ok(line?.path.startsWith(`${card.path}>`), "its words are in it");
  });

  it("keeps its heading off the screen's edge", () => {
    assert.equal(drawnRow(synced(noTime)).headingX, 16);
  });

  it("works out a synced meter or combined PM's timing from this phone's readings", () => {
    const meterLine = "Every 500 hr · Next due 14,520 hr · about 29 Dec";
    const only = drawnRow(synced(noTime));
    assert.equal(only.line, meterLine);
    assert.ok(only.spoken.some((label) => label.endsWith(meterLine)));
    assert.equal(
      drawnRow(synced()).line,
      "Every 90 days or 500 hr · Next due 14,520 hr · about 29 Dec, or 12 Feb 2027",
    );
    assert.equal(
      drawnRow(
        synced(),
        new Map([[RUN_HOURS, info(null, null, "no_readings")]]),
      ).line,
      "Every 90 days or 500 hr · Next due 12 Feb 2027, or 14,520 hr · No forecast · No readings yet",
    );
  });

  it("keeps a long line whole at any text size", () => {
    const line = last(
      mount(world, "pms/PmFacts.tsx", "RowNote", extra).show(() => ({
        text: "Every 90 days or 500 hr · Next due 14,520 hr · about 29 Dec",
      })),
    ).parts.filter((p) => p.type === "HumText");
    assert.equal(line.length, 1);
    assert.equal(line[0]?.props.lines, undefined);
  });

  it("forecasts from the asset's site day after UTC midnight", () => {
    mock.timers.setTime(Date.parse("2026-12-09T02:00:00Z"));
    assert.equal(
      drawnRow(synced(noTime)).line,
      "Every 500 hr · Next due 14,520 hr · about 29 Dec",
    );
  });

  it("keeps a time-only PM's line, with the year when it isn't this one", () => {
    assert.equal(
      drawnRow(timeOnly()).line,
      "Every 90 days · Next due Fri 12 Feb 2027",
    );
  });
});
