import assert from "node:assert/strict";
import { it } from "node:test";
import { skipWords } from "../src/pms/model.ts";
import {
  type PmKind,
  pmsListScreen,
  routeEntries,
  routeLineText,
  routeNextDetail,
  routeOrderDetail,
  routeOutcomeText,
  routeRetiredNotes,
  routeRowNext,
  routeRowOrder,
  routeSkipOffer,
  routeStopLines,
} from "../src/pms/route-model.ts";
import { skipPmCycle } from "../src/pms/store.ts";
import {
  assetId,
  checkpointRows,
  names,
  openStore,
  orderRow,
  outcomeRow,
  pmRow,
  ROUTE,
  routesOf,
} from "./route-phone-522-samples.ts";

type Store = ReturnType<typeof openStore>;
const entriesOf = (store: Store, extra: Parameters<typeof routesOf>[1] = {}) =>
  routeEntries(routesOf(store, extra), null);
const one = (store: Store, extra?: Parameters<typeof routesOf>[1]) => {
  const [entry] = entriesOf(store, extra);
  assert.ok(entry);
  return entry;
};
const screen = (store: Store | null, kind: PmKind, query = "", held = true) =>
  pmsListScreen({
    held,
    online: true,
    failed: false,
    entries: [],
    routes: store ? entriesOf(store) : [],
    kind,
    filter: { query, state: "all" },
    may: { build: true, skip: true } as never,
  }).screen;

it("lists routes by kind, and finds one by its location", () => {
  const store = openStore([pmRow()]);
  const all = screen(store, "all");
  assert.equal(all.kind === "list" && all.routes[0]?.node.pm.id, ROUTE);
  assert.equal(all.kind === "list" && all.list, null);
  assert.equal(screen(store, "assets").kind, "no_matches");
  assert.equal(screen(store, "routes", "packaging").kind, "list");
  assert.equal(screen(store, "routes", "boiler").kind, "no_matches");
  assert.equal(screen(store, "routes", "", false).kind, "loading");
  assert.equal(screen(null, "all").kind, "empty");
  store.close();
});

it("gives a row its place, due day, open order and outcome", () => {
  const store = openStore([
    pmRow(),
    orderRow(),
    ...checkpointRows(),
    outcomeRow(700),
  ]);
  const { view } = one(store);
  assert.equal(
    routeLineText(view.pm),
    "Packaging › Line 3 · 4 checkpoints · Every 7 days",
  );
  assert.match(routeRowNext(view), /^Next due Mon \d+ Dec$/);
  assert.match(routeRowOrder(view) ?? "", /^WO-2531 open · due Mon \d+ Dec$/);
  assert.match(
    routeOrderDetail(view) ?? "",
    /^Due Mon \d+ Dec · 0 of 3 checkpoints done$/,
  );
  assert.ok(view.pm.last_outcome);
  const said = routeOutcomeText(view.pm.last_outcome, view.pm.stops);
  assert.deepEqual(said.pill, {
    label: "2 of 3 on time",
    tone: "amber",
    icon: "warning",
  });
  assert.equal(said.detail, "1 late");
  assert.match(said.history ?? "", /Air Compressor AC-2/);
  store.close();
});

it("says when the next cycle is and on which weekday", () => {
  const store = openStore([pmRow()]);
  const { view } = one(store);
  assert.equal(routeNextDetail(view, "2026-12-12"), "In 2 days · every Monday");
  assert.equal(routeNextDetail(view, "2026-12-14"), "Today · every Monday");
  assert.equal(routeNextDetail(view, "2026-12-15"), "1 day ago · every Monday");
  store.close();
});

it("pauses, with nothing to skip, when every asset is paused", () => {
  const store = openStore([pmRow()]);
  const entry = one(store, {
    assets: names(store).assets.map((a) => ({
      ...a,
      state: "in_storage" as const,
    })),
  });
  assert.equal(entry.view.state, "paused");
  assert.equal(routeRowNext(entry.view), "No next due");
  assert.equal(
    routeNextDetail(entry.view, "2026-12-12"),
    "Resumes when an asset is back in service",
  );
  assert.equal(routeSkipOffer(entry, { skip: true }), null);
  store.close();
});

it("offers Skip cycle by role until this phone holds a skip", () => {
  const store = openStore([pmRow()]);
  const entry = one(store);
  const target = routeSkipOffer(entry, { skip: true });
  assert.ok(target);
  assert.equal(target.due_on, "2026-12-14");
  assert.match(skipWords(target).question, /14 Dec 2026/);
  assert.equal(routeSkipOffer(entry, { skip: false }), null);
  assert.ok(skipPmCycle(store, ROUTE, target, "Changeover", false).ok);
  assert.equal(routeSkipOffer(one(store), { skip: true }), null);
  store.close();
});

it("numbers the live stops in walk order and notes a Retired one", () => {
  const store = openStore([pmRow()]);
  const { view } = one(store, {
    assets: names(store).assets.map((a) =>
      a.id === assetId(2) ? { ...a, state: "retired" as const } : a,
    ),
    retiredAt: new Map([[assetId(2), "2026-12-02T15:00:00.000Z"]]),
  });
  assert.deepEqual(
    routeStopLines(view.pm).map((s) => [s.number, s.code, s.paused, s.work]),
    [
      [1, "CV-1", false, "No steps or readings"],
      [2, "LB-3", true, "No steps or readings"],
      [3, "GB-4", false, "No steps or readings"],
    ],
  );
  assert.deepEqual(routeRetiredNotes(view.pm, "America/Chicago"), [
    {
      id: assetId(2),
      title: "Air Compressor AC-2 was retired and dropped from this route",
      day: "Wed 2 Dec",
    },
  ]);
  store.close();
});

it("says After completion on a Floating route while its order is open", () => {
  const store = openStore([
    pmRow({ mode: "floating", next_due_on: null }),
    orderRow(),
    ...checkpointRows(),
  ]);
  const { view } = one(store);
  assert.equal(routeRowNext(view), "After completion");
  assert.match(routeRowOrder(view) ?? "", /^WO-2531 open · due Mon \d+ Dec$/);
  assert.match(routeOrderDetail(view) ?? "", /^Due Mon \d+ Dec · /);
  store.close();
});
