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

const order = (id: string, title: string): session.BacklogOrder => ({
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
      ["pmCompliance", "backlog", "existing"],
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
const listedOrders = (drawn: Drawn) => {
  const measureRows = 1;
  const targetRows = 2;
  return named(drawn, "InfoRow").slice(measureRows + targetRows);
};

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
        "PushedPage",
        "QuietLine",
        "RefreshFailed",
        "Section",
        "Segments",
        "SkeletonRows",
      ].map((name) => [name, stub(name)]),
    ),
  });
  return {
    opened,
    async show({ online = true, covered = false } = {}) {
      const props = {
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
      listedOrders(drawn).map((row) => row.label),
      ["Inspect belt", "Fix guard"],
    );
  });

  it("puts the chosen measure first, and keeps it across an open work order", async () => {
    const page = screen(phone().store);
    const choose = named(await page.show(), "Segments")[0]?.onChange;
    assert.ok(typeof choose === "function");
    choose("hours");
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
    const toggle = (drawn: Drawn) =>
      named(drawn, "Section").find((s) => s.title)?.action as
        | { label: string; onPress: () => void }
        | undefined;
    const all = toggle(await page.show());
    assert.equal(all?.label, "Show missing estimates");
    all?.onPress();
    const missing = await page.show();
    assert.deepEqual(
      listedOrders(missing).map((row) => row.label),
      ["Fix guard"],
    );
    assert.equal(named(missing, "InfoRow")[0]?.label, "2 work orders");
    assert.equal(toggle(missing)?.label, "Show all work orders");

    answers.next = ok(two);
    await page.show({ covered: true });
    const none = await page.show();
    assert.equal(
      listedOrders(none)[0]?.label,
      "Every work order has an estimate",
    );
    toggle(none)?.onPress();
    const back = await page.show();
    assert.equal(listedOrders(back).length, 2);
    assert.equal(toggle(back), undefined);
  });

  it("opens only a work order this phone holds", async () => {
    const page = screen(phone().store);
    const rows = listedOrders(await page.show());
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

  it("labels the work order's way back Backlog, from Home's page and the Reports tab", () => {
    const shell = readFileSync(
      new URL("../src/shell/PhoneShell.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      shell,
      /const backlogView = [\s\S]*?setWorkOrderOpen\(\{\s*kind: "page",\s*id,\s*returnLabel: backlogCopy\.title,\s*\}\)/,
    );
    assert.match(shell, /<BacklogScreen[^>]*\{\.\.\.backlogView\}/);
    assert.match(
      shell,
      /tab === "reports" \? \(\s*backlogView \? \([\s\S]{0,120}<BacklogBody \{\.\.\.backlogView\} \/>/,
    );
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
    const open = listedOrders(drawn)[1]?.onPress;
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
