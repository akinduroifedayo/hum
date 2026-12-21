import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { LocationRow } from "@hum/session";
import * as going from "../src/activity-return.ts";
import * as assetsModel from "../src/assets-model.ts";
import {
  type LocationsEvent,
  locationsReducer,
  openLocations,
} from "../src/locations-model.ts";

// DESIGN.md › Going back (web, #768), round 6. A Back or Forward to a place
// on Assets (the root included) reads the places and assets again before any
// of them shows, as a return to an asset does. A Back or Forward to Work
// orders mounts the page afresh but keeps what the person chose there: the
// list's filters, Activity's Kind, the scroll. Only what the server sent is
// dropped. Screens are modelled as their wiring (read from the source, since
// tests can't import .tsx) says they compute what shows.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const shell = read("shell/Shell.tsx");
const assetHook = read("locations/useAssets.ts");
const tree = read("locations/LocationTree.tsx");
const sheet = read("shell/WorkSheet.tsx");
const tray = read("shell/Tray.tsx");
const orders = read("work-orders/WorkOrdersPage.tsx");

const SITE = "site-a01";
const place = (name: string): LocationRow => ({
  id: "loc-1",
  site_id: SITE,
  parent_id: null,
  name,
  code: "LOC-0001",
  version: 1,
  updated_at: "2026-12-03T15:00:00.000Z",
});
const answered = (name: string): LocationsEvent => ({
  type: "list_answered",
  siteId: SITE,
  roleMayEdit: true,
  result: { ok: true, value: { may_edit: true, locations: [place(name)] } },
});
const loaded = () =>
  locationsReducer(openLocations(SITE), answered("Press Hall"));

describe("Back or Forward to a place on Assets", () => {
  it("forgets the places read before: the tree loads again, on the place asked for", () => {
    const before = loaded();
    assert.equal(before.load.kind, "loaded");
    const after = locationsReducer(before, { type: "replayed", id: "loc-1" });
    assert.equal(after.load.kind, "loading", "no saved name or count shows");
    assert.equal(after.loadCount, before.loadCount + 1, "read again");
    assert.equal(after.selected, "loc-1");
    const root = locationsReducer(before, { type: "replayed", id: null });
    assert.equal(root.load.kind, "loading");
    assert.equal(root.selected, null, "the root, the site row");
  });

  it("a refusal on the fresh read shows, never the places read before", () => {
    const after = locationsReducer(loaded(), { type: "replayed", id: "loc-1" });
    const refused = locationsReducer(after, {
      type: "list_answered",
      siteId: SITE,
      roleMayEdit: true,
      result: { ok: false, error: { error: "role_refused" } },
    });
    assert.equal(refused.load.kind, "failed");
  });

  it("the fresh read opens the place", () => {
    const after = locationsReducer(loaded(), { type: "replayed", id: "loc-1" });
    const fresh = locationsReducer(after, answered("Press Hall East"));
    assert.equal(fresh.load.kind, "loaded");
    assert.equal(fresh.selected, "loc-1");
  });

  it("waits for both reads of a place, in either order", () => {
    const read = {
      reopening: null,
      place: true,
      view: null,
      locations: "loading",
    } as const;
    const accepted = { ok: true };
    assert.equal(assetsModel.replayLoad(read), "loading");
    assert.equal(
      assetsModel.replayLoad({ ...read, locations: "loaded" }),
      "loading",
    );
    assert.equal(
      assetsModel.replayLoad({ ...read, view: accepted }),
      "loading",
    );
    assert.equal(
      assetsModel.replayLoad({ ...read, locations: "loaded", view: accepted }),
      null,
    );
  });

  it("a place replay needs both reads to succeed before it shows the source", () => {
    const read = {
      reopening: null,
      place: true,
      view: { ok: true },
      locations: "loaded",
    } as const;
    assert.equal(
      assetsModel.replayLoad({ ...read, locations: "failed" }),
      "failed",
    );
    assert.equal(
      assetsModel.replayLoad({ ...read, view: { ok: false } }),
      "failed",
    );
  });

  it("an asset replay waits for the record to open and yields to the list refusal", () => {
    const read = {
      reopening: "asset-1",
      place: false,
      view: null,
      locations: "loaded",
    } as const;
    assert.equal(assetsModel.replayLoad(read), "loading");
    assert.equal(
      assetsModel.replayLoad({ ...read, view: { ok: true } }),
      "loading",
    );
    assert.equal(
      assetsModel.replayLoad({ ...read, view: { ok: false } }),
      null,
    );
    assert.equal(assetsModel.replayLoad({ ...read, reopening: null }), null);
  });

  it("is wired: Shell's replay reads the place again, and nothing read before shows meanwhile", () => {
    const replays = shell.slice(
      shell.indexOf("showScreen: (shows) => {"),
      shell.indexOf("showRequest:"),
    );
    assert.match(
      replays,
      /screen\?\.kind === "location"\) \{\s+setPage\("assets"\);\s+assets\.recheckPlace\(screen\.id \|\| null\);\s+\}/,
    );
    const place = assetHook.slice(
      assetHook.indexOf("const recheckPlace = (id: NodeId) => {"),
    );
    const body = place.slice(0, place.indexOf("};"));
    assert.match(body, /listSequence\.current\+\+;/);
    assert.match(body, /setSelected\(null\);\s+setReopening\(null\);/);
    assert.match(
      body,
      /setView\(null\);\s+setDetail\(null\);\s+setActivity\(null\);/,
    );
    assert.match(body, /setPlacing\(true\);/);
    assert.match(body, /locations\.dispatch\(\{ type: "replayed", id \}\);/);
    assert.match(body, /reload\(\);/);
    assert.match(assetHook, /locations: locations\.state\.load\.kind/);
    assert.match(
      sheet,
      /if \(assets\.replayLoad\)[\s\S]*?<SheetSkeleton \/>[\s\S]*?className="loc-crumbs-nav"/,
    );
    assert.match(
      tree,
      /if \(assets\.replayLoad === "loading"\) return <TreeSkeleton \/>/,
    );
    assert.match(tray, /!hideSource && assets\.view\?\.ok/);
    assert.match(tray, /!hideSource && load\.kind === "loaded"/);
    assert.match(shell, /loading=\{assets\.rechecking\}/);
  });
});

describe("Back or Forward to Work orders keeps the person's own choices", () => {
  const choices = {
    board: "work_orders",
    shown: "closed",
    query: "bearing",
    chosen: ["high"],
    filters: {
      statuses: ["scheduled"],
      notReady: true,
      unplanned: false,
      sort: null,
    },
    wideQueue: true,
    railTab: "activity",
    kind: "comments",
    scroll: { list: 480, queue: 0 },
  };

  it("a replay mount takes them back; an ordinary open or another site starts afresh", () => {
    assert.equal(typeof going.keptChoices, "function", "nothing is kept");
    const kept = { siteId: SITE, replays: 2, choices };
    assert.deepEqual(going.keptChoices(kept, SITE, 3), choices, "a replay");
    assert.equal(going.keptChoices(kept, SITE, 2), null, "an ordinary open");
    assert.equal(going.keptChoices(kept, "site-b02", 3), null);
    assert.equal(going.keptChoices(null, SITE, 3), null);
  });

  it("is wired: the page keeps only what the person chose, and starts from it", () => {
    assert.match(
      shell,
      /const workOrderChoices = useRef<KeptChoices<WorkOrderChoices> \| null>\(\s*null,?\s*\);/,
    );
    assert.match(
      shell,
      /kept=\{\{ ref: workOrderChoices, replays: workOrderReplays \}\}/,
    );
    assert.match(
      orders,
      /const \[restored\] = useState\(\(\) =>\s+keptChoices\(kept\.ref\.current, site\.id, kept\.replays\),?\s+\);/,
    );
    for (const [name, fallback] of [
      ["board", '"work_orders"'],
      ["shown", '"open"'],
      ["query", '""'],
      ["chosen", "\\[\\]"],
      ["dense", "false"],
      ["display", "defaultOrderDisplay"],
      ["wideQueue", "false"],
      ["railTab", '"details"'],
    ])
      assert.match(
        orders,
        new RegExp(
          `useState<?[^(]*\\(\\s*restored\\?\\.${name} \\?\\? ${fallback},?\\s*\\)`,
        ),
        name,
      );
    assert.match(
      orders,
      /useRecordActivity\(\s+"work_order",[\s\S]{0,160}order !== null,\s+restored\?\.kind \?\? null,\s+\)/,
    );
    // What is kept: the person's choices, never the list or a work order.
    const keep = orders.slice(orders.indexOf("kept.ref.current = {"));
    const written = keep.slice(0, keep.indexOf("};"));
    assert.match(
      written,
      /choices: \{\s+board,\s+shown,\s+query,\s+chosen,\s+filters,\s+dense,\s+display,\s+wideQueue,\s+railTab,\s+kind: record\?\.kind \?\? null,\s+scroll: scrolled\.current,\s+\}/,
    );
    assert.doesNotMatch(written, /list|details|view|orders|detail/);
    assert.match(
      orders,
      /if \(!view \|\| noRead\) return;[\s\S]*?restoreWorkOrderScroll\(/,
    );
  });

  for (const first of ["list", "queue"] as const) {
    it(`restores the ${first} first and keeps the other offset until its rows mount`, () => {
      const pending = { list: 240, queue: 180 };
      const second = first === "list" ? "queue" : "list";
      const firstBox = { scrollTop: 0 };
      const secondBox = { scrollTop: 0 };

      going.restoreWorkOrderScroll(pending, {});
      going.restoreWorkOrderScroll(pending, { [first]: firstBox });
      assert.equal(firstBox.scrollTop, first === "list" ? 240 : 180);
      firstBox.scrollTop = 42;
      going.restoreWorkOrderScroll(pending, {
        [first]: firstBox,
        [second]: secondBox,
      });
      assert.equal(
        firstBox.scrollTop,
        42,
        "later renders leave the user's new scroll alone",
      );
      assert.equal(secondBox.scrollTop, second === "list" ? 240 : 180);
    });
  }
});
