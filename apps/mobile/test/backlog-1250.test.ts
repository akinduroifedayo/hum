import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import { type BacklogError, backlogApi } from "../src/backlog/api.ts";
import { backlogScope, backlogStore } from "../src/backlog/store.ts";
import {
  pendingText,
  type RoleTodayInput,
  roleTodayOf,
} from "../src/home/role-today.ts";
import type { Slot } from "../src/pm-compliance/store.ts";
import { previewAs } from "../src/shell/session.ts";
import { codeOf } from "../src/work-orders/model.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

type Backlog = session.Backlog;
type Reply = Answer<Backlog, BacklogError>;

const order = (
  id: string,
  title: string,
  over: Partial<session.BacklogOrder> = {},
): session.BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title,
  status: "approved",
  priority: 2,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  asset: { id: "as-1", code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Line 3" }],
  assigned: [],
  ...over,
});
const backlog = (orders: session.BacklogOrder[]): Backlog => ({
  state: "available",
  site_id: "s1",
  as_of: "2026-12-21T15:00:00.000Z",
  definition: "Definition words.",
  orders,
  limits: { count: null, hours: null },
});
const two = backlog([order("1", "Inspect belt"), order("2", "Fix guard")]);
const ok = (value: Backlog): Reply => ({ kind: "ok", value });
const unreachable: Reply = { kind: "unreachable" };
const refused = (error: string): Reply => ({
  kind: "refused",
  error: { error },
});

function phone(first: Reply = ok(two)) {
  const answers = { next: first };
  const lost: string[] = [];
  const store = backlogStore({
    api: { read: async () => answers.next },
    now: () => 1,
    onLost: (error) => lost.push(error),
  });
  return { store, answers, lost };
}

describe("the phone's Backlog copy", () => {
  it("keeps the last answer when a refresh fails", async () => {
    const { store, answers } = phone();
    assert.equal(await store.load(), "ok");
    answers.next = unreachable;
    assert.equal(await store.load(), "failed");
    assert.deepEqual(store.read(), {
      saved: { value: two, savedAt: 1 },
      status: "failed",
    });
  });

  it("never holds a zero for a first read that failed", async () => {
    const { store } = phone(unreachable);
    await store.load();
    assert.deepEqual(store.read(), { saved: null, status: "failed" });
  });

  it("drops its copy when Hum refuses the read", async () => {
    for (const error of ["not_found", "role_refused"]) {
      const { store, answers } = phone();
      await store.load();
      answers.next = refused(error);
      assert.equal(await store.load(), "gone");
      assert.deepEqual(store.read(), { saved: null, status: "gone" });
    }
  });

  it("reports an ended session", async () => {
    const { store, lost } = phone(refused("session_ended"));
    await store.load();
    assert.deepEqual(lost, ["session_ended"]);
  });

  it("ignores an answer that arrives after it closed", async () => {
    const { store } = phone();
    const loading = store.load();
    store.close();
    await loading;
    assert.equal(store.read().saved, null);
  });

  it("reads the open site, and an unavailable answer isn't an empty one", async () => {
    const asked: string[] = [];
    const read = (body: unknown) =>
      backlogApi("https://hum.example.test", "token", "s 1", {
        fetch: (async (url: string | URL | Request) => {
          asked.push(String(url));
          return new Response(JSON.stringify(body), { status: 200 });
        }) as typeof fetch,
      }).read();
    assert.deepEqual(await read(backlog([])), ok(backlog([])));
    assert.notEqual(
      (await read({ ...two, state: "unavailable", reason: "before_history" }))
        .kind,
      "ok",
    );
    assert.equal(asked[0], "https://hum.example.test/api/sites/s%201/backlog");
  });

  it("asks for a change on exact dates, or the last 7 days without any", async () => {
    const asked: string[] = [];
    const { change } = backlogApi("https://hum.example.test", "token", "s1", {
      fetch: async (url) => {
        asked.push(url);
        return Response.json({});
      },
    });
    await change();
    await change({
      from: "2026-12-15T15:00:00.000Z",
      to: "2026-12-22T15:00:00.000Z",
    });
    const path = "https://hum.example.test/api/sites/s1/backlog/change";
    assert.deepEqual(asked, [
      path,
      `${path}?from=2026-12-15T15%3A00%3A00.000Z&to=2026-12-22T15%3A00%3A00.000Z`,
    ]);
  });
});

const input = (
  role: session.Role,
  slot: Slot<Backlog> | null,
  online = true,
  reads = true,
): RoleTodayInput => ({
  shown: {
    rolesAt: { S1: [role] },
    currentSiteCode: "S1",
  } as unknown as session.Session,
  guest: false,
  personId: "p1",
  siteName: "Example Bottling",
  timeZone: "America/Chicago",
  now: new Date("2026-12-21T15:00:00.000Z"),
  may: (action) => reads && action === "readSiteRecords",
  sync: { syncedAt: 1, online, syncError: false },
  backlog: slot,
  workOrders: null,
  requests: null,
});
const saved = (value: Backlog, status: Slot<Backlog>["status"] = "ok") => ({
  saved: { value, savedAt: 1 },
  status,
});
const group = (given: RoleTodayInput) =>
  roleTodayOf(given).sections.find((s) => s.kind === "backlog");

describe("Backlog on a Manager's Home", () => {
  it("shows zero only from a loaded answer", () => {
    assert.partialDeepStrictEqual(group(input("Manager", saved(backlog([])))), {
      state: "ready",
      answer: { orders: [] },
      note: null,
    });
    for (const [status, online, state] of [
      ["idle", true, "loading"],
      ["failed", true, "error"],
      ["idle", false, "unavailable"],
    ] as const)
      assert.partialDeepStrictEqual(
        group(input("Manager", { saved: null, status }, online)),
        { state, answer: null },
      );
    assert.deepEqual(pendingText("backlog", "error"), {
      title: "Couldn’t load Backlog",
      body: null,
      retry: true,
    });
  });

  it("dates the kept copy offline and after a failed refresh", () => {
    assert.partialDeepStrictEqual(
      group(input("Manager", saved(two, "failed"))),
      { state: "offline-cached", note: "failed", savedAt: 1 },
    );
    assert.partialDeepStrictEqual(group(input("Manager", saved(two), false)), {
      state: "offline-cached",
      note: "offline",
      savedAt: 1,
    });
  });

  it("shows only to a Manager who reads site records", () => {
    assert.equal(group(input("Planner", saved(two))), undefined);
    assert.equal(group(input("Manager", saved(two), true, false)), undefined);
    assert.equal(
      group(input("Manager", { saved: null, status: "gone" })),
      undefined,
    );
  });

  it("follows PM compliance and never lifts", () => {
    const today = roleTodayOf({
      ...input("Manager", saved(two)),
      pmCompliance: { saved: null, status: "loading" },
    });
    assert.deepEqual(
      today.sections.map((s) => s.kind),
      ["pmCompliance", "backlog", "site", "existing"],
    );
    assert.equal(today.lift, null);
  });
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
const spokenOrderRows = (drawn: Drawn) =>
  named(drawn, "InfoRow").filter((row) => row.spoken !== undefined);
const call = (handler: unknown, ...given: unknown[]) => {
  assert.ok(typeof handler === "function");
  handler(...given);
};
const titles = (drawn: Drawn) => spokenOrderRows(drawn).map((row) => row.label);
const picker = (drawn: Drawn, label: string) =>
  named(drawn, "Segments").find((segments) => segments.label === label);
const sectionAction = (drawn: Drawn, title: string) =>
  named(drawn, "Section").find((section) => section.title === title)?.action as
    | { label: string; onPress: () => void }
    | undefined;

function screen(
  store: ReturnType<typeof phone>["store"],
  part: "BacklogScreen" | "BacklogBody" = "BacklogScreen",
) {
  const opened: string[] = [];
  const m = mount(world, "backlog/BacklogScreen.tsx", part, {
    ...session,
    codeOf,
    tabLabels: { home: "Home" },
    usePad: () => ({}),
    useComplianceStore: () => {},
    ...Object.fromEntries(
      [
        "InfoRow",
        "Layer",
        "LoadFailed",
        "Note",
        "OfflineLines",
        "OptionSheet",
        "PushedPage",
        "QuietLine",
        "RefreshFailed",
        "SearchEmpty",
        "Section",
        "Segments",
        "SkeletonRows",
      ].map((name) => [name, stub(name)]),
    ),
  });
  return {
    opened,
    async show({
      online = true,
      covered = false,
      backLabel,
      ask,
    }: {
      online?: boolean;
      covered?: boolean;
      backLabel?: string;
      ask?: { trigger: () => unknown; strip: unknown };
    } = {}) {
      const props = {
        backLabel,
        ask,
        store,
        siteName: "Example Bottling",
        timeZone: "America/Chicago",
        online,
        covered,
        openable: new Set(["2"]),
        onOpenOrder: (id: string) => opened.push(id),
        onClose: () => {},
      };
      m.show(() => props);
      await new Promise((done) => setImmediate(done));
      const drawn = m.show(() => props).at(-1);
      assert.ok(drawn);
      return drawn;
    },
  };
}

describe("the phone's Backlog page", () => {
  it("shows the count, definition, refresh and every matching order", async () => {
    const drawn = await screen(phone().store).show();
    const [count] = named(drawn, "InfoRow");
    assert.equal(count?.label, "2 work orders");
    assert.equal(
      count?.detail,
      "Labour hours: 6.0 h · 0 missing estimates · Last refreshed 21 Dec 2026, 09:00",
    );
    assert.equal(
      named(drawn, "Section").find((s) => s.foot)?.foot,
      "Definition words.",
    );
    assert.deepEqual(
      spokenOrderRows(drawn).map((row) => row.label),
      ["Inspect belt", "Fix guard"],
    );
  });

  it("puts the chosen measure first, and keeps it across an open work order", async () => {
    const page = screen(phone().store);
    call(picker(await page.show(), "Show first")?.onChange, "hours");
    await page.show({ covered: true });
    const [first] = named(await page.show(), "InfoRow");
    assert.equal(first?.label, "Labour hours: 6.0 h");
    assert.match(String(first?.detail), /^2 work orders · 0 missing estimates/);
  });

  it("lists the missing estimates without changing the totals", async () => {
    const { store, answers } = phone(
      ok(
        backlog([
          order("1", "Inspect belt"),
          { ...order("2", "Fix guard"), planned_headcount: null },
        ]),
      ),
    );
    const page = screen(store);
    const all = sectionAction(await page.show(), "Matching work orders");
    assert.equal(all?.label, "Show missing estimates");
    call(all?.onPress);
    const missing = await page.show();
    assert.equal(named(missing, "InfoRow")[0]?.label, "2 work orders");
    assert.deepEqual(titles(missing), ["Fix guard"]);
    assert.equal(
      sectionAction(missing, "Missing estimates")?.label,
      "Show all work orders",
    );

    answers.next = ok(two);
    await page.show({ covered: true });
    const none = await page.show();
    assert.deepEqual(titles(none), []);
    assert.equal(
      named(none, "InfoRow").at(-1)?.label,
      "Every work order has an estimate",
    );
    call(sectionAction(none, "Missing estimates")?.onPress);
    const back = await page.show();
    assert.equal(titles(back).length, 2);
    assert.equal(sectionAction(back, "Matching work orders"), undefined);
  });

  it("opens only a work order this phone holds", async () => {
    const page = screen(phone().store);
    const rows = spokenOrderRows(await page.show());
    assert.equal(rows[0]?.onPress, undefined);
    const open = rows[1]?.onPress;
    assert.ok(typeof open === "function");
    open();
    assert.deepEqual(page.opened, ["2"]);
  });

  it("refreshes on return from a work order", async () => {
    const { store, answers } = phone();
    const page = screen(store);
    await page.show();
    await page.show({ covered: true });
    answers.next = ok(backlog([order("2", "Fix guard")]));
    const back = await page.show();
    assert.equal(named(back, "InfoRow")[0]?.label, "1 work order");
  });

  it("tells clear, failed, offline and refused apart", async () => {
    const clear = await screen(phone(ok(backlog([]))).store).show();
    assert.equal(named(clear, "InfoRow")[0]?.label, "0 work orders");
    assert.equal(named(clear, "QuietLine")[0]?.text, "Backlog is clear");

    const failed = await screen(phone(unreachable).store).show();
    assert.equal(named(failed, "InfoRow").length, 0);
    assert.equal(typeof named(failed, "LoadFailed")[0]?.onRetry, "function");

    const offline = await screen(phone().store).show({ online: false });
    assert.equal(named(offline, "InfoRow").length, 0);
    assert.equal(named(offline, "LoadFailed")[0]?.onRetry, undefined);

    const gone = await screen(phone(refused("not_found")).store).show();
    assert.equal(named(gone, "InfoRow").length, 0);
    assert.equal(
      named(gone, "Note")[0]?.title,
      "You can’t see Backlog at this site",
    );
  });

  it("names the tab it opened over on its own way back", async () => {
    const page = screen(phone().store);
    const label = async (backLabel?: string) => {
      const [pushed] = named(await page.show({ backLabel }), "PushedPage");
      assert.ok(pushed);
      return (pushed.back as { label: string }).label;
    };
    assert.equal(await label(), "Home");
    assert.equal(await label("Reports"), "Reports");
  });

  it("keeps Ask Hum on its bar over either tab", async () => {
    const page = screen(phone().store);
    const ask = { trigger: () => "Ask Hum", strip: "Minimized" };
    for (const backLabel of ["Home", "Reports"]) {
      const pages = named(await page.show({ backLabel, ask }), "PushedPage");
      assert.equal(pages.length, 1);
      assert.partialDeepStrictEqual(pages[0], {
        back: { label: backLabel },
        trailing: "Ask Hum",
        underBar: "Minimized",
      });
    }
  });

  it("labels the work order's way back Backlog, or Reports from the overview", () => {
    const shell = readFileSync(
      new URL("../src/shell/PhoneShell.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      shell,
      /const backlogView = [\s\S]*?setWorkOrderOpen\(\{\s*kind: "page",\s*id,\s*returnLabel: backlogOpen \? backlogCopy\.title : tabLabels\.reports,\s*\}\)/,
    );
    assert.match(
      shell,
      /<BacklogScreen[^>]*\{\.\.\.backlogView\}[^>]*backLabel=\{\s*workReportOpen\s*\? sessionText\("session\.work-report\.title"\)\s*: tabLabels\[tab\]\s*\}/,
    );
  });
});

describe("the phone's Backlog filters and presentations", () => {
  const mixed = backlog([
    order("1", "Inspect belt", {
      priority: 1,
      assigned: [{ id: "p-1", name: "Dana Reyes" }],
    }),
    order("2", "Fix guard"),
  ]);
  const filterRow = (drawn: Drawn, label: string) =>
    named(drawn, "InfoRow").find((row) => row.label === label);

  it("filters from a list, says what's chosen, and restores all on clear", async () => {
    const page = screen(phone(ok(mixed)).store);
    call(filterRow(await page.show(), "Assigned to")?.onPress);
    const [sheet] = named(await page.show(), "OptionSheet");
    assert.equal(sheet?.title, "Assigned to");
    call(sheet?.onPick, "p-1");

    const filtered = await page.show();
    assert.equal(named(filtered, "OptionSheet").length, 0);
    assert.equal(filterRow(filtered, "Assigned to")?.detail, "Dana Reyes");
    assert.equal(named(filtered, "InfoRow")[0]?.label, "1 work order");
    assert.match(
      String(named(filtered, "InfoRow")[0]?.detail),
      /^Labour hours: 3\.0 h · 0 missing estimates · Targets apply to the whole site · /,
    );
    assert.deepEqual(titles(filtered), ["Inspect belt"]);

    call(sectionAction(filtered, "Filter Backlog")?.onPress);
    assert.deepEqual(titles(await page.show()), ["Inspect belt", "Fix guard"]);
  });

  it("lists missing estimates among the matches, across an open work order and until clear", async () => {
    const { store } = phone(
      ok(
        backlog([
          order("1", "Inspect belt", { priority: 1 }),
          order("2", "Fix guard", { planned_headcount: null }),
          order("3", "Replace seal", { priority: 1, planned_headcount: null }),
        ]),
      ),
    );
    store.show(
      session.filterBacklog(session.openingBacklogView, "priority", "1"),
    );
    const page = screen(store);
    call(picker(await page.show(), "Show first")?.onChange, "hours");
    call(sectionAction(await page.show(), "Matching work orders")?.onPress);

    await page.show({ covered: true });
    const missing = await page.show();
    assert.deepEqual(titles(missing), ["Replace seal"]);
    const [total] = named(missing, "InfoRow");
    assert.equal(total?.label, "Labour hours: 3.0 h");
    assert.match(
      String(total?.detail),
      /^2 work orders · 1 missing estimate · Targets apply to the whole site · /,
    );

    call(sectionAction(missing, "Filter Backlog")?.onPress);
    const cleared = await page.show();
    assert.equal(titles(cleared).length, 3);
    assert.equal(named(cleared, "InfoRow")[0]?.label, "Labour hours: 3.0 h");
  });

  it("offers a clear when nothing matches, not an all-clear", async () => {
    const { store } = phone(ok(mixed));
    store.show(
      session.filterBacklog(session.openingBacklogView, "priority", "4"),
    );
    const page = screen(store);
    const drawn = await page.show();
    assert.equal(named(drawn, "InfoRow")[0]?.label, "0 work orders");
    assert.equal(named(drawn, "QuietLine").length, 0);
    const reset = named(drawn, "SearchEmpty")[0]?.reset as
      | { onPress: () => void }
      | undefined;
    call(reset?.onPress);
    assert.equal(titles(await page.show()).length, 2);
  });

  it("keeps a chosen filter when a refresh empties Backlog, until it's removed", async () => {
    const { store, answers } = phone(ok(mixed));
    const page = screen(store);
    const refresh = async (next: Backlog) => {
      await page.show({ covered: true });
      answers.next = ok(next);
      return page.show();
    };
    const pick = async (id: string) => {
      call(filterRow(await page.show(), "Asset")?.onPress);
      call(named(await page.show(), "OptionSheet")[0]?.onPick, id);
      return page.show();
    };
    const summary = (drawn: Drawn) => named(drawn, "InfoRow")[0];
    const clearText = (drawn: Drawn) =>
      named(drawn, "QuietLine").map((line) => line.text);

    await pick("as-1");
    const emptied = await refresh(backlog([]));
    assert.equal(summary(emptied)?.label, "0 work orders");
    assert.match(
      String(summary(emptied)?.detail),
      /^Labour hours: 0\.0 h · 0 missing estimates · Targets apply to the whole site · /,
    );
    assert.equal(filterRow(emptied, "Asset")?.detail, "Not in Backlog now");
    assert.equal(
      named(emptied, "SearchEmpty")[0]?.title,
      "No work orders match these filters",
    );
    assert.deepEqual(clearText(emptied), []);

    const other = order("3", "Grease capper", {
      asset: { id: "as-2", code: "AST-0002", name: "Capper C-1" },
    });
    const returned = await refresh(
      backlog([order("4", "Replace seal"), other]),
    );
    assert.deepEqual(titles(returned), ["Replace seal"]);

    await refresh(backlog([]));
    const removed = await pick("");
    assert.deepEqual(clearText(removed), ["Backlog is clear"]);
    assert.match(
      String(summary(removed)?.detail),
      /^Labour hours: 0\.0 h · 0 missing estimates · Last refreshed /,
    );
    assert.deepEqual(
      named(removed, "InfoRow")
        .slice(1)
        .map((row) => [row.label, row.detail]),
      [
        ["Work orders", "No target set"],
        ["Labour hours", "No target set"],
      ],
    );
    assert.equal(filterRow(removed, "Asset"), undefined);
    assert.equal(named(removed, "SearchEmpty").length, 0);

    await refresh(mixed);
    await pick("as-1");
    const again = await refresh(backlog([]));
    const reset = named(again, "SearchEmpty")[0]?.reset as
      | { onPress: () => void }
      | undefined;
    call(reset?.onPress);
    assert.deepEqual(clearText(await page.show()), ["Backlog is clear"]);
  });

  it("keeps one count across presentations and opens a bar's records", async () => {
    const page = screen(phone(ok(mixed)).store);
    for (const as of session.backlogPresentations) {
      call(picker(await page.show(), "Show Backlog as")?.onChange, as);
      const drawn = await page.show();
      assert.equal(named(drawn, "InfoRow")[0]?.label, "2 work orders");
      assert.equal(titles(drawn).length, 2);
    }
    assert.match(
      String(spokenOrderRows(await page.show())[0]?.detail),
      /Priority: P1[\s\S]*Labour hours: 3 h[\s\S]*Location: Line 3[\s\S]*Assigned to: Dana Reyes/,
    );

    call(picker(await page.show(), "Show Backlog as")?.onChange, "bars");
    const bars = await page.show();
    const pressable = () =>
      bars.parts.filter((part) => part.type === "Press").map((p) => p.props);
    assert.deepEqual(
      pressable().map((bar) => bar.label),
      ["P1 · 1 work order", "P2 · 1 work order"],
    );
    call(pressable()[0]?.onPress);
    const opened = await page.show();
    assert.deepEqual(titles(opened), ["Inspect belt"]);
    assert.equal(named(opened, "InfoRow")[0]?.label, "2 work orders");
    assert.ok(
      named(opened, "Section").some((s) => s.title === "P1 · 1 work order"),
    );
  });

  it("shares one view between Home's page and the Reports tab, offline too", async () => {
    const { store } = phone(ok(mixed));
    const reports = screen(store, "BacklogBody");
    call(filterRow(await reports.show(), "Priority")?.onPress);
    call(named(await reports.show(), "OptionSheet")[0]?.onPick, "1");
    const home = await screen(store).show({ online: false });
    assert.deepEqual(titles(home), ["Inspect belt"]);
  });

  it("drops the view with the copy when Hum refuses the read", async () => {
    const { store, answers } = phone(ok(mixed));
    await store.load();
    store.show(
      session.filterBacklog(session.openingBacklogView, "assignee", "p-1"),
    );
    answers.next = refused("not_found");
    await store.load();
    assert.deepEqual(store.view(), session.openingBacklogView);
  });
});

describe("Backlog on the Reports tab", () => {
  it("reads nothing until it shows, nor under an open work order", async () => {
    let reads = 0;
    const store = backlogStore({
      api: {
        read: async () => {
          reads += 1;
          return ok(two);
        },
      },
      now: () => 1,
      onLost: () => assert.fail("no session ends here"),
    });
    assert.equal(reads, 0);
    const page = screen(store, "BacklogBody");
    await page.show({ covered: true });
    assert.equal(reads, 0);
    const drawn = await page.show();
    assert.equal(reads, 1);
    assert.equal(named(drawn, "PushedPage").length, 0);
    const open = spokenOrderRows(drawn)[1]?.onPress;
    assert.ok(typeof open === "function");
    open();
    assert.deepEqual(page.opened, ["2"]);
    await page.show({ covered: true });
    assert.equal(reads, 1);
    await page.show();
    assert.equal(reads, 2);
  });

  it("holds a copy only for who may read it, and starts a new one on any change", () => {
    for (const role of session.roles)
      assert.equal(
        backlogScope(previewAs(role), "p1") !== null,
        role !== "Requester",
        role,
      );
    const viewer = previewAs("Viewer");
    assert.equal(backlogScope(null, "p1"), null);
    assert.equal(
      backlogScope({ ...viewer, guest: { ends_on: "2026-12-31" } }, "p1"),
      null,
    );
    const other = viewer.sites.find((s) => s.code !== viewer.currentSiteCode);
    assert.ok(other);
    const scopes = [
      backlogScope(viewer, "p1"),
      backlogScope(viewer, "p2"),
      backlogScope(previewAs("Planner"), "p1"),
      backlogScope({ ...viewer, currentSiteCode: other.code }, "p1"),
    ];
    assert.ok(scopes.every((scope) => scope !== null));
    assert.equal(new Set(scopes).size, scopes.length);
  });
});
