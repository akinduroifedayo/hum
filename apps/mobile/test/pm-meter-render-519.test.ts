import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import { type PmTriggerPreview, pmDueView } from "@hum/session";
import { formLook } from "../src/auth/look.ts";
import { pmCopy } from "../src/pms/copy.ts";
import {
  type MeterFormAt,
  meterBlock,
  meterPreview,
  pickMeter,
} from "../src/pms/meter-form.ts";
import * as text from "../src/pms/meter-text.ts";
import {
  draft,
  meters,
  noTime,
  now,
  pmRow,
  RUN_HOURS,
  timeZone,
  today,
  triggers,
} from "./pm-meter-519-samples.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The #519 phone pieces drawn with the invented sample, as #1029's screens
// would place them. The shared parts (fields, notes, sheets, pills) are
// stand-ins that keep their props, so the test reads what each is given.

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];

const parts = [
  "Field",
  "FieldGroup",
  "ChoiceField",
  "Footnote",
  "Note",
  "SecondaryAction",
  "OptionSheet",
  "MeterForm",
  "ChosenMark",
  "LoadFailedNote",
  "SkeletonBars",
  "Section",
  "RowPill",
  "PmFact",
  "RowNote",
];
const extra = {
  t,
  sessionText,
  pmCopy,
  TRIGGERS: ["time", "meter", "both"],
  useFormLook: () => formLook(false),
  ...text,
  ...Object.fromEntries(parts.map((name) => [name, stub(name)])),
  // yoga-style reads borderStyle as layout, so the dashed rule is left out.
  Divider: function Divider() {
    return h("HumText", {
      type: "meta",
      children: sessionText("session.pm-meter.trigger.divider"),
    });
  },
};

const world = (platform: World["platform"]): World => ({
  platform,
  fontScale: 1,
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

const last = (frames: Drawn[]) => frames.at(-1) as Drawn;

function must<T>(value: T | null | undefined): T {
  assert.ok(value != null);
  return value;
}

const press = (fn: unknown, ...args: unknown[]) => {
  assert.equal(typeof fn, "function");
  (fn as (...a: unknown[]) => void)(...args);
};

const at: MeterFormAt = {
  today,
  now,
  timeZone,
  siteShare: 0.1,
  meters,
};
const unseen = { touched: [], attempted: false };
const timeBlock = () =>
  h("View", {
    children: [h("HumText", { type: "body", children: "TIME BLOCK" })],
  });

function setup(
  platform: World["platform"],
  over: Record<string, unknown> = {},
) {
  const calls: unknown[][] = [];
  const m = mount(
    world(platform),
    "pms/PmTriggerSetup.tsx",
    "PmTriggerSetup",
    extra,
  );
  const props = (d = draft(), more: Record<string, unknown> = {}) => ({
    draft: d,
    block: meterBlock(d, at, unseen),
    failed: false,
    addMeter: null,
    onPickAsset: () => calls.push(["asset"]),
    onPickTrigger: (x: unknown) => calls.push(["trigger", x]),
    onPickMeter: (x: unknown) => calls.push(["meter", x]),
    onChange: (f: unknown, v: unknown) => calls.push(["change", f, v]),
    onTouch: (f: unknown) => calls.push(["touch", f]),
    problem: {
      input: (f: unknown) => `input ${f}`,
      choice: (f: unknown) => `choice ${f}`,
    },
    onRetry: () => calls.push(["retry"]),
    onMeterAdded: () => calls.push(["added"]),
    children: timeBlock(),
    ...over,
    ...more,
  });
  return { m, props, calls };
}

describe("setup: trigger cards and blocks", () => {
  for (const platform of ["ios", "android"] as const) {
    it(`asks for the asset before deciding its meter state on ${platform}`, () => {
      const { m, props, calls } = setup(platform);
      for (const trigger of ["meter", "both"] as const) {
        const d = draft({ trigger, asset_id: "" });
        const view = last(m.show(() => props(d)));
        assert.equal(named(view, "Note").length, 0);
        const choice = named(view, "SecondaryAction")[0];
        assert.equal(choice?.label, pmCopy.chooseAsset);
        press(choice?.onPress);
      }
      assert.deepEqual(calls, [["asset"], ["asset"]]);
    });
  }

  it("draws three radio rows on Android with the time block", () => {
    const { m, props, calls } = setup("android");
    const drawn = last(m.show(() => props()));
    const cards = drawn.parts.filter((p) => p.type === "Press");
    assert.deepEqual(
      cards.map((c) => [c.props.role, c.props.state]),
      [
        ["radio", { checked: true }],
        ["radio", { checked: false }],
        ["radio", { checked: false }],
      ],
    );
    assert.equal(
      drawn.parts.find((p) => p.props.accessibilityRole === "radiogroup")?.props
        .accessibilityLabel,
      "Trigger",
    );
    assert.deepEqual(
      named(drawn, "ChosenMark").map((mark) => mark.chosen),
      [true, false, false],
    );
    assert.ok(said(drawn).includes("TIME BLOCK"));
    assert.ok(said(drawn).includes("Whichever comes first"));
    assert.equal(named(drawn, "Field").length, 0);
    for (const card of cards)
      assert.ok((card.node.getComputedHeight() ?? 0) >= 56);
    press(cards[1]?.props.onPress);
    assert.deepEqual(calls, [["trigger", "meter"]]);
  });

  it("marks the chosen row with a check on iOS", () => {
    const { m, props } = setup("ios");
    const d = draft({ trigger: "meter" });
    const drawn = last(m.show(() => props(d)));
    const cards = drawn.parts.filter((p) => p.type === "Press");
    assert.deepEqual(
      cards.map((c) => c.props.state),
      [{ selected: false }, { selected: true }, { selected: false }],
    );
    assert.deepEqual(
      named(drawn, "ChosenMark").map((mark) => mark.chosen),
      [false, true, false],
    );
  });

  it("shows the time block, the divider and the meter block for Whichever comes first", () => {
    const { m, props, calls } = setup("ios");
    const d = pickMeter(
      draft({ trigger: "both", meter_interval: "500" }),
      meters,
      RUN_HOURS,
    );
    const drawn = last(m.show(() => props(d)));
    const s = said(drawn);
    assert.ok(s.includes("TIME BLOCK"));
    assert.ok(s.includes("or, whichever comes first"));
    assert.deepEqual(
      [...named(drawn, "ChoiceField"), ...named(drawn, "Field")].map(
        (field) => field.ref,
      ),
      [
        "choice meter_id",
        "input meter_interval",
        "input start_reading",
        "input meter_lead_percent",
      ],
    );
    assert.deepEqual(
      named(drawn, "ChoiceField")[0]?.value,
      "Run hours · last 14,280 hr",
    );
    const fields = named(drawn, "Field");
    assert.deepEqual(
      fields.map((f) => [f.label, f.value, f.keyboardType, f.spoken, f.unit]),
      [
        ["Meter interval", "500", "decimal-pad", "Meter interval, hr", "hr"],
        ["Start reading", "14280", "decimal-pad", undefined, "hr"],
        ["Meter lead", "10", "number-pad", "Meter lead, percent", "%"],
      ],
    );
    assert.equal(
      fields[1]?.help,
      "Last confirmed 14,280 hr on 7 Dec. Can be above 0.",
    );
    assert.ok(
      s.includes(
        "Automatic work order when a confirmed reading reaches 14,730 hr, 50 hr before the due reading.",
      ),
    );
    press(fields[0]?.onChangeText, "600");
    press(fields[0]?.onEndEditing);
    assert.deepEqual(calls, [
      ["change", "meter_interval", "600"],
      ["touch", "meter_interval"],
    ]);
  });

  it("opens the meter options and picks one", () => {
    const { m, props, calls } = setup("android");
    const d = draft({ trigger: "meter" });
    let drawn = last(m.show(() => props(d)));
    assert.equal(named(drawn, "ChoiceField")[0]?.value, "Meter");
    press(named(drawn, "ChoiceField")[0]?.onPress);
    drawn = last(m.show(() => props(d)));
    const sheet = named(drawn, "OptionSheet")[0];
    assert.deepEqual(
      (must(sheet).options as { label: string; detail: string }[]).map((o) => [
        o.label,
        o.detail,
      ]),
      [
        ["Run hours", "last 14,280 hr"],
        ["Motor starts", "No readings yet"],
        ["Hour meter B", "No confirmed reading yet"],
      ],
    );
    press(sheet?.onPick, RUN_HOURS);
    drawn = last(m.show(() => props(d)));
    assert.equal(named(drawn, "OptionSheet").length, 0);
    assert.deepEqual(calls, [["meter", RUN_HOURS]]);
  });

  it("shows field errors it is given, and no readout while a field is wrong", () => {
    const { m, props } = setup("ios");
    const d = {
      ...pickMeter(draft({ trigger: "meter" }), meters, RUN_HOURS),
      meter_interval: "0",
    };
    const drawn = last(
      m.show(() =>
        props(d, {
          block: meterBlock(d, at, { touched: [], attempted: true }),
        }),
      ),
    );
    assert.equal(named(drawn, "Field")[0]?.error, "Enter an interval above 0.");
    assert.ok(!said(drawn).some((s) => s.startsWith("Automatic work order")));
  });

  it("offers Add meter over the form, and says so only when it saved", () => {
    const { m, props, calls } = setup("ios");
    const d = draft({ trigger: "meter" });
    const addMeter = {
      context: { synced: () => calls.push(["synced"]) },
      asset: { id: "a", name: "Air Compressor AC-2", code: null },
      actions: {},
    };
    const bare = {
      block: meterBlock(d, { ...at, meters: [] }, unseen),
      addMeter,
    };
    let drawn = last(m.show(() => props(d, bare)));
    assert.deepEqual(named(drawn, "Note")[0]?.title, "No meters on this asset");
    const add = named(drawn, "SecondaryAction")[0];
    assert.equal(add?.label, "Add meter");
    assert.ok(named(drawn, "Footnote").length === 1);
    press(add?.onPress);
    drawn = last(m.show(() => props(d, bare)));
    const form = named(drawn, "MeterForm")[0];
    assert.equal(form?.view, null);
    press(form?.onClose);
    drawn = last(m.show(() => props(d, bare)));
    assert.equal(named(drawn, "MeterForm").length, 0);
    assert.deepEqual(calls, [], "a cancelled sheet added nothing");
    const { synced } = (form?.context ?? {}) as { synced?: unknown };
    press(synced);
    assert.deepEqual(calls, [["synced"], ["added"]]);
  });

  it("points a person who can't add meters to a time trigger", () => {
    const { m, props, calls } = setup("android");
    const d = draft({ trigger: "both" });
    const drawn = last(
      m.show(() =>
        props(d, { block: meterBlock(d, { ...at, meters: [] }, unseen) }),
      ),
    );
    const use = named(drawn, "SecondaryAction")[0];
    assert.equal(use?.label, "Use a time trigger until then.");
    press(use?.onPress);
    assert.deepEqual(calls, [["trigger", "time"]]);
  });

  it("loads with a labelled skeleton and offers Try again on a failed load", () => {
    const { m, props, calls } = setup("ios");
    const d = draft({ trigger: "meter" });
    let drawn = last(m.show(() => props(d, { block: { kind: "loading" } })));
    assert.equal(named(drawn, "SkeletonBars")[0]?.label, "Loading meters…");
    drawn = last(m.show(() => props(d, { failed: true })));
    const failed = named(drawn, "LoadFailedNote")[0];
    assert.equal(failed?.title, "Couldn't load this asset's meters");
    assert.equal(failed?.body, "Your other fields are still here.");
    press((must(failed).action as { onPress: unknown }).onPress);
    assert.deepEqual(calls, [["retry"]]);
  });
});

describe("setup: the schedule preview", () => {
  const draw = (
    preview: unknown,
    platform: World["platform"] = "ios",
    size: Pick<World, "width" | "fontScale"> = { width: 390, fontScale: 1 },
  ) =>
    last(
      mount(
        { ...world(platform), ...size },
        "pms/PmMeterPreview.tsx",
        "PmMeterPreview",
        extra,
      ).show(() => ({ preview, unit: "hr" })),
    );

  it("lays out both triggers with Likely first on the meter column", () => {
    const d = pickMeter(
      draft({ trigger: "both", meter_interval: "500" }),
      meters,
      RUN_HOURS,
    );
    const drawn = draw(meterPreview(d, at));
    const s = said(drawn);
    for (const w of [
      "Time",
      "Meter",
      "First due",
      "14,780 hr",
      "Next due after that",
    ])
      assert.ok(s.includes(w), w);
    const chip = named(drawn, "RowPill");
    assert.equal(chip.length, 1);
    assert.deepEqual(chip[0]?.pill, {
      label: "Likely first",
      tone: "slate",
      reason: null,
    });
    const heads = drawn.parts.find(
      (p) =>
        typeof p.props.accessibilityLabel === "string" &&
        /^Time, Meter/.test(p.props.accessibilityLabel as string),
    );
    assert.equal(heads?.props.accessibilityLabel, "Time, Meter, Likely first");
    const notes = named(drawn, "Footnote").map((f) => words(f.children));
    assert.ok(notes.some((n) => n.startsWith("Meter, forecast about")));
  });

  it("has no chip without a forecast", () => {
    const p = meterPreview(
      pickMeter(
        draft({ trigger: "both", meter_interval: "500" }),
        meters,
        RUN_HOURS,
      ),
      at,
    ) as PmTriggerPreview;
    const drawn = draw({
      ...p,
      meter: {
        ...p.meter,
        forecast: { kind: "no_forecast", reason: "few_readings" },
      },
      outlook: { kind: "no_forecast", reason: "few_readings" },
    });
    assert.equal(named(drawn, "RowPill").length, 0);
  });

  it("keeps each date and reading in its trigger column as text wraps (#1135)", () => {
    const p = meterPreview(
      pickMeter(
        draft({ trigger: "both", meter_interval: "500" }),
        meters,
        RUN_HOURS,
      ),
      at,
    );
    assert.ok(p.kind === "triggers");
    const table = text.triggerPreviewTable(p, "hr");
    for (const platform of ["ios", "android"] as const) {
      for (const size of [
        { width: 360, fontScale: 1 },
        { width: 430, fontScale: 1 },
        { width: 430, fontScale: 2 },
      ]) {
        const drawn = draw(p, platform, size);
        const shown = (value: string) =>
          frame(
            must(
              drawn.parts.find(
                (part) =>
                  part.type === "HumText" &&
                  words(part.props.children) === value,
              ),
            ).node,
          );
        const time = shown("Time");
        const meter = shown("Meter");
        assert.ok(time.x < meter.x);
        for (const row of table.rows) {
          const timeValue = shown(must(row.time));
          const meterValue = shown(row.meter);
          assert.equal(timeValue.x, time.x);
          assert.equal(meterValue.x, meter.x);
          assert.equal(timeValue.y, meterValue.y);
          if (size.width < 400 || size.fontScale > 1)
            assert.ok(shown(row.label).y < timeValue.y);
        }
      }
    }
  });

  it("says why there is no preview yet", () => {
    const drawn = draw({ kind: "none", why: "choose_meter" });
    assert.equal(
      words(named(drawn, "Footnote")[0]?.children),
      "Choose a meter to see the schedule preview. Your fields are kept.",
    );
    assert.equal(named(draw({ kind: "failed" }), "Note").length, 1);
  });
});

describe("the PM page's Next due", () => {
  const draw = (view: unknown, more: Record<string, unknown> = {}) =>
    last(
      mount(world("android"), "pms/PmNextDue.tsx", "PmNextDue", extra).show(
        () => ({
          view,
          timeZone,
          openCode: null,
          note: null,
          ...more,
        }),
      ),
    );

  it("draws a row per trigger, likely first on top, with the footer", () => {
    const drawn = draw(pmDueView(pmRow(), now, today));
    const facts = named(drawn, "PmFact");
    assert.deepEqual(
      facts.map((f) => [f.label, f.value, f.quiet]),
      [
        ["Next due", "14,520 hr", "Likely first"],
        ["Next due", "Fri 12 Feb 2027", null],
      ],
    );
    assert.ok(
      (must(facts[0]).lines as string[]).includes(
        "260 of 500 hr · work order at 14,470 hr",
      ),
    );
    assert.match(
      words(named(drawn, "Footnote")[0]?.children),
      /^Whichever comes first\. One automatic work order/,
    );
  });

  it("shows the meter note and readings to check", () => {
    const drawn = draw(
      pmDueView(
        pmRow({ meter: { ...must(pmRow().meter), readings_to_check: 1 } }),
        now,
        today,
      ),
      {
        note: {
          note: {
            kind: "due_point_updated",
            work_order: { id: "w", code: "WO-1240" },
            from: 14_520,
            to: 14_560,
            confirmed_at: "2026-12-07T14:55:00.000Z",
          },
          meter: "Run hours",
          unit: "hr",
          pm: "PM-0042",
        },
      },
    );
    const notes = named(drawn, "Note");
    assert.deepEqual(
      notes.map((n) => [n.tone, n.title]),
      [
        ["neutral", "Due point updated"],
        ["amber", "1 reading to check"],
      ],
    );
  });

  it("names no likely first point before a confirmed reading", () => {
    const drawn = draw(
      pmDueView(
        pmRow({
          ...noTime,
          meter: {
            ...must(pmRow().meter),
            last_confirmed: null,
            average_per_day: null,
            no_forecast: "no_confirmed",
          },
          triggers: triggers({
            time: null,
            likely_first: null,
            meter: {
              ...must(triggers().meter),
              used: null,
              forecast: { kind: "no_forecast", reason: "no_confirmed" },
            },
          }),
        }),
        now,
        today,
      ),
    );
    const [fact, ...rest] = named(drawn, "PmFact");
    assert.equal(rest.length, 0);
    assert.equal(fact?.quiet, null);
    const lines = fact?.lines as string[];
    assert.ok(lines.includes("Run hours · No forecast"));
    assert.ok(
      lines.includes("No confirmed reading yet · work order at 14,470 hr"),
    );
    assert.equal(named(drawn, "Footnote").length, 0);
  });
});

describe("the PM list's due line", () => {
  const draw = (view: unknown) =>
    last(
      mount(world("ios"), "pms/PmDueLine.tsx", "PmDueLine", extra).show(() => ({
        view,
      })),
    );

  // The point itself is the row's figure: phone-pms-1355 draws the whole row.
  it("says the point is likely first and when, then names the other", () => {
    const drawn = draw(pmDueView(pmRow(), now, today));
    assert.deepEqual(
      named(drawn, "RowNote").map((n) => n.text),
      ["Likely first · About Tue 29 Dec", "or Fri 12 Feb"],
    );
  });

  it("names readings to check with the warning icon", () => {
    const drawn = draw(
      pmDueView(
        pmRow({ meter: { ...must(pmRow().meter), readings_to_check: 1 } }),
        now,
        today,
      ),
    );
    const check = named(drawn, "RowNote").at(-1);
    assert.equal(check?.text, "1 reading to check");
    assert.equal(check?.icon, "warning");
  });
});
