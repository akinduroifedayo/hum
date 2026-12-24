import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { firstRun } from "../src/auth/copy.ts";
import { choices, timeZoneLabel } from "../src/auth/first-run.ts";
import { backlogLimitsApi } from "../src/backlog/api.ts";
import {
  limitEdits,
  limitShown,
  limitsFailure,
} from "../src/backlog/limits.ts";
import { backlogStore } from "../src/backlog/store.ts";
import { siteSaveSteps } from "../src/pms/model.ts";
import { discard, refused, siteForm } from "../src/sites/copy.ts";
import {
  closeAction,
  editSiteForm,
  reduceSiteForm,
  saveRequest,
} from "../src/sites/form.ts";
import { codeOf } from "../src/work-orders/model.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

const order = (id: string, hours: number | null): session.BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 2,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: hours,
  asset: { id: "as-1", code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Line 3" }],
  assigned: [],
});
const backlog = (
  hours: (number | null)[],
  limits: session.BacklogLimits,
): session.Backlog => ({
  state: "available",
  site_id: "s1",
  as_of: "2026-12-21T15:00:00.000Z",
  definition: "Definition words.",
  orders: hours.map((known, i) => order(String(i + 1), known)),
  limits,
});

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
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

function page(
  value: session.Backlog,
  status: "ok" | "failed" = "ok",
  view = session.openingBacklogView,
) {
  const store = {
    read: () => ({ saved: { value, savedAt: 1 }, status }),
    load: async () => status,
    view: () => view,
    show: (next: session.BacklogView) => {
      view = next;
    },
    subscribe: () => () => {},
    version: () => 0,
    close: () => {},
  };
  const m = mount(world, "backlog/BacklogScreen.tsx", "BacklogBody", {
    ...session,
    codeOf,
    usePad: () => ({}),
    useComplianceStore: () => {},
    ...Object.fromEntries(
      [
        "InfoRow",
        "LoadFailed",
        "Note",
        "OfflineLines",
        "QuietLine",
        "SearchEmpty",
        "Section",
        "Segments",
        "SkeletonRows",
      ].map((name) => [name, stub(name)]),
    ),
  });
  return (online = true) => {
    const drawn = m
      .show(() => ({
        store,
        timeZone: "America/Chicago",
        online,
        covered: false,
        openable: null,
        onOpenOrder: () => {},
      }))
      .at(-1);
    assert.ok(drawn);
    return drawn;
  };
}
const targets = (drawn: Drawn) =>
  named(drawn, "InfoRow")
    .slice(1, 3)
    .map((row) => [row.label, row.detail]);

describe("both Backlog limits on the phone's report", () => {
  it("keeps both states when the measure changes, the larger overrun first", () => {
    const show = page(backlog([30, 1], { count: 1, hours: 10 }));
    const both = [
      ["Labour hours", "target at most 10.0 h · Over target"],
      ["Work orders", "target at most 1 · Over target"],
    ];
    const first = show();
    assert.deepEqual(targets(first), both);
    const choose = named(first, "Segments")[0]?.onChange;
    assert.ok(typeof choose === "function");
    choose("hours");
    const second = show();
    assert.equal(named(second, "InfoRow")[0]?.label, "Labour hours: 31.0 h");
    assert.deepEqual(targets(second), both);
  });

  it("puts the count first when both overruns are equal, whichever measure leads", () => {
    const tied = backlog([10, 10], { count: 1, hours: 10 });
    for (const measure of ["count", "hours"] as const) {
      const view = session.measureBacklogBy(
        session.openingBacklogView,
        measure,
      );
      assert.deepEqual(
        targets(page(tied, "ok", view)()),
        [
          ["Work orders", "target at most 1 · Over target"],
          ["Labour hours", "target at most 10.0 h · Over target"],
        ],
        measure,
      );
    }
  });

  const judged = /target at most|Target: at most|Over target|On target|No data/;
  const said = (drawn: Drawn) =>
    JSON.stringify([
      ...named(drawn, "InfoRow").map((row) => [row.label, row.detail]),
      ...named(drawn, "Section").map((section) => section.foot),
    ]);
  const mixed: session.Backlog = {
    ...backlog([], { count: 1, hours: 10 }),
    orders: [
      order("1", 30),
      { ...order("2", 12), priority: 1 },
      { ...order("3", null), priority: 1 },
    ],
  };

  it("measures filtered orders without a target, state or defined limit", () => {
    const p1 = session.filterBacklog(
      session.openingBacklogView,
      "priority",
      "1",
    );
    for (const as of session.backlogPresentations) {
      const view = session.showBacklogAs(p1, as);
      for (const [measure, first, detail] of [
        [
          "count",
          "2 work orders",
          /^Labour hours: 12\.0 h · 1 missing estimate · Targets apply to the whole site · /,
        ],
        [
          "hours",
          "Labour hours: 12.0 h",
          /^2 work orders · 1 missing estimate · Targets apply to the whole site · /,
        ],
      ] as const) {
        const shown = session.measureBacklogBy(view, measure);
        const drawn = page(mixed, "ok", shown)();
        const [total] = named(drawn, "InfoRow");
        assert.equal(total?.label, first, as);
        assert.match(String(total?.detail), detail, as);
        assert.equal(named(drawn, "Section")[0]?.foot, "Definition words.", as);
        assert.doesNotMatch(said(drawn), judged, as);
      }
    }
  });

  it("never judges an empty filtered view, and judges the empty site once cleared", () => {
    const empty = backlog([], { count: 1, hours: 10 });
    const filtered = session.filterBacklog(
      session.openingBacklogView,
      "asset",
      "as-1",
    );
    for (const as of session.backlogPresentations)
      for (const measure of ["count", "hours"] as const) {
        const show = page(
          empty,
          "ok",
          session.measureBacklogBy(
            session.showBacklogAs(filtered, as),
            measure,
          ),
        );
        const drawn = show();
        assert.match(
          String(named(drawn, "InfoRow")[0]?.detail),
          / · 0 missing estimates · Targets apply to the whole site · /,
          as,
        );
        assert.equal(named(drawn, "Section")[0]?.foot, "Definition words.", as);
        assert.doesNotMatch(said(drawn), judged, as);
        assert.doesNotMatch(said(drawn), /No target set/, as);
        assert.equal(named(drawn, "QuietLine").length, 0, as);
        const asset = named(drawn, "InfoRow").find(
          (row) => row.label === "Asset",
        );
        assert.equal(asset?.detail, "Not in Backlog now", as);

        const reset = named(drawn, "SearchEmpty")[0]?.reset as
          | { label: string; onPress: () => void }
          | undefined;
        assert.equal(reset?.label, "Clear filters", as);
        reset?.onPress();
        const cleared = show();
        assert.deepEqual(
          targets(cleared),
          [
            ["Work orders", "target at most 1 · On target"],
            ["Labour hours", "target at most 10.0 h · On target"],
          ],
          as,
        );
        assert.equal(
          named(cleared, "QuietLine")[0]?.text,
          "Backlog is clear",
          as,
        );
        assert.equal(
          named(cleared, "Section")[0]?.foot,
          "Definition words. Target: at most 1 work order. Target: at most 10.0 labour hours.",
          as,
        );
      }
  });

  it("judges the whole site, never the open priority group", () => {
    const bars = session.showBacklogAs(session.openingBacklogView, "bars");
    const drawn = page(mixed, "ok", session.openBacklogGroup(bars, 1))();
    assert.deepEqual(targets(drawn), [
      ["Labour hours", "target at most 10.0 h · Over target"],
      ["Work orders", "target at most 1 · Over target"],
    ]);
    const group = named(drawn, "Section").find(
      (section) => section.title === "By priority",
    );
    assert.equal(group?.foot, "Targets apply to the whole site");
    const rows = named(drawn, "InfoRow").filter((row) => row.spoken);
    assert.deepEqual(
      rows.map((row) => row.label),
      ["Job 2", "Job 3"],
    );
    for (const row of rows) assert.doesNotMatch(String(row.detail), judged);
  });

  it("judges the count, not incomplete hours, and still shows what is known", () => {
    const drawn = page(backlog([4, null], { count: 2, hours: 10 }))();
    assert.deepEqual(targets(drawn), [
      ["Work orders", "target at most 2 · On target"],
      ["Labour hours", "target at most 10.0 h · No data"],
    ]);
    assert.match(
      String(named(drawn, "InfoRow")[0]?.detail),
      /^Labour hours: 4\.0 h · 1 missing estimate ·/,
    );
  });

  it("says No target set for a cleared limit", () => {
    const drawn = page(backlog([4], { count: null, hours: null }))();
    assert.deepEqual(targets(drawn), [
      ["Work orders", "No target set"],
      ["Labour hours", "No target set"],
    ]);
  });

  it("keeps the last targets and states when the copy is old", () => {
    const value = backlog([30], { count: 5, hours: 10 });
    const fresh = targets(page(value)());
    assert.deepEqual(targets(page(value)(false)), fresh);
    assert.deepEqual(targets(page(value, "failed")()), fresh);
  });
});

describe("both Backlog limits on a Manager's phone Home", () => {
  const home = (
    platform: World["platform"],
    answer: session.Backlog,
    note: "offline" | "failed" | null = null,
  ) => {
    const drawn = mount(
      { ...world, platform },
      "home/RoleTodayScreen.tsx",
      "BacklogGroup",
      {
        ...session,
        t,
        KeptNote: stub("KeptNote"),
      },
      ["home/HomeCards.tsx"],
    )
      .show(() => ({
        section: { kind: "backlog", state: "ready", answer, note, savedAt: 1 },
        actions: { onOpenBacklog: () => {}, onRetryBacklog: () => {} },
        timeZone: "America/Chicago",
      }))
      .at(-1);
    assert.ok(drawn);
    const props = (type: string) =>
      drawn.parts.filter((p) => p.type === type).map((p) => p.props);
    return {
      kept: named(drawn, "KeptNote")[0]?.section,
      read: props("View")
        .map((view) => view.accessibilityLabel)
        .filter(Boolean),
      icons: props("Icon").map((icon) => icon.name),
      lines: props("HumText")
        .filter((text) => text.type === "body")
        .map((text) => text.children),
    };
  };
  const card = (count: number, limits: string[]) => [
    "Backlog",
    t("mobile.home.m5.backlog.open", { count }),
    ...limits,
    "Open Backlog",
  ];
  const labourOver = backlog([5, 5, 5], { count: 3, hours: 5 });
  const labourFirst = [
    "Labour hours: 15.0 h · target at most 5.0 h · Over target",
    "Work orders · target at most 3 · On target",
  ];

  for (const platform of ["ios", "android"] as const) {
    it(`${platform}: shows labour over its limit before a count that meets its own`, () => {
      const { lines, icons, read } = home(platform, labourOver);
      assert.deepEqual(lines, card(3, labourFirst));
      assert.deepEqual(icons, ["warning", "check", "chevron-right"]);
      assert.deepEqual(read, ["3 open work orders"]);
    });

    it(`${platform}: puts the count first when both are over by the same share`, () => {
      const { lines } = home(platform, backlog([5, 5], { count: 1, hours: 5 }));
      assert.deepEqual(
        lines,
        card(2, [
          "Work orders · target at most 1 · Over target",
          "Labour hours: 10.0 h · target at most 5.0 h · Over target",
        ]),
      );
    });

    it(`${platform}: keeps both states beside the offline and failed notes`, () => {
      for (const note of ["offline", "failed"] as const) {
        const { lines, kept } = home(platform, labourOver, note);
        assert.deepEqual(lines, card(3, labourFirst));
        assert.partialDeepStrictEqual(kept, { note, savedAt: 1 });
      }
    });
  }

  it("shows the known hours and missing count when hours have no state", () => {
    const { lines, icons } = home(
      "ios",
      backlog([4, null], { count: null, hours: 10 }),
    );
    assert.deepEqual(
      lines,
      card(2, [
        "Work orders · No target set",
        "Labour hours: 4.0 h · 1 missing estimate · target at most 10.0 h · No data",
      ]),
    );
    assert.deepEqual(icons, ["chevron-right"]);
  });
});

describe("the phone's Backlog copy when a limit saves", () => {
  const before = backlog([4], { count: 20, hours: null });
  const after = backlog([4], { count: 1_000_000, hours: null });

  function held() {
    const answers: ((value: session.Backlog) => void)[] = [];
    const store = backlogStore({
      api: {
        read: () =>
          new Promise((done) =>
            answers.push((value) => done({ kind: "ok", value })),
          ),
      },
      now: () => 1,
      onLost: () => assert.fail("no session ends here"),
    });
    return { store, answers };
  }

  it("never keeps the answer to a read sent before the save", async () => {
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const { store, answers } = held();
      const loading = store.load();
      store.settingSaved();
      assert.equal(answers.length, 2);
      for (const i of order) {
        answers[i]?.(i === 0 ? before : after);
        await new Promise((done) => setImmediate(done));
        assert.notDeepEqual(store.read().saved?.value, before);
      }
      assert.equal(await loading, "ok");
      assert.deepEqual(store.read().saved?.value, after);
    }
  });

  it("keeps the filters while the new limits load", async () => {
    const { store, answers } = held();
    const loading = store.load();
    answers[0]?.(before);
    await loading;
    const view = session.filterBacklog(
      session.openingBacklogView,
      "priority",
      "2",
    );
    store.show(view);
    store.settingSaved();
    answers[1]?.(after);
    assert.equal(await store.load(), "ok");
    assert.deepEqual(store.view(), view);
    assert.deepEqual(store.read().saved?.value, after);
  });

  it("asks again for a copy already read, but not for one never opened", async () => {
    const { store, answers } = held();
    store.settingSaved();
    assert.equal(answers.length, 0);
    const loading = store.load();
    answers[0]?.(before);
    await loading;
    store.settingSaved();
    assert.equal(answers.length, 2);
  });
});

describe("the phone's site form when only part of a save lands", () => {
  it("says some changes are saved until the rest are", async () => {
    let limitsAnswer = "failed";
    const done: unknown[] = [];
    const tolerance = {
      edit: { share: 0.2, changed: true },
      dirty: true,
      busy: false,
      attempt: () => {},
      save: async (): Promise<string> => {
        tolerance.edit.changed = false;
        tolerance.dirty = false;
        return "saved";
      },
    };
    const limits = {
      dirty: true,
      valid: true,
      busy: false,
      attempt: () => {},
      save: async (): Promise<string> => {
        limits.dirty = limitsAnswer !== "saved";
        return limitsAnswer;
      },
    };
    const m = mount(world, "sites/SiteForm.tsx", "SiteForm", {
      ...session,
      choices,
      closeAction,
      discard,
      firstRun,
      reduceSiteForm,
      refused,
      saveRequest,
      siteForm,
      siteSaveSteps,
      timeZoneLabel,
      useBack: () => {},
      useBackground: () => "#000",
      useBottomInset: () => 0,
      useSiteLimits: () => limits,
      useSiteTolerance: () => tolerance,
      ...Object.fromEntries(
        [
          "BusyForm",
          "ChoiceField",
          "Field",
          "FieldGroup",
          "Footnote",
          "KeyboardAvoidingView",
          "Note",
          "Picker",
          "ScreenBar",
          "ScrollView",
          "SiteLimits",
          "SiteTolerance",
        ].map((name) => [name, stub(name)]),
      ),
    });
    const show = () => {
      const drawn = m
        .show(() => ({
          start,
          api: {},
          connected: true,
          siteName: "Example Bottling",
          onUnreachable: () => {},
          onDone: (site: unknown) => done.push(site),
          onRefused: () => {},
          onLost: () => {},
          onClose: () => {},
        }))
        .at(-1);
      assert.ok(drawn);
      return drawn;
    };
    const start = editSiteForm({
      id: "s1",
      name: "Example Bottling",
      code: "EX1",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    const notes = (drawn: Drawn) =>
      named(drawn, "Note").map((note) => note.body);
    const save = async (drawn: Drawn) => {
      const button = named(drawn, "ScreenBar")[0]?.trailing as {
        props: { onPress: () => Promise<void> };
      };
      await button.props.onPress();
      return show();
    };

    const opened = show();
    assert.deepEqual(notes(opened), []);
    const partly = await save(opened);
    assert.deepEqual(notes(partly), [siteForm.partlySaved]);
    assert.deepEqual(done, []);

    limitsAnswer = "saved";
    assert.deepEqual(notes(await save(partly)), []);
    assert.deepEqual(done, [null]);
  });
});

describe("the limits an Admin types on the phone", () => {
  const saved = { count: 20, hours: 150 };

  it("sends only the limit that changed, and null for a cleared one", () => {
    assert.deepEqual(limitEdits({}, saved), {
      changes: {},
      problems: {},
      dirty: false,
      valid: true,
    });
    assert.deepEqual(limitEdits({ hours: "" }, saved).changes, { hours: null });
    assert.deepEqual(limitEdits({ count: "25", hours: "150" }, saved).changes, {
      count: 25,
    });
    assert.equal(limitShown({ count: "25" }, saved, "count"), "25");
    assert.equal(limitShown({ count: "25" }, saved, "hours"), "150");
  });

  it("refuses zero and negative limits with a reason", () => {
    const edits = limitEdits({ count: "0", hours: "-1" }, saved);
    assert.deepEqual(edits.problems, {
      count: "not_above_zero",
      hours: "not_above_zero",
    });
    assert.equal(edits.valid, false);
    assert.equal(edits.dirty, true);
  });

  it("tells a lost session, a lost role and no connection apart", () => {
    const refused = (error: string) =>
      limitsFailure({ kind: "refused", error: { error } });
    assert.deepEqual(refused("session_ended"), {
      kind: "lost",
      error: "session_ended",
    });
    assert.equal(refused("role_refused").kind, "refused");
    assert.deepEqual(limitsFailure({ kind: "unreachable" }), {
      kind: "failed",
      words: session.backlogLimitsCopy.unreachable,
    });
  });

  it("reads and saves the open site's limits", async () => {
    const asked: unknown[] = [];
    const api = backlogLimitsApi("https://hum.example.test", "token", "s 1", {
      fetch: async (url, init) => {
        asked.push([init.method, url, init.body]);
        return new Response(JSON.stringify({ count: null, hours: 150 }), {
          status: 200,
        });
      },
    });
    const value = { count: null, hours: 150 };
    assert.deepEqual(await api.read(), { kind: "ok", value });
    assert.deepEqual(await api.save({ count: null }), { kind: "ok", value });
    const path = "https://hum.example.test/api/sites/s%201/backlog-limits";
    assert.deepEqual(asked, [
      ["GET", path, undefined],
      ["PATCH", path, '{"count":null}'],
    ]);
  });
});
