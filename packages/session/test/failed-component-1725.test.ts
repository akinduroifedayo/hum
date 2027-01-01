import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CloseOut,
  type CloseOutValues,
  closeOutChangesProblem,
  closeOutMissing,
  closeOutOf,
  componentChoices,
  componentOffered,
  DEFAULT_CLOSE_OUT_RULES,
  defaultCloseOutSetting,
  type FailedComponent,
  normaliseCloseOutChanges,
  type PickEntry,
  parseCloseOutChanges,
  parseCloseOutCommand,
  parseCloseOutSetting,
  parseCloseOutSettingInput,
  pickOptions,
  savedCloseOutSetting,
  seenMatches,
  UNKNOWN_CAUSE_KEY,
} from "../src/close-out.ts";
import { closeOutValuesOf } from "../src/close-out-draft.ts";
import { downtimeCauseText } from "../src/report-pivot-downtime.ts";

// The failed component and an unknown cause (#1725; Hum M6.5, Repair
// evidence). Sample: Pump P-101 with its own Shaft seal asset, and a site
// list that names a Casing no one tracks as an asset.

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = id(1);
const WO = id(2);
const PUMP = id(10);
const DRIVE = id(11);
const SEAL = id(12);
const OTHER_PUMP = id(20);

const entry = (key: string, name: string, retired = false): PickEntry => ({
  key,
  name,
  retired_at: retired ? "2026-12-01T00:00:00.000Z" : null,
  retired_by: retired ? id(99) : null,
});
const entries = [entry("e-casing", "Casing"), entry("e-gland", "Gland", true)];
const assets = [
  {
    id: PUMP,
    parent_id: null,
    name: "Pump",
    code: "P-101",
    state: "in_service",
  },
  {
    id: DRIVE,
    parent_id: PUMP,
    name: "Drive end",
    code: "P-101-D",
    state: "in_service",
  },
  {
    id: SEAL,
    parent_id: DRIVE,
    name: "Shaft seal",
    code: "P-101-S",
    state: "in_service",
  },
  {
    id: id(13),
    parent_id: PUMP,
    name: "Old seal",
    code: "P-101-O",
    state: "retired",
  },
  {
    id: OTHER_PUMP,
    parent_id: null,
    name: "Pump 2",
    code: "P-102",
    state: "in_service",
  },
];
const lists = defaultCloseOutSetting.lists.breakdown;
const seal: FailedComponent = {
  kind: "asset",
  asset_id: SEAL,
  text: "Shaft seal",
};
const casing: FailedComponent = {
  kind: "entry",
  key: "e-casing",
  text: "Casing",
};
const known = { workType: "breakdown", assetId: PUMP, assets, entries };
const values = (extra: Partial<CloseOutValues> = {}): CloseOutValues => ({
  problem: null,
  cause: null,
  remedy: null,
  parts_used: null,
  note: null,
  ...extra,
});

describe("cause unknown", () => {
  it("is offered on the cause list alone, with Other still last", () => {
    assert.deepEqual(
      pickOptions(lists.cause, "cause")
        .slice(-2)
        .map((o) => [o.key, o.name]),
      [
        [UNKNOWN_CAUSE_KEY, "Cause unknown"],
        ["other", "Other"],
      ],
    );
    for (const which of ["problem", "remedy"] as const)
      assert.ok(
        !pickOptions(lists[which], which).some(
          (o) => o.key === UNKNOWN_CAUSE_KEY,
        ),
      );
  });

  it("answers a required cause, where an empty one does not", () => {
    const rule = { required: ["cause" as const], close_automatically: false };
    const missing = (cause: CloseOutValues["cause"]) =>
      closeOutMissing({ closeOut: values({ cause }), rule, workedMs: 0 })
        .missing;
    assert.deepEqual(missing(null), ["cause"]);
    assert.deepEqual(
      missing({ key: UNKNOWN_CAUSE_KEY, text: "Cause unknown" }),
      [],
    );
  });

  it("is refused as a problem or a remedy, and stores Hum's own words", () => {
    const unknown = { key: UNKNOWN_CAUSE_KEY, text: "whatever was sent" };
    assert.equal(closeOutChangesProblem({ cause: unknown }, lists), null);
    assert.deepEqual(normaliseCloseOutChanges({ cause: unknown }, lists), {
      cause: { key: UNKNOWN_CAUSE_KEY, text: "Cause unknown" },
    });
    for (const which of ["problem", "remedy"] as const)
      assert.deepEqual(closeOutChangesProblem({ [which]: unknown }, lists), {
        field: which,
        problem: "entry_unknown",
      });
  });

  it("stays apart from a named cause, Other in someone's words, and no answer", () => {
    const read = (cause: unknown) =>
      closeOutOf({ id: WO, site_id: SITE, cause })?.cause ?? null;
    assert.deepEqual(
      [
        { key: "wear", text: "Wear" },
        { key: "other", text: "cause unknown, looked at twice" },
        { key: UNKNOWN_CAUSE_KEY, text: "Cause unknown" },
        null,
      ].map(read),
      [
        { key: "wear", text: "Wear" },
        { key: "other", text: "cause unknown, looked at twice" },
        { key: UNKNOWN_CAUSE_KEY, text: "Cause unknown" },
        null,
      ],
    );
    assert.equal(
      downtimeCauseText({ key: UNKNOWN_CAUSE_KEY, text: "Cause unknown" }),
      "Cause unknown",
    );
  });

  it("can't be added to the cause list as a second choice, but a site that already has one keeps it", () => {
    const stamp = {
      by: id(9),
      at: "2026-12-30T00:00:00.000Z",
      newKey: () => "e-new",
    };
    const input = (extra: { key: string | null; name: string }[]) => ({
      rules: DEFAULT_CLOSE_OUT_RULES,
      lists: {
        ...Object.fromEntries(
          Object.entries(defaultCloseOutSetting.lists).map(([type, three]) => [
            type,
            Object.fromEntries(
              Object.entries(three).map(([which, list]) => [
                which,
                [
                  ...list.map((e) => ({
                    key: e.key,
                    name: e.name,
                    retired: false,
                  })),
                  ...(type === "breakdown" && which === "cause"
                    ? extra.map((e) => ({ ...e, retired: false }))
                    : []),
                ],
              ]),
            ),
          ]),
        ),
      } as never,
    });
    assert.deepEqual(
      savedCloseOutSetting(
        defaultCloseOutSetting,
        input([{ key: null, name: "cause UNKNOWN" }]),
        stamp,
      ),
      { error: "closeout_entry_name_taken" },
    );
    const before = JSON.parse(
      JSON.stringify(defaultCloseOutSetting),
    ) as typeof defaultCloseOutSetting;
    before.lists.breakdown.cause.push(entry("e-old", "Cause unknown"));
    assert.ok(
      !(
        "error" in
        savedCloseOutSetting(
          before,
          input([{ key: "e-old", name: "Cause unknown" }]),
          stamp,
        )
      ),
    );
  });
});

describe("the failed component", () => {
  it("reads an asset or a list entry, and nothing else", () => {
    for (const component of [seal, casing, null])
      assert.deepEqual(parseCloseOutChanges({ component }), { component });
    for (const component of [
      "Seal",
      { kind: "asset", text: "Seal" },
      { kind: "asset", asset_id: "nope", text: "Seal" },
      { kind: "entry", key: "e-casing", asset_id: SEAL, text: "Casing" },
      { kind: "part", key: "e-casing", text: "Casing" },
    ])
      assert.equal(
        parseCloseOutChanges({ component }),
        null,
        JSON.stringify(component),
      );
  });

  it("offers the job's own components and the live list, on Breakdown and Corrective only", () => {
    assert.deepEqual(
      componentChoices(known).map((c) => [c.value.kind, c.name, c.code]),
      [
        ["asset", "Drive end", "P-101-D"],
        ["asset", "Shaft seal", "P-101-S"],
        ["entry", "Casing", null],
      ],
    );
    assert.deepEqual(
      [
        "breakdown",
        "corrective",
        "preventive",
        "inspection",
        "safety",
        "improvement",
      ].filter(componentOffered),
      ["breakdown", "corrective"],
    );
    assert.deepEqual(
      componentChoices({ ...known, workType: "preventive" }),
      [],
    );
    // A job on a location has no components of its own, only the list.
    assert.deepEqual(
      componentChoices({ ...known, assetId: null }).map((c) => c.name),
      ["Casing"],
    );
  });

  it("refuses another machine, the machine itself, an unknown entry, and other work types", () => {
    const wrong = (component: FailedComponent, over = {}) =>
      closeOutChangesProblem({ component }, lists, { ...known, ...over });
    assert.equal(wrong(seal), null);
    assert.equal(wrong(casing), null);
    // Retired since it was picked with no signal: still what was picked.
    assert.equal(wrong({ kind: "entry", key: "e-gland", text: "Gland" }), null);
    const refused = { field: "component", problem: "entry_unknown" };
    assert.deepEqual(
      wrong({ ...seal, asset_id: OTHER_PUMP } as FailedComponent),
      refused,
    );
    assert.deepEqual(
      wrong({ ...seal, asset_id: PUMP } as FailedComponent),
      refused,
    );
    assert.deepEqual(
      wrong({ kind: "entry", key: "e-none", text: "x" }),
      refused,
    );
    assert.deepEqual(wrong(casing, { workType: "inspection" }), refused);
    assert.deepEqual(
      closeOutChangesProblem({ component: casing }, lists),
      refused,
    );
    assert.equal(closeOutChangesProblem({ component: null }, lists), null);
  });

  it("takes the name as it is when recorded, and keeps it after a rename", () => {
    assert.deepEqual(
      normaliseCloseOutChanges(
        { component: { ...casing, text: "sent" } },
        lists,
        known,
      ),
      { component: casing },
    );
    assert.deepEqual(
      normaliseCloseOutChanges(
        { component: { ...seal, text: "sent" } },
        lists,
        known,
      ),
      { component: seal },
    );
    assert.deepEqual(
      closeOutOf({ id: WO, site_id: SITE, component: casing })?.component,
      casing,
    );
  });

  it("is never required, and is null on a record from before", () => {
    assert.equal(closeOutOf({ id: WO, site_id: SITE })?.component, null);
    for (const rule of Object.values(DEFAULT_CLOSE_OUT_RULES))
      assert.ok(!(rule.required as string[]).includes("component"));
  });

  it("is part of what someone confirms, and leaves an older phone's confirm as it was", () => {
    const row = closeOutOf({
      id: WO,
      site_id: SITE,
      component: seal,
    }) as CloseOut;
    const without = closeOutOf({ id: WO, site_id: SITE }) as CloseOut;
    // With none recorded the command is the one phones already send.
    assert.deepEqual(closeOutValuesOf(without), values());
    assert.deepEqual(closeOutValuesOf(row), values({ component: seal }));
    for (const seen of [values(), values({ component: seal })])
      assert.deepEqual(parseCloseOutCommand({ kind: "confirm", seen }), {
        kind: "confirm",
        seen,
      });
    assert.ok(
      seenMatches(values({ component: { ...seal, text: "Renamed" } }), row),
    );
    assert.ok(seenMatches(values(), without));
    assert.ok(!seenMatches(values(), row));
    assert.ok(!seenMatches(values({ component: casing }), row));
  });
});

describe("the site's component list", () => {
  const stamp = {
    by: id(9),
    at: "2026-12-30T00:00:00.000Z",
    newKey: () => "e-new",
  };
  const input = (
    components?: { key: string | null; name: string; retired: boolean }[],
  ) => {
    const parsed = parseCloseOutSettingInput({
      version: 1,
      rules: DEFAULT_CLOSE_OUT_RULES,
      lists: Object.fromEntries(
        Object.entries(defaultCloseOutSetting.lists).map(([type, three]) => [
          type,
          Object.fromEntries(
            Object.entries(three).map(([which, list]) => [
              which,
              list.map((e) => ({ key: e.key, name: e.name, retired: false })),
            ]),
          ),
        ]),
      ),
      ...(components && { components }),
    });
    assert.ok(parsed);
    return parsed;
  };
  const before = { ...defaultCloseOutSetting, components: entries };

  it("starts empty, and a setting saved before it existed reads as empty", () => {
    assert.deepEqual(defaultCloseOutSetting.components, []);
    const { components: _, ...old } = JSON.parse(
      JSON.stringify(defaultCloseOutSetting),
    ) as typeof defaultCloseOutSetting;
    assert.deepEqual(parseCloseOutSetting(old)?.components, []);
  });

  it("adds, renames and retires, never removes, and a save that leaves it out keeps it", () => {
    const saved = (components?: Parameters<typeof input>[0]) =>
      savedCloseOutSetting(before, input(components), stamp);
    const kept = { key: "e-gland", name: "Gland", retired: true };
    const done = saved([
      { key: "e-casing", name: "Pump casing", retired: false },
      kept,
      { key: null, name: " Bearing ", retired: false },
    ]);
    assert.ok(!("error" in done));
    assert.deepEqual(done.components, [
      entry("e-casing", "Pump casing"),
      entry("e-gland", "Gland", true),
      entry("e-new", "Bearing"),
    ]);
    const same = saved();
    assert.ok(!("error" in same));
    assert.deepEqual(same.components, entries);
    assert.deepEqual(saved([kept]), { error: "closeout_entry_kept" });
    assert.deepEqual(
      saved([
        { key: "e-casing", name: "Casing", retired: false },
        kept,
        { key: null, name: "casing", retired: false },
      ]),
      { error: "closeout_entry_name_taken" },
    );
  });
});
