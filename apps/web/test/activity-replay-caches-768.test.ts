import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import * as going from "../src/activity-return.ts";
import {
  type DetailState,
  detailAfter,
  shownDetail,
} from "../src/work-orders-model.ts";

// DESIGN.md › Going back (web, #768), Compass's ruling: nothing saved about
// the source (name, filter, counts, detail) shows until a fresh read confirms
// access. Ids-only stamps weren't enough (premise round 4, cause B): screens
// also read caches shared across the app, so a replay could render what was
// read before the Back or Forward. Here every fetch is held until the test
// answers it, and the screens are modelled as their wiring (read from the
// source, since tests can't import .tsx) says they compute what shows.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const shell = read("shell/Shell.tsx");
const view = read("requests/RequestViewPage.tsx");
const orders = read("work-orders/WorkOrdersPage.tsx");
const store = read("work-orders/useWorkOrders.ts");
const assetHook = read("locations/useAssets.ts");

/** A fetch the test answers when it chooses. */
function held<T>() {
  let answer!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}
const settled = () => new Promise((resolve) => setImmediate(resolve));

type Named = { id: string; name: string };
const SOURCE = { table: "asset", recordId: "asset-1" } as const;
// Shell's `assets.rows`, read before the Back: the source's name as it was.
const SHARED: Named[] = [
  { id: "asset-1", name: "Drive Motor M-304" },
  { id: "asset-2", name: "Cooling Fan F-304" },
];
const FORBIDDEN = { ok: false, error: { error: "forbidden" } } as const;

/**
 * The request view a Forward mounts (Shell keys it afresh): its own read of
 * the request and, for an asset source, of that asset. Returns every name it
 * would show: the crumb's first item and the request's asset in the body.
 */
function forwardToRequest() {
  const request = held<{ asset_id: string }>();
  const asset = held<{ ok: true; value: Named } | typeof FORBIDDEN>();
  let shown: { asset_id: string } | null = null;
  let fresh: Named | null | undefined;
  void request.promise.then((r) => {
    shown = r;
  });
  void asset.promise.then((r) => {
    fresh = r.ok ? r.value : null;
  });
  const names = () => {
    assert.equal(typeof going.replayAssets, "function", "no replay gate");
    const replayed = going.replayAssets(SHARED, SOURCE, fresh);
    const crumb = going.sourceCrumb({
      live: null,
      replay: true,
      shown: shown !== null,
      loading: shown === null,
      fresh: replayed.name,
    });
    const body = shown
      ? replayed.rows.find((a) => a.id === shown?.asset_id)?.name
      : undefined;
    return [crumb.kind === "name" ? crumb.name : `<${crumb.kind}>`, body];
  };
  return { request, asset, names };
}

describe("a replay shows nothing read before it (#768, cause B)", () => {
  describe("Forward from asset Activity to the request", () => {
    it("names the asset only from a read of the asset started by the replay", async () => {
      const tab = forwardToRequest();
      assert.deepEqual(tab.names(), ["<bar>", undefined], "all held");
      tab.request.answer({ asset_id: "asset-1" });
      await settled();
      // The request is in; the asset's own read isn't: no name anywhere.
      assert.deepEqual(tab.names(), ["<bar>", undefined]);
      assert.ok(
        !tab.names().includes("Drive Motor M-304"),
        "the name read before the Forward shows",
      );
      tab.asset.answer({
        ok: true,
        value: { id: "asset-1", name: "Drive Motor M-305" },
      });
      await settled();
      assert.deepEqual(tab.names(), ["Drive Motor M-305", "Drive Motor M-305"]);
    });

    it("a refused read of the asset never names it", async () => {
      const tab = forwardToRequest();
      tab.asset.answer(FORBIDDEN);
      await settled();
      assert.deepEqual(tab.names(), ["<bar>", undefined]);
      tab.request.answer({ asset_id: "asset-1" });
      await settled();
      assert.deepEqual(tab.names(), ["<back>", undefined]);
    });

    it("other assets and a work order source keep what Shell read", () => {
      assert.equal(typeof going.replayAssets, "function", "no replay gate");
      const order = { table: "work_order", recordId: "wo-1" } as const;
      assert.deepEqual(
        going.replayAssets(SHARED, order, undefined).rows,
        SHARED,
      );
      assert.deepEqual(
        going.replayAssets(SHARED, undefined, undefined).rows,
        SHARED,
      );
      assert.deepEqual(going.replayAssets(SHARED, SOURCE, undefined).rows, [
        SHARED[1],
      ]);
    });

    it("the request view reads its asset source itself, and names it only from that", () => {
      // Shell keys the view afresh on each replay, so its reads start after it.
      assert.match(
        shell,
        /setRequestView\(\{\s+key: Date\.now\(\),[\s\S]*?replay: true,/,
      );
      assert.match(shell, /<RequestViewPage\s+key=\{requestView\.key\}/);
      assert.match(shell, /readAsset=\{assetsApi\.detail\}/);
      assert.match(
        view,
        /if \(replay\?\.table !== "asset"\) return;[\s\S]*?void readAsset\(replay\.recordId\)\.then\(\(result\) => \{\s+if \(live\) setFreshAsset\(result\.ok \? result\.value : null\);/,
      );
      assert.match(
        view,
        /const replayed = useMemo\(\s+\(\) => replayAssets\(assets, replay, freshAsset\),\s+\[assets, replay, freshAsset\],\s+\);\s+const assetById = useMemo\(\s+\(\) => new Map\(replayed\.rows\.map/,
      );
      assert.match(
        view,
        /if \(replay\.table === "asset"\) return replayed\.name;/,
      );
      assert.doesNotMatch(view, /assetById\.get\(replay\.recordId\)/);
    });
  });

  // useWorkOrders' cache as the page keeps it: `loadDetail` keeps what was
  // read while it reads again, and the detail falls back to the list row.
  type Order = { id: string; code: string; title: string };
  type Detail = Parameters<typeof shownDetail>[0];
  function workOrdersPage(key: string) {
    const listRead = held<Order[]>();
    const detailReads = new Map<string, ReturnType<typeof held<Order>>[]>();
    let rows: Order[] | null = null;
    const details: Record<string, DetailState> = {};
    void listRead.promise.then((r) => {
      rows = r;
    });
    return {
      key,
      listRead,
      loadDetail(id: string) {
        details[id] ??= { kind: "loading" };
        const fetch = held<Order>();
        detailReads.set(id, [...(detailReads.get(id) ?? []), fetch]);
        void fetch.promise.then((order) => {
          details[id] = detailAfter(
            details[id],
            { ok: true, value: detailOf(order) },
            "2026-12-12T10:00:00Z",
          );
        });
      },
      /** The latest read of `id`'s detail, to answer. */
      detailRead: (id: string) => detailReads.get(id)?.at(-1),
      /** What the page shows for `selected`: its detail, or null. With it, the restored Kind and Activity. */
      shows(selected: string) {
        const row = rows?.find((r) => r.id === selected);
        const detail = shownDetail(details[selected] as Detail, row as never);
        return detail ? (detail.work_order as unknown as Order).title : null;
      },
    };
  }
  const detailOf = (order: Order) =>
    ({
      work_order: order,
      events: [],
      media: [],
      holds: [],
      time: [],
      late_time: [],
      closeout: null,
      late_closeout: [],
    }) as never;

  /** Shell: the page is keyed by site and by how many times a replay opened a work order. */
  function shellWithOrders() {
    assert.equal(typeof going.workOrdersKey, "function", "no replay key");
    let replays = 0;
    let page = workOrdersPage(going.workOrdersKey("site-1", replays));
    const open = (id: string, replay: boolean) => {
      if (replay) replays++;
      const key = going.workOrdersKey("site-1", replays);
      if (key !== page.key) page = workOrdersPage(key);
      page.loadDetail(id);
      return page;
    };
    return { open, page: () => page };
  }
  const A = { id: "wo-a", code: "WO-0001", title: "Replace bearing on M-304" };
  const B = { id: "wo-b", code: "WO-0004", title: "Secure fan guard on F-304" };
  const fresh = (o: Order): Order => ({
    ...o,
    title: `${o.title} (read again)`,
  });

  /** A was opened and read, the reader went to a request and Back, then opened B: all read. */
  async function aThenB() {
    const tab = shellWithOrders();
    const first = tab.open(A.id, false);
    first.listRead.answer([A, B]);
    first.detailRead(A.id)?.answer(A);
    await settled();
    // Back from the request to A: a replay (the request view stood in for the page).
    const back = tab.open(A.id, true);
    back.listRead.answer([A, B]);
    back.detailRead(A.id)?.answer(A);
    await settled();
    tab.open(B.id, false).detailRead(B.id)?.answer(B);
    await settled();
    assert.equal(tab.page().shows(B.id), B.title);
    return tab;
  }

  describe("Back and Forward between two work orders", () => {
    it("Back to A shows none of A's detail, Kind or rows read before until A is read again", async () => {
      const tab = await aThenB();
      const page = tab.open(A.id, true);
      assert.equal(page.shows(A.id), null, "A's cached detail shows");
      page.listRead.answer([fresh(A), fresh(B)]);
      await settled();
      assert.notEqual(page.shows(A.id), A.title, "A's cached detail shows");
      page.detailRead(A.id)?.answer(fresh(A));
      await settled();
      assert.equal(page.shows(A.id), fresh(A).title);
    });

    it("Forward to B shows none of B's detail read before until B is read again", async () => {
      const tab = await aThenB();
      tab.open(A.id, true);
      const page = tab.open(B.id, true);
      assert.equal(page.shows(B.id), null, "B's cached detail shows");
      page.detailRead(B.id)?.answer(fresh(B));
      await settled();
      assert.equal(page.shows(B.id), fresh(B).title);
    });

    it("an ordinary reopen still shows the detail read before at once", async () => {
      const tab = await aThenB();
      const page = tab.open(A.id, false);
      assert.equal(page.shows(A.id), A.title, "a normal open waits");
    });

    it("Shell mounts the work orders page afresh on a replay only", () => {
      assert.match(
        shell,
        /<WorkOrdersPage\s+key=\{workOrdersKey\(site\.id, workOrderReplays\)\}/,
      );
      // Every replay that opens a work order counts, Back to a source or a
      // record opened after Back, with or without a record.
      const replays = shell.slice(
        shell.indexOf("showSource: (source) => {"),
        shell.indexOf("showRequest:"),
      );
      assert.match(
        replays,
        /if \(source\.table === "work_order"\) replayWorkOrder\(source\.recordId\);/,
      );
      assert.match(
        replays,
        /if \(screen\?\.kind === "work_order"\) replayWorkOrder\(screen\.id\);/,
      );
      assert.doesNotMatch(replays, /openWorkOrder\(|setPage\("work-orders"\)/);
      const replay = shell.slice(shell.indexOf("const replayWorkOrder ="));
      assert.match(
        replay.slice(0, replay.indexOf("};")),
        /setWorkOrderReplays\(\(n\) => n \+ 1\);\s+if \(id\) openWorkOrder\(id\);\s+else setPage\("work-orders"\);/,
      );
      // An ordinary open keeps the page and what it read.
      const open = shell.slice(
        shell.indexOf("const openWorkOrder = useCallback("),
      );
      assert.doesNotMatch(open.slice(0, open.indexOf("[setPage]")), /Replays/);
      assert.equal(shell.match(/setWorkOrderReplays\(/g)?.length, 1);
      // What the page read lives in the page, so a new mount reads afresh.
      assert.match(
        store,
        /const \[details, setDetails\] = useState<Record<string, DetailState>>\(\{\}\);/,
      );
      assert.match(orders, /const works = useWorkOrders\(\{/);
    });
  });

  describe("Forward to the Assets root", () => {
    it("opens the root with no asset selected", () => {
      assert.deepEqual(going.screenOf("location:"), {
        kind: "location",
        id: "",
      });
      const replays = shell.slice(
        shell.indexOf("showScreen: (shows) => {"),
        shell.indexOf("showRequest:"),
      );
      assert.match(
        replays,
        /screen\?\.kind === "location"\) \{\s+setPage\("assets"\);\s+assets\.openLocation\(screen\.id \|\| null\);\s+\}/,
      );
      assert.doesNotMatch(replays, /if \(screen\.id\) assets\.openLocation/);
      // Opening a place, the root included, clears the asset.
      const open = assetHook.slice(
        assetHook.indexOf("const openLocation = (id: NodeId) => {"),
      );
      assert.match(open.slice(0, open.indexOf("};")), /setSelected\(null\);/);
    });
  });
});
