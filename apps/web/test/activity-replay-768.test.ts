import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import * as going from "../src/activity-return.ts";
import { createTraversal } from "../src/activity-traversal.ts";

// DESIGN.md › Going back (web, #768) › Request focus and Forward: "Never
// show saved record text before checks pass." Every replayed open (Back to
// work order or asset Activity, Forward to the request, the crumb, S5 Back)
// reopens from a history entry. Each is driven here through the stamps as
// the browser keeps them (a structured clone) and the traversal, then held
// while its fresh read is pending: nothing saved about the source or the
// request may show, neither a name, the crumb's label, the restored Kind and
// its counts, nor rows read before. The wiring reads the source, since tests
// can't import .tsx.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const shell = read("shell/Shell.tsx");
const history = read("shell/activity-history.ts");
const view = read("requests/RequestViewPage.tsx");
const activity = read("audit/RecordActivity.tsx");
const orders = read("work-orders/WorkOrdersPage.tsx");
const sheet = read("shell/WorkSheet.tsx");
const assetList = read("locations/useAssets.ts");

const TOKEN = "tab-1";
const SITE = "site-1";
const ORDER = {
  table: "work_order",
  recordId: "wo-1",
  label: "WO-1053",
} as const;
const ASSET = {
  table: "asset",
  recordId: "asset-1",
  label: "Drive Motor M-304",
} as const;
const KIND = "Work";

/**
 * A tab where a request was opened from `source`'s Activity on the `Work`
 * Kind: its two entries as the browser keeps them, and the traversal. Every
 * entry Hum shows is recorded with what it hands the page.
 */
function tabAfterOpen(source: typeof ORDER | typeof ASSET) {
  const stamps = going.openStamps(
    0,
    TOKEN,
    SITE,
    source,
    {
      kind: KIND,
      anchor: { kind: "entry", requestId: "req-1", entryId: "ev-1" },
      offset: 120,
      scrollTop: 900,
    },
    "req-1",
  );
  const entries: unknown[] = [
    structuredClone(going.stampState(stamps.source)),
    structuredClone(going.stampState(stamps.request)),
  ];
  let index = 1;
  const at = (i: number) => going.readStamp(entries[i], TOKEN, SITE);
  const shown: going.Stamp[] = [];
  const nav = createTraversal({
    traverse: (to, done) => {
      index = to.idx;
      nav.popped(at(index));
      done();
    },
    guarded: () => false,
    ask: () => {},
    show: (to) => shown.push(structuredClone(to)),
    wait: (then) => then(),
  });
  nav.moved(at(1));
  return {
    entries,
    shown,
    /** Browser Back (-1) or Forward (+1); the crumb and S5 Back call `history.back()`. */
    press(delta: number) {
      index += delta;
      nav.popped(at(index));
    },
  };
}

/** Nothing the reader saw is kept in the tab's history or handed to the page. */
function holdsNoSavedText(
  tab: ReturnType<typeof tabAfterOpen>,
  source: typeof ORDER | typeof ASSET,
) {
  assert.doesNotMatch(
    JSON.stringify(tab.entries),
    new RegExp(source.label),
    "the tab's history keeps the source's name",
  );
  const to = tab.shown.at(-1);
  assert.ok(to, "the replay shows an entry");
  assert.notEqual(to.entry.at, "screen", "the replay is a source or request");
  if (to.entry.at === "screen") return;
  assert.deepEqual(
    to.entry.source,
    { table: source.table, recordId: source.recordId },
    "the replayed open is handed more than ids",
  );
}

/** The request view while its fresh read is pending, through the crumb's gate. */
function requestWhilePending() {
  // A replay is handed no name: the request view gets the source by id and
  // names it only from what it reads again.
  const shows = shell.slice(shell.indexOf("showRequest: (requestId"));
  assert.doesNotMatch(
    shows.slice(0, shows.indexOf("onRequest:")),
    /label/,
    "Shell hands a replayed request a saved name",
  );
  assert.doesNotMatch(
    shell,
    /source: requestView\.source\.label/,
    "the crumb shows the name saved with the entry",
  );
  assert.match(
    view,
    /sourceCrumb\(\{/,
    "the crumb doesn't go through the gate",
  );
  assert.equal(
    typeof going.sourceCrumb,
    "function",
    "no gate decides the replayed request's crumb",
  );
  const pending = {
    live: null,
    replay: true,
    shown: false,
    loading: true,
    fresh: undefined,
  };
  assert.deepEqual(going.sourceCrumb(pending), { kind: "bar" }, "S1");
  assert.deepEqual(
    going.sourceCrumb({ ...pending, loading: false }),
    { kind: "back" },
    "S2 and S3 before anything is read",
  );
  assert.deepEqual(
    going.sourceCrumb({ ...pending, shown: true }),
    { kind: "bar" },
    "the request is in, the source's own read isn't",
  );
  // Rows read before: the request list is read afresh on every replay.
  assert.match(
    shows.slice(0, shows.indexOf("onRequest:")),
    /key: Date\.now\(\)/,
  );
}

/** The source's page while its fresh read is pending: loading only, no Kind. */
function sourceWhilePending(table: "work_order" | "asset") {
  // The return (and the Kind it carries) is taken only by the record on
  // screen, and only a fresh read puts it there.
  assert.match(
    activity,
    /recordId !== "" &&\s+context\.returning\.table === table &&\s+context\.returning\.recordId === recordId/,
  );
  if (table === "work_order") {
    // The request view stood in for the page, so the page mounts afresh:
    // its list loads before any row, detail or Activity shows.
    assert.match(
      shell,
      /settings === "request" && requestView && workOrders\?\.triage \? \(\s+<RequestViewPage[\s\S]*?\) : settings === "work-orders" && workOrders \? \(\s+<WorkOrdersPage/,
    );
    assert.match(
      orders,
      /useRecordActivity\(\s+"work_order",\s+order\?\.id \?\? "",/,
    );
  } else {
    // The asset, its list and its Activity are forgotten and read again.
    const recheck = assetList.slice(assetList.indexOf("const recheck = "));
    assert.match(
      recheck.slice(0, recheck.indexOf("};")),
      /openLocation\(null\);[\s\S]*setView\(null\);\s+setDetail\(null\);\s+setActivity\(null\);/,
    );
    assert.match(
      sheet,
      /load\.kind === "loading" \|\| assets\.rechecking \? \(\s+<SheetSkeleton \/>/,
    );
  }
}

type Source = typeof ORDER | typeof ASSET;

/**
 * The five replayed opens. Browser Back, the crumb and S5 `Back` go to the
 * source's entry (the crumb and S5 call `history.back()`); Forward goes to
 * the request's. Each runs from a work order and from an asset.
 */
const REPLAYS: {
  name: string;
  to: "source" | "request";
  moves: number[];
  wiring?: () => void;
}[] = [
  { name: "Back to work order Activity", to: "source", moves: [-1] },
  { name: "Back to asset Activity", to: "source", moves: [-1] },
  { name: "Forward to the request", to: "request", moves: [-1, 1] },
  {
    name: "S5 Back",
    to: "source",
    moves: [-1],
    // S5's `Back` is Shell's `onBack`, which goes back through history.
    wiring: () => {
      assert.match(
        view,
        /if \(refused\)\s+return <RequestRefused onBack=\{onBack\}/,
      );
      assert.match(
        shell,
        /onBack=\{\(\) => \{\s+if \(activityHistory\.back\(\)\) return;/,
      );
      assert.match(history, /history\.back\(\);\s+return true;/);
    },
  },
  {
    name: "the crumb",
    to: "source",
    moves: [-1],
    // A request's crumb, first open or replayed, goes Back the same way.
    wiring: () =>
      assert.match(view, /source \? \{ onNotifications: props\.onBack \}/),
  },
];

const sourcesOf = (name: string): Source[] =>
  name.includes("work order")
    ? [ORDER]
    : name.includes("asset")
      ? [ASSET]
      : [ORDER, ASSET];

describe("a replayed open shows nothing saved until its fresh read (#768)", () => {
  for (const replay of REPLAYS)
    describe(replay.name, () => {
      const tabs = () =>
        sourcesOf(replay.name).map((source) => {
          const tab = tabAfterOpen(source);
          for (const delta of replay.moves) tab.press(delta);
          assert.equal(tab.shown.at(-1)?.entry.at, replay.to);
          return { tab, source };
        });

      it("keeps no name in the tab's history and hands the page ids only", () => {
        replay.wiring?.();
        for (const { tab, source } of tabs()) holdsNoSavedText(tab, source);
      });

      if (replay.to === "request")
        it("the request view shows no name, crumb label or rows while its read is pending", () =>
          requestWhilePending());
      else
        it("the source shows no Kind, counts or rows while its read is pending", () => {
          for (const source of sourcesOf(replay.name))
            sourceWhilePending(source.table);
        });

      if (replay.name === "the crumb")
        it("the crumb shows no saved label while the request's read is pending", () =>
          requestWhilePending());
    });
});
