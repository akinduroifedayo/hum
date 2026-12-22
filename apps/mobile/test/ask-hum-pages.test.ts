import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { askScopeHere, askWholeSite } from "../src/ask/session.ts";
import { pmCopy } from "../src/pms/copy.ts";
import { tabLabels } from "../src/shell/copy.ts";
import { type PmsOpen, pmShownIn, showPmAt } from "../src/shell/pm-trail.ts";
import { weekCopy } from "../src/work-orders/week-lock.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

const noop = () => {};
const phone = (platform: World["platform"], width = 390): World => ({
  platform,
  fontScale: 1,
  width,
  sync: { kind: "queued", count: 2 },
});
const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const stubs = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, stub(name)]));
const named = (drawn: Drawn | undefined, name: string) =>
  (drawn?.parts ?? []).filter(
    (p) =>
      (typeof p.type === "function" ? p.type.name : p.type) === name &&
      !p.path.includes("/MeasureLayer"),
  );
const call = (handler: unknown, ...given: unknown[]) => {
  assert.ok(typeof handler === "function");
  handler(...given);
};
const AskButton = () => h("View", { style: { width: 36, height: 36 } });
const ask = { trigger: () => h(AskButton), strip: null, panel: null };

/** One Ask Hum on the bar, before `label` when given, and nothing off screen. */
function fits(drawn: Drawn | undefined, world: World, label?: string) {
  const buttons = named(drawn, "AskButton");
  assert.equal(buttons.length, 1);
  const [button] = buttons;
  assert.ok(button);
  const at = frame(button.node);
  assert.ok(at.x >= 0 && at.x + at.width <= world.width);
  if (label === undefined) return;
  const next = named(drawn, "Press").find((p) => p.props.label === label);
  assert.ok(next, label);
  const nextAt = frame(next.node);
  assert.ok(at.x + at.width <= nextAt.x);
  assert.ok(nextAt.x + nextAt.width <= world.width);
}

describe("what Ask Hum is asked about on a PM", () => {
  const under = {
    order: null,
    report: "backlog",
    filters: undefined,
    asset: "as-tab",
  } as const;

  it("is the PM's asset, under a job and over a report", () => {
    const pm = { ...under, pmAsset: "as-pm" };
    assert.deepEqual(askScopeHere(pm), { source: "asset", id: "as-pm" });
    assert.deepEqual(askScopeHere({ ...pm, order: "wo-1" }), {
      source: "work_order",
      id: "wo-1",
    });
  });

  it("is the page under a route or the PM list", () => {
    assert.deepEqual(
      askScopeHere({ ...under, pmAsset: null }),
      askWholeSite("backlog"),
    );
  });

  it("follows the PM on screen, not the one the screens opened on", () => {
    const list: PmsOpen = { pmId: null, order: null };
    const opened: PmsOpen = { pmId: "pm-1", order: null };
    assert.equal(pmShownIn([]), null);
    assert.equal(pmShownIn([list, opened]), "pm-1");
    const moved = showPmAt([list, opened], 0, "pm-2");
    assert.equal(pmShownIn(moved), "pm-1");
    assert.equal(pmShownIn(moved.slice(0, 1)), "pm-2");
    assert.equal(pmShownIn(showPmAt([opened], 0, null)), null);
  });
});

describe("Ask Hum on the PM screens", () => {
  const entry = { node: { pm: { id: "pm-1" } } };
  const pages = ["PmList", "PmPage", "PmStaleList", "PmForm", "RoutePage"];

  function screens() {
    const shown: (string | null)[] = [];
    const m = mount(phone("ios"), "pms/PmsScreen.tsx", "PmsScreen", {
      ...session,
      pmCopy,
      tabLabels,
      Keyboard: { dismiss: noop },
      withAnswers: (nodes: unknown) => nodes,
      settledSkips: () => ({ now: new Map(), synced: [] }),
      pmEntries: () => [entry],
      routeEntries: () => [],
      useBottomInset: () => 0,
      ...stubs(...pages, "Layer", "Snackbar"),
    });
    const data = {
      siteId: "s1",
      held: true,
      today: "2026-12-14",
      facts: { nodes: [], siteShare: 0.1 },
      routes: [],
      may: { build: true },
    };
    const show = () =>
      m
        .show(() => ({
          data,
          ask,
          onShow: (id: string | null) => shown.push(id),
          startAt: null,
          from: "more",
          onOpenWorkOrder: noop,
          onClose: noop,
        }))
        .at(-1);
    const page = (name: string) => named(show(), name)[0]?.props;
    return { shown, page };
  }

  it("reaches the list, the stale list and a PM, and names the PM shown", () => {
    const { shown, page } = screens();
    assert.equal(page("PmList")?.ask, ask);
    call(page("PmList")?.onStale);
    assert.equal(page("PmStaleList")?.ask, ask);
    call(page("PmStaleList")?.onOpenPm, "pm-1");
    assert.equal(page("PmPage")?.ask, ask);
    call(page("PmPage")?.onBack);
    page("PmList");
    assert.deepEqual(shown, [null, "pm-1", null]);
  });

  it("stays off the PM form, whose draft isn't saved", () => {
    const { page } = screens();
    call(page("PmList")?.onNew);
    const form = page("PmForm");
    assert.ok(form);
    assert.equal(form.ask, undefined);
  });

  for (const platform of ["ios", "android"] as const)
    it(`${platform}: keeps New PM beside it on the list`, () => {
      const world = phone(platform, 360);
      const added: string[] = [];
      const drawn = mount(world, "pms/PmsScreen.tsx", "PmList", {
        ...session,
        pmCopy,
        StyleSheet: {
          absoluteFill: {
            position: "absolute",
            left: 0,
            width: world.width,
            top: 0,
            height: 800,
          },
        },
        fabHeight: 56,
        useBack: noop,
        useBackground: () => "#fff",
        useBottomInset: () => 0,
        pmsListScreen: () => ({ screen: { kind: "loading" }, notice: null }),
        ...stubs("Fab", "ScrollView", "SkeletonRows"),
      })
        .show(() => ({
          ask,
          data: { may: { build: true }, online: true, held: true },
          entries: [],
          routes: [],
          backLabel: tabLabels.more,
          onBack: noop,
          onOpen: noop,
          onNew: () => added.push("new"),
          onStale: noop,
        }))
        .at(-1);
      fits(drawn, world, platform === "ios" ? pmCopy.newPm : undefined);
      const add =
        platform === "ios"
          ? named(drawn, "Press").find((p) => p.props.label === pmCopy.newPm)
          : named(drawn, "Fab")[0];
      call(add?.props.onPress);
      assert.deepEqual(added, ["new"]);
    });
});

describe("Ask Hum on the other pushed bars", () => {
  for (const platform of ["ios", "android"] as const) {
    it(`${platform}: fits on an Inbox item's bar, and leaves it alone without one`, () => {
      const world = phone(platform, 360);
      const bar = (parts: typeof ask | null) =>
        mount(world, "shell/PhoneShell.tsx", "InboxBar")
          .show(() => ({
            back: "Inbox",
            background: "#fff",
            onBack: noop,
            ask: parts,
          }))
          .at(-1);
      fits(bar(ask), world);
      assert.equal(named(bar(ask), "BackControl").length, 1);
      assert.equal(named(bar(null), "AskButton").length, 0);
    });

    it(`${platform}: fits before More on the planner week's bar`, () => {
      const world = phone(platform, 360);
      const bar = (onOptions: (() => void) | null) =>
        mount(world, "work-orders/PlannerWeekScreen.tsx", "WeekBar", {
          t,
          weekCopy,
          WeekOptionsMenu: null,
        })
          .show(() => ({ ask, onClose: noop, onOptions }))
          .at(-1);
      fits(bar(noop), world, weekCopy.options);
      fits(bar(null), world);
    });
  }
});

describe("the shell's Ask Hum wiring", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const shell = source("shell/PhoneShell.tsx");

  it("gives every page the same parts", () => {
    for (const page of [
      "BacklogScreen",
      "PmComplianceReport",
      "PmsScreen",
      "WorkOrderScreens",
    ])
      assert.match(
        shell,
        new RegExp(
          `<${page}\\s+(?:(?:key|data|open|\\{\\.\\.\\.)[^\\n]*\\s+)*ask=\\{askParts\\}`,
        ),
        page,
      );
    assert.equal(
      shell.match(/<MyRequests\s[\s\S]*?ask=\{askParts\}/g)?.length,
      2,
    );
  });

  it("gets Ask Hum, Home and the Reports overview from one sign-in", () => {
    const app = source("SignedIn.tsx");
    for (const prop of [
      "ask={askHum}",
      "phoneHome={phoneHome}",
      "homeOpeners={homeOpeners}",
      "reportsOverview={reportsOverview}",
    ])
      assert.equal(app.split(prop).length, 2, prop);
  });
});
