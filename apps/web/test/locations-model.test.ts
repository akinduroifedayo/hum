import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LocationRow } from "@hum/session";
import {
  draftColumns,
  type LocationsEvent,
  type LocationsState,
  locationsReducer,
  MATCH_LIMIT,
  moveRows,
  openLocations,
  saveStarted,
  visibleRows,
  writeRequest,
} from "../src/locations-model.ts";

const SITE = "site-d02";
const SITE_NAME = "Dallas Plant 02";

let next = 0;
function loc(name: string, parent: string | null, id = name): LocationRow {
  next++;
  return {
    id,
    site_id: SITE,
    parent_id: parent,
    name,
    code: `LOC-${String(next).padStart(4, "0")}`,
    version: 1,
    updated_at: "2026-12-03T15:00:00.000Z",
  };
}

// Packaging Hall > Line 3 > Infeed > Drive Unit; Packaging Hall > Line 4; Utilities
const rows = [
  loc("Packaging Hall", null, "hall"),
  loc("Line 3", "hall", "line3"),
  loc("Infeed", "line3", "infeed"),
  loc("Drive Unit", "infeed", "drive"),
  loc("Line 4", "hall", "line4"),
  loc("Utilities", null, "util"),
];

function run(state: LocationsState, ...events: LocationsEvent[]) {
  return events.reduce(locationsReducer, state);
}

function loaded(mayEdit = true, list = rows): LocationsState {
  return run(openLocations(SITE), {
    type: "list_answered",
    siteId: SITE,
    result: { ok: true, value: { locations: list, may_edit: true } },
    roleMayEdit: mayEdit,
  });
}

const names = (s: LocationsState) =>
  visibleRows(s, SITE_NAME).map((r) => `${"  ".repeat(r.depth)}${r.name}`);

const answer = (row: LocationRow): LocationsEvent => ({
  type: "write_answered",
  siteVisit: 0,
  result: { ok: true, value: row },
});

describe("loading the tree", () => {
  it("opens on the site with its locations shown, editing only when the server and the role both allow it", () => {
    const s = loaded();
    assert.equal(s.selected, null);
    assert.deepEqual(names(s), [SITE_NAME, "  Packaging Hall", "  Utilities"]);
    assert.equal(s.load.kind === "loaded" && s.load.mayEdit, true);
    const tech = loaded(false);
    assert.equal(tech.load.kind === "loaded" && tech.load.mayEdit, false);
  });

  it("shows a failed first load, asks again on Try again, and keeps a loaded tree when a reload fails", () => {
    const failed = run(openLocations(SITE), {
      type: "list_answered",
      siteId: SITE,
      result: { ok: false, error: { error: "no_connection" } },
      roleMayEdit: true,
    });
    assert.deepEqual(failed.load, {
      kind: "failed",
      failure: { error: "no_connection" },
    });
    const retry = run(failed, { type: "reload" });
    assert.equal(retry.load.kind, "loading");
    assert.equal(retry.loadCount, failed.loadCount + 1);

    const kept = run(loaded(), {
      type: "list_answered",
      siteId: SITE,
      result: { ok: false, error: { error: "no_connection" } },
      roleMayEdit: true,
    });
    assert.equal(kept.load.kind, "loaded");
  });

  it("ignores an answer for a site that is no longer open and starts fresh on a new site", () => {
    const other = run(openLocations("site-t01"), {
      type: "list_answered",
      siteId: SITE,
      result: { ok: true, value: { locations: rows, may_edit: true } },
      roleMayEdit: true,
    });
    assert.equal(other.load.kind, "loading");
    const moved = run(loaded(), { type: "site_opened", siteId: "site-t01" });
    assert.equal(moved.load.kind, "loading");
    assert.equal(moved.siteId, "site-t01");
  });
});

it("keeps a new save in progress when an earlier visit to the same site answers", () => {
  const start = (s: LocationsState, id: string) =>
    run(
      s,
      { type: "add_started", parent: null, id },
      { type: "draft_edited", name: id },
      { type: "submitted", online: true },
    );
  const listAgain = run(
    start(loaded(), "Old draft"),
    { type: "site_opened", siteId: "site-t01" },
    { type: "site_opened", siteId: SITE },
    {
      type: "list_answered",
      siteId: SITE,
      result: { ok: true, value: { locations: rows, may_edit: true } },
      roleMayEdit: true,
    },
  );
  const current = start(listAgain, "New draft");
  assert.equal(current.edit.kind === "adding" && current.edit.phase, "saving");
  assert.equal(run(current, answer(loc("Old draft", null))), current);
  const saved = run(current, {
    type: "write_answered",
    siteVisit: current.siteVisit,
    result: { ok: true, value: loc("New draft", null) },
  });
  assert.equal(saved.edit.kind, "none");
});

describe("browsing the tree", () => {
  it("uses numeric location code order in the tray and the contents", () => {
    const s = loaded(true, [
      { ...loc("Alley", null), code: "LOC-10000" },
      { ...loc("Cell", null), code: "LOC-0015" },
      { ...loc("Zebra", null), code: "LOC-0007" },
    ]);
    assert.deepEqual(names(s), [SITE_NAME, "  Zebra", "  Cell", "  Alley"]);
    assert.ok(s.load.kind === "loaded");
    assert.deepEqual(
      s.load.tree.children(null).map((r) => r.code),
      ["LOC-0007", "LOC-0015", "LOC-10000"],
    );
  });

  it("draws only open branches and opens or closes one on toggle", () => {
    const s = run(loaded(), { type: "toggled", id: "hall" });
    assert.deepEqual(names(s), [
      SITE_NAME,
      "  Packaging Hall",
      "    Line 3",
      "    Line 4",
      "  Utilities",
    ]);
    assert.deepEqual(names(run(s, { type: "toggled", id: "hall" })), [
      SITE_NAME,
      "  Packaging Hall",
      "  Utilities",
    ]);
  });

  it("moves with the arrow keys the way a tree does", () => {
    let s = loaded();
    s = run(s, { type: "tree_key", key: "ArrowDown" });
    assert.equal(s.selected, "hall");
    s = run(s, { type: "tree_key", key: "ArrowRight" });
    assert.ok(s.expanded.has("hall"), "→ opens a closed branch");
    assert.equal(s.selected, "hall");
    s = run(s, { type: "tree_key", key: "ArrowRight" });
    assert.equal(
      s.selected,
      "line3",
      "→ on an open branch goes to its first child",
    );
    s = run(s, { type: "tree_key", key: "ArrowLeft" });
    assert.equal(s.selected, "hall", "← on a closed row goes to its parent");
    s = run(s, { type: "tree_key", key: "ArrowLeft" });
    assert.ok(!s.expanded.has("hall"), "← closes an open branch");
    s = run(s, { type: "tree_key", key: "End" });
    assert.equal(s.selected, "util");
    s = run(s, { type: "tree_key", key: "ArrowDown" });
    assert.equal(s.selected, "util", "stays put at the bottom");
    s = run(s, { type: "tree_key", key: "Home" });
    assert.equal(s.selected, null);
  });

  it("searches names and codes over the whole site, showing each match with its ancestors", () => {
    const s = run(loaded(), { type: "query_changed", query: "drive" });
    assert.deepEqual(names(s), [
      SITE_NAME,
      "  Packaging Hall",
      "    Line 3",
      "      Infeed",
      "        Drive Unit",
    ]);
    const match = visibleRows(s, SITE_NAME).filter((r) => r.match);
    assert.deepEqual(
      match.map((r) => r.id),
      ["drive"],
    );
    const byCode = run(loaded(), {
      type: "query_changed",
      query: rows[5]?.code.toLowerCase() ?? "",
    });
    assert.deepEqual(names(byCode), [SITE_NAME, "  Utilities"]);
    const none = run(loaded(), { type: "query_changed", query: "PMP-9921" });
    assert.deepEqual(visibleRows(none, SITE_NAME), []);
    assert.equal(none.search?.total, 0);
    const cleared = run(none, { type: "query_changed", query: "  " });
    assert.equal(cleared.search, null);
    const picked = run(
      loaded(),
      { type: "query_changed", query: "drive" },
      { type: "selected", id: "drive" },
      { type: "query_changed", query: "" },
    );
    assert.ok(
      names(picked).includes("        Drive Unit"),
      "clearing the search keeps the picked location in view",
    );
  });

  it("draws at most the match limit and says how many more there are", () => {
    const many = Array.from({ length: MATCH_LIMIT + 50 }, (_, i) =>
      loc(`Bay ${i}`, null, `bay${i}`),
    );
    const s = run(loaded(true, many), { type: "query_changed", query: "bay" });
    assert.equal(s.search?.total, MATCH_LIMIT + 50);
    assert.equal(visibleRows(s, SITE_NAME).length, MATCH_LIMIT + 1);
  });
});

describe("adding a location", () => {
  const start: LocationsEvent = {
    type: "add_started",
    parent: "line3",
    id: "new-1",
  };

  it("refuses a blank name with the shared rule and keeps the field open", () => {
    const s = run(loaded(), start, { type: "submitted", online: true });
    assert.deepEqual(s.edit.kind === "adding" && s.edit.problem, {
      kind: "name",
      problem: "blank",
    });
  });

  it("keeps the typed name with no connection and lets it go again once back", () => {
    const typed = run(loaded(), start, {
      type: "draft_edited",
      name: "  Spares Cage ",
    });
    const offline = run(typed, { type: "submitted", online: false });
    assert.equal(offline.edit.kind, "adding");
    assert.deepEqual(offline.edit.kind === "adding" && offline.edit.problem, {
      kind: "no_connection",
    });
    assert.equal(
      offline.edit.kind === "adding" && offline.edit.name,
      "  Spares Cage ",
    );
    const back = run(offline, { type: "reconnected" });
    assert.equal(back.edit.kind !== "none" && back.edit.problem, null);
  });

  it("sends the trimmed name with the id made when it opened, even on a retry", () => {
    const typed = run(loaded(), start, {
      type: "draft_edited",
      name: " Spares Cage ",
    });
    const sending = run(typed, { type: "submitted", online: true });
    assert.ok(saveStarted(typed, sending));
    assert.deepEqual(writeRequest(sending), {
      kind: "create",
      siteId: SITE,
      body: { id: "new-1", name: "Spares Cage", parent_id: "line3" },
    });
    const dropped = run(sending, {
      type: "write_answered",
      siteVisit: 0,
      result: { ok: false, error: { error: "no_connection" } },
    });
    const again = run(dropped, { type: "submitted", online: true });
    assert.equal(writeRequest(again)?.kind, "create");
    assert.deepEqual(
      writeRequest(again)?.kind === "create" && writeRequest(again),
      writeRequest(sending),
    );
  });

  it("puts the server's row, with its code, into the tree and keeps the selection", () => {
    const selected = run(loaded(), { type: "selected", id: "line3" });
    const sending = run(
      selected,
      start,
      { type: "draft_edited", name: "Spares Cage" },
      { type: "submitted", online: true },
    );
    const done = run(
      sending,
      answer({ ...loc("Spares Cage", "line3", "new-1"), code: "LOC-0218" }),
    );
    assert.equal(done.edit.kind, "none");
    assert.equal(done.selected, "line3");
    assert.ok(done.expanded.has("line3"));
    assert.ok(names(done).includes("      Spares Cage"));
    assert.equal(
      done.load.kind === "loaded" && done.load.tree.get("new-1")?.code,
      "LOC-0218",
    );
  });

  it("shows the server's field problem under the name", () => {
    const sending = run(
      loaded(),
      start,
      { type: "draft_edited", name: "x" },
      { type: "submitted", online: true },
    );
    const refused = run(sending, {
      type: "write_answered",
      siteVisit: 0,
      result: {
        ok: false,
        error: { error: "invalid", field: "name", problem: "too_long" },
      },
    });
    assert.deepEqual(refused.edit.kind === "adding" && refused.edit.problem, {
      kind: "name",
      problem: "too_long",
    });
  });

  it("can't start for a person who may not edit", () => {
    assert.equal(run(loaded(false), start).edit.kind, "none");
  });
});

describe("renaming", () => {
  it("closes without a request when the name didn't change", () => {
    const s = run(
      loaded(),
      { type: "rename_started", id: "line3" },
      { type: "draft_edited", name: " Line 3 " },
      { type: "submitted", online: true },
    );
    assert.equal(s.edit.kind, "none");
  });

  it("sends only the new name and shows the answer", () => {
    const sending = run(
      loaded(),
      { type: "rename_started", id: "line3" },
      { type: "draft_edited", name: "Line 3 North" },
      { type: "submitted", online: true },
    );
    assert.deepEqual(writeRequest(sending), {
      kind: "edit",
      id: "line3",
      body: { name: "Line 3 North" },
    });
    const done = run(
      sending,
      answer({ ...rows[1], name: "Line 3 North", version: 2 } as LocationRow),
    );
    assert.equal(
      done.load.kind === "loaded" && done.load.tree.get("line3")?.name,
      "Line 3 North",
    );
  });
});

describe("moving", () => {
  const moving = () => run(loaded(), { type: "move_started", id: "line3" });

  it("lists the site, the top places and the branch it sits in, blocking itself and what is inside it", () => {
    const s = moving();
    if (s.load.kind !== "loaded") throw new Error("not loaded");
    const list = moveRows(s.load.tree, SITE_NAME, "line3", undefined, "");
    assert.deepEqual(
      list.map((r) => [r.name, r.indent, r.blocked, r.here]),
      [
        [SITE_NAME, 0, null, false],
        ["Packaging Hall", 1, null, true],
        ["Line 3", 2, "self", false],
        ["Line 4", 2, null, false],
        ["Utilities", 1, null, false],
      ],
    );
    const found = moveRows(s.load.tree, SITE_NAME, "line3", undefined, "in");
    assert.deepEqual(
      found.map((r) => [r.name, r.blocked]),
      [
        ["Packaging Hall", null],
        ["Line 3", "self"],
        ["Infeed", "inside"],
        ["Line 4", null],
      ],
    );
  });

  it("shows what is inside a picked place", () => {
    const s = moving();
    if (s.load.kind !== "loaded") throw new Error("not loaded");
    const list = moveRows(s.load.tree, SITE_NAME, "infeed", "util", "");
    assert.ok(list.some((r) => r.name === "Utilities"));
    const withDrive = moveRows(s.load.tree, SITE_NAME, "drive", "line3", "");
    assert.ok(withDrive.some((r) => r.name === "Infeed" && r.indent === 3));
  });

  it("won't pick a place inside the location, and closes when the place is where it already is", () => {
    const s = run(moving(), { type: "move_chosen", parent: "infeed" });
    assert.equal(s.edit.kind === "moving" && s.edit.choice, null);
    const same = run(
      moving(),
      { type: "move_chosen", parent: "hall" },
      { type: "submitted", online: true },
    );
    assert.equal(same.edit.kind, "none");
  });

  it("sends the new parent and keeps the selection on the moved location", () => {
    const sending = run(
      loaded(),
      { type: "selected", id: "line3" },
      { type: "move_started", id: "line3" },
      { type: "move_chosen", parent: null },
      { type: "submitted", online: true },
    );
    assert.deepEqual(writeRequest(sending), {
      kind: "edit",
      id: "line3",
      body: { parent_id: null },
    });
    const done = run(
      sending,
      answer({ ...rows[1], parent_id: null } as LocationRow),
    );
    assert.equal(done.selected, "line3");
    assert.ok(names(done).includes("  Line 3"));
  });

  it("explains a refused loop, changes nothing and reloads", () => {
    const sending = run(
      moving(),
      { type: "move_chosen", parent: "util" },
      { type: "submitted", online: true },
    );
    const refused = run(sending, {
      type: "write_answered",
      siteVisit: 0,
      result: { ok: false, error: { error: "location_cycle" } },
    });
    assert.deepEqual(refused.edit.kind === "moving" && refused.edit.problem, {
      kind: "cycle",
    });
    assert.equal(refused.loadCount, sending.loadCount + 1);
    assert.deepEqual(refused.load, sending.load);
    const reread = run(refused, {
      type: "list_answered",
      siteId: SITE,
      result: {
        ok: true,
        value: {
          locations: rows.map((r) =>
            r.id === "util" ? { ...r, parent_id: "infeed" } : r,
          ),
          may_edit: true,
        },
      },
      roleMayEdit: true,
    });
    assert.equal(
      reread.edit.kind === "moving" && reread.edit.choice,
      null,
      "the picked place is inside the location now, so it is no longer picked",
    );
  });
});

describe("refusals", () => {
  it("says the role no longer allows it, closes the draft and reloads", () => {
    const sending = run(
      loaded(),
      { type: "rename_started", id: "line3" },
      { type: "draft_edited", name: "Line 9" },
      { type: "submitted", online: true },
    );
    const refused = run(sending, {
      type: "write_answered",
      siteVisit: 0,
      result: { ok: false, error: { error: "role_refused" } },
    });
    assert.equal(refused.edit.kind, "none");
    assert.deepEqual(refused.notice, { kind: "role_refused" });
    assert.equal(refused.loadCount, sending.loadCount + 1);
    const reread = run(refused, {
      type: "list_answered",
      siteId: SITE,
      result: { ok: true, value: { locations: rows, may_edit: false } },
      roleMayEdit: true,
    });
    assert.equal(reread.load.kind === "loaded" && reread.load.mayEdit, false);
  });
});

describe("a large site", () => {
  it("loads, draws and searches 10,000 locations without a visible wait", () => {
    const big: LocationRow[] = [];
    for (let a = 0; a < 10; a++) {
      big.push(loc(`Area ${a}`, null, `a${a}`));
      for (let l = 0; l < 10; l++) {
        big.push(loc(`Line ${a}.${l}`, `a${a}`, `a${a}l${l}`));
        for (let c = 0; c < 99; c++)
          big.push(loc(`Cell ${a}.${l}.${c}`, `a${a}l${l}`, `a${a}l${l}c${c}`));
      }
    }
    assert.equal(big.length, 10_010);
    const started = performance.now();
    let s = loaded(true, big);
    s = run(s, { type: "toggled", id: "a3" }, { type: "toggled", id: "a3l4" });
    const drawn = visibleRows(s, SITE_NAME);
    s = run(s, { type: "query_changed", query: "cell 7.7.9" });
    const found = visibleRows(s, SITE_NAME);
    const elapsed = performance.now() - started;
    assert.equal(drawn.length, 1 + 10 + 10 + 99);
    assert.ok(found.some((r) => r.name === "Cell 7.7.9"));
    assert.ok(elapsed < 500, `took ${elapsed.toFixed(0)} ms`);
  });
});

describe("a place's form row", () => {
  it("spans the columns its table shows, so the name keeps its width", () => {
    assert.equal(draftColumns(true, false, false), 3);
    assert.equal(draftColumns(true, true, true), 3);
    assert.equal(draftColumns(false, false, false), 5);
    assert.equal(draftColumns(false, true, false), 4);
    assert.equal(draftColumns(false, true, true), 3);
  });
});
