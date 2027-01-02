import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import { askPmFilters, askPmNote } from "../src/ask/pm-scope.ts";
import {
  type AskReview,
  askOrderDraft,
  askReviewStands,
  askScopeHere,
  askWholeSite,
} from "../src/ask/session.ts";
import { headerLayout } from "../src/shell/layout.ts";
import { orderAtRest } from "../src/shell/pm-trail.ts";
import { syncPill } from "../src/shell/sync.ts";
import { codeOf } from "../src/work-orders/model.ts";
import {
  recordBarControls,
  recordBarFit,
} from "../src/work-orders/record-view.ts";
import type { WorkOrderOpen } from "../src/work-orders/WorkOrdersScreen";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

const noop = () => {};
const phone = (over: Partial<World> = {}): World => ({
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced", ago: "just-now" },
  ...over,
});
const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const named = (drawn: Drawn | undefined, name: string) =>
  (drawn?.parts ?? []).filter(
    (p) =>
      (typeof p.type === "function" ? p.type.name : p.type) === name &&
      !p.path.includes("/MeasureLayer"),
  );
const called = (fn: unknown, ...args: unknown[]) => {
  assert.ok(typeof fn === "function");
  fn(...args);
};

const draft = {
  source: { id: "wo-1", code: "WO-0001", title: "Replace seal" },
  title: "Check the seal",
  asset_id: "as-1",
  location_id: null,
};
const reviewOf = (saved = noop): AskReview => ({
  draft,
  reader: "planner here",
  saved,
});

describe("what Ask Hum is asked about", () => {
  const none = { order: null, report: null, filters: undefined, asset: null };

  it("is the job on top, then the report, then the asset, then the site", () => {
    const all = { ...none, order: "wo-1", asset: "as-1" };
    assert.deepEqual(askScopeHere({ ...all, report: "backlog" }), {
      source: "work_order",
      id: "wo-1",
    });
    assert.deepEqual(
      askScopeHere({ ...all, order: null, report: "backlog" }),
      askWholeSite("backlog"),
    );
    assert.deepEqual(askScopeHere({ ...all, order: null }), {
      source: "asset",
      id: "as-1",
    });
    assert.deepEqual(askScopeHere(none), askWholeSite("home"));
  });

  it("keeps a report's own filters", () => {
    const { filters } = session.filterBacklog(
      session.openingBacklogView,
      "priority",
      "1",
    );
    assert.deepEqual(askScopeHere({ ...none, report: "reports", filters }), {
      source: "reports",
      filters,
      from: null,
    });
  });

  it("takes a PM view's asset and location, and names what it leaves out", () => {
    const none = session.openingPmComplianceView.filters;
    const both = { ...none, asset: "as-1", location: "loc-1" };
    assert.deepEqual(askPmFilters(both), {
      ...session.openingBacklogView.filters,
      asset: "as-1",
      location: "loc-1",
    });
    const scope =
      "Ask Hum answers about Backlog jobs now, not PM compliance or this report’s dates.";
    assert.equal(askPmNote(none), scope);
    assert.equal(askPmNote(both), scope);
    assert.equal(
      askPmNote({ ...both, crew: "none", plan: "pm-1" }),
      `${scope} It doesn’t use these filters: Crew, PM.`,
    );

    const unplaced = { ...none, location: "none" };
    assert.deepEqual(
      askPmFilters(unplaced),
      session.openingBacklogView.filters,
    );
    assert.equal(
      askPmNote(unplaced),
      `${scope} It doesn’t use these filters: Location.`,
    );
  });

  it("follows the PM report's filters while it is open", () => {
    const shell = readFileSync(
      new URL("../src/shell/PhoneShell.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      shell,
      /filters:\s*customOpen \|\| costOpen\s*\? undefined\s*: complianceOpen\s*\? askPmFilters\(complianceFilters\)\s*: backlog\?\.view\(\)\.filters,/,
    );
    assert.match(
      shell,
      /<PmComplianceReport[\s\S]*?onFilters=\{setComplianceFilters\}/,
    );
    assert.match(
      shell,
      /if \(!complianceOpen\) setComplianceFilters\(wholeSiteFilters\);/,
    );
    assert.match(
      shell,
      /<AskHumPanel[\s\S]*?note=\{\s*complianceOpen && askHere\.source === "reports"\s*\? askPmNote\(complianceFilters\)/,
    );
  });
});

describe("an open sheet when the page under it changes", () => {
  it("steps aside for another page, and stays while the page is the same", () => {
    let left = 0;
    const ask = {
      place: "sheet",
      session: { leave: () => left++, pageIs: noop },
    };
    const probe = mount(
      phone(),
      "../test/ask-page-probe.tsx",
      "AskPageProbe",
      {},
      ["ask/AskHum.tsx"],
    );
    const show = (here: session.AskScope, screen = "assets") =>
      probe.show(() => ({ ask, here, screen }));
    show({ source: "asset", id: "as-1" });
    show({ source: "asset", id: "as-1" });
    assert.equal(left, 0);
    show({ source: "work_order", id: "wo-1" });
    assert.equal(left, 1);
    show(askWholeSite("home"), "home");
    assert.equal(left, 2);
    show(askWholeSite("home"), "inbox");
    assert.equal(left, 3, "another tab with the same scope");
    ask.place = "strip";
    show({ source: "asset", id: "as-1" });
    assert.equal(left, 3);
  });
});

describe("Ask Hum in the bars", () => {
  const site = { code: "D02", name: "Dunmore Works" };
  const extra = {
    currentSite: () => site,
    header: { hum: "Hum", scan: "Scan a label", siteChip: () => "Site" },
    HumMarkTile: () => h("View", { style: { width: 28, height: 28 } }),
    humMarkTiles: session.humMarkTiles,
  };
  const AskButton = () => h("View", { style: { width: 36, height: 36 } });

  const headerBar = (world: World, registerAdd = false) => {
    const crowded: boolean[] = [];
    const drawn = mount(world, "shell/PhoneShell.tsx", "HeaderBar", extra)
      .show(() => ({
        session: { person: { initials: "MO" } },
        onOpenSheet: noop,
        onScan: noop,
        registerAdd: registerAdd
          ? { label: "Add", onPress: noop, icon: "plus" }
          : null,
        ask: {
          trigger: (tight: boolean) => {
            crowded.push(tight);
            return h(AskButton);
          },
        },
      }))
      .at(-1);
    return { drawn, crowded: crowded.at(-1) };
  };

  it("keeps Ask Hum and Scan on the header, tight beside sync or Add", () => {
    const quiet = headerBar(phone());
    assert.equal(quiet.crowded, false);
    assert.equal(named(quiet.drawn, "AskButton").length, 1);
    assert.ok(
      named(quiet.drawn, "Press").some((p) => p.props.label === "Scan a label"),
    );
    assert.equal(headerBar(phone(), true).crowded, true);
    const queued = headerBar(phone({ sync: { kind: "queued", count: 2 } }));
    assert.equal(queued.crowded, true);
    assert.equal(named(queued.drawn, "BarPill").length, 1);
  });

  it("gives the sync pill less room beside Ask Hum", () => {
    const at = {
      platform: "ios",
      fontScale: 1,
      siteCode: "D02",
      pillLabel: "Synced · Just now",
    } as const;
    const narrowest = (ask: boolean) => {
      let windowWidth = 320;
      while (headerLayout({ ...at, windowWidth, ask }).pill !== "full")
        windowWidth += 1;
      return windowWidth;
    };
    assert.ok(narrowest(true) > narrowest(false));
  });

  for (const platform of ["ios", "android"] as const)
    it(`${platform}: puts Ask Hum before More on an asset's bar, inside it`, () => {
      const world = phone({
        platform,
        width: 360,
        sync: { kind: "queued", count: 2 },
      });
      const fit = recordBarFit({
        platform,
        fontScale: world.fontScale,
        width: world.width,
        code: "PMP-204",
        pill: syncPill(world.sync),
        ask: true,
        more: true,
      });
      const drawn = mount(world, "work-orders/RecordBar.tsx", "RecordBar", {
        recordBarControls,
        t: (key: string) => key,
      })
        .show(() => ({
          code: "PMP-204",
          fit,
          back: { label: "Main Pump Bay", onPress: noop },
          ask: h(AskButton),
          onSections: noop,
          onMore: noop,
        }))
        .at(-1);
      const [ask] = named(drawn, "AskButton");
      const [more] = named(drawn, "MoreControl");
      assert.ok(ask && more);
      const moreAt = frame(more.node);
      assert.ok(frame(ask.node).x < moreAt.x);
      assert.ok(moreAt.x + moreAt.width <= world.width);
    });
});

describe("Ask Hum from the Backlog change", () => {
  const backlog = (as_of: string): session.Backlog => ({
    state: "available",
    site_id: "s1",
    as_of,
    definition: "Definition words.",
    orders: [],
    limits: { count: null, hours: null },
  });
  const before = "2026-12-15T15:00:00.000Z";
  const after = "2026-12-22T15:00:00.000Z";
  const store = {
    load: async () => "ok",
    read: () => ({
      saved: {
        value: {
          before: backlog(before),
          after: backlog(after),
          insight: { ai: true, hidden: false, offered: true },
        },
        savedAt: 1,
      },
      status: "ok",
    }),
    panel: () => ({ view: null, work: null, causes: null, followUp: null }),
  };
  const row = (online: boolean) => {
    const asked: unknown[] = [];
    const drawn = mount(
      phone(),
      "backlog/BacklogChangeSection.tsx",
      "BacklogChangeSection",
      {
        ...session,
        codeOf,
        usePad: () => ({}),
        useComplianceStore: noop,
        InfoRow: stub("InfoRow"),
        Section: stub("Section"),
      },
    )
      .show(() => ({
        store,
        timeZone: "America/Chicago",
        online,
        covered: false,
        openable: null,
        onOpenOrder: noop,
        onAskHum: (dates: unknown) => asked.push(dates),
      }))
      .at(-1);
    const rows = named(drawn, "InfoRow").filter(
      (p) => p.props.label === session.backlogChangeCopy.askHum,
    );
    assert.equal(rows.length, 1);
    return { asked, onPress: rows[0]?.props.onPress };
  };

  it("starts on both dates the change shows, and rests offline", () => {
    const { asked, onPress } = row(true);
    called(onPress);
    assert.deepEqual(asked, [{ from: before, to: after }]);
    assert.equal(row(false).onPress, undefined);
  });
});

describe("reviewing a drafted follow-up", () => {
  const page: WorkOrderOpen = { kind: "page", id: "wo-1", fromToday: true };
  const form = (saved = noop) => {
    const opened: unknown[] = [];
    const drawn = mount(
      phone(),
      "work-orders/WorkOrdersScreen.tsx",
      "WorkOrderScreens",
      {
        WorkOrderForm: stub("WorkOrderForm"),
        words: { createdToast: "Created" },
        useCloseOutRead: () => null,
      },
    )
      .show(() => ({
        data: { orders: [] },
        open: {
          kind: "new",
          fromAsk: { review: reviewOf(saved), back: page },
        },
        ask: null,
        onOpen: (open: unknown) => opened.push(open),
        onClose: noop,
        onMessage: noop,
      }))
      .at(-1);
    const props = named(drawn, "WorkOrderForm")[0]?.props;
    assert.ok(props);
    return { opened, props };
  };

  it("fills the create form, and Cancel returns without saving", () => {
    let saves = 0;
    const { opened, props } = form(() => saves++);
    assert.equal(props.askDraft, draft);
    called(props.onCancel);
    assert.deepEqual(opened, [page]);
    assert.equal(saves, 0);
  });

  it("drops the draft from the conversation only once it is saved", () => {
    let saves = 0;
    const { opened, props } = form(() => saves++);
    called(props.onSaved, "wo-2");
    assert.equal(saves, 1);
    assert.deepEqual(opened, [{ kind: "page", id: "wo-2" }]);
  });

  it("starts on the job's asset, or leaves one this phone lacks to pick", () => {
    const start = { on: "asset", location_id: null, title: "Check the seal" };
    assert.deepEqual(askOrderDraft(draft, [{ id: "as-1" }]), {
      ...start,
      asset_id: "as-1",
    });
    assert.deepEqual(askOrderDraft(draft, []), { ...start, asset_id: null });
    assert.equal(
      askOrderDraft({ ...draft, asset_id: null, location_id: "loc-1" }, []).on,
      "location",
    );
  });

  it("returns to the job without repeating what it opened with", () => {
    assert.deepEqual(
      orderAtRest({
        kind: "page",
        id: "wo-1",
        fromToday: true,
        action: "hold",
        proposalId: "proposal-2",
        toPickList: true,
      }),
      page,
    );
  });

  it("closes once the reader or their access changes, not when they are offline", () => {
    const minimized: session.AskState = {
      kind: "unverified",
      view: "minimized",
    };
    const now = { reader: "planner here", state: minimized, mayDraft: true };
    const review = reviewOf();
    assert.equal(askReviewStands(review, now), true);
    assert.equal(askReviewStands(review, null), false);
    assert.equal(askReviewStands(review, { ...now, reader: "other" }), false);
    assert.equal(askReviewStands(review, { ...now, mayDraft: false }), false);
    for (const [ended, stands] of [
      ["changed", false],
      ["no_access", false],
      ["ai_off", true],
    ] as const)
      assert.equal(
        askReviewStands(review, { ...now, state: { kind: "closed", ended } }),
        stands,
        ended,
      );
  });
});

it("draws one sheet: in the order page's Modal, or in the shell without one", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const orders = source("work-orders/WorkOrdersScreen.tsx");
  assert.equal(orders.match(/\{ask\?\.panel\}/g)?.length, 1);
  assert.match(orders, /\{ask\?\.panel\}\s*<\/RecordWindow>/);
  const shell = source("shell/PhoneShell.tsx");
  assert.equal(shell.match(/askParts\?\.panel/g)?.length, 1);
  assert.match(shell, /\{openOrderId === null \? askParts\?\.panel : null\}/);
});
