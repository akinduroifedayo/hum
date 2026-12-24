import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { ReplenishmentSuggestion } from "@hum/session";

// #1121: a stock alert opened from Inbox must not stay stuck in Purchases.
// The rules are tested on the plain module; the wiring reads the source,
// since tests can't import .tsx. The module loads lazily so a missing module
// fails these tests one by one instead of the whole file.
const model = await import("../src/purchase-stock-alert.ts").catch(
  () => undefined,
);
function rules() {
  assert.ok(model, "apps/web/src/purchase-stock-alert.ts holds the rules");
  return model;
}

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const live = read("LivePurchases.tsx");
const shell = read("shell/Shell.tsx");
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  assert.ok(from >= 0, `found ${start}`);
  const to = text.indexOf(end, from + start.length);
  assert.ok(to >= 0, `found ${end} after ${start}`);
  return text.slice(from, to);
};

const SUGGESTION: ReplenishmentSuggestion = {
  part_id: "part-1",
  storeroom_id: "room-1",
  part_bin_id: "bin-1",
  minimum: 4,
  maximum: 12,
  available: 2,
  onOrder: 0,
  matchingPending: 0,
  jobShortages: 0,
  moreToRequest: 10,
  jobs: [],
};

const NOTHING_OPEN = {
  allocated: false,
  allocation: false,
  editor: false,
  draft: false,
  legacyOrder: false,
  record: false,
};

function unavailable() {
  const { initStockAlert, resolveStockAlert } = rules();
  return resolveStockAlert(initStockAlert("alert-1"), "alert-1", null);
}

describe("stock alert in Purchases (#1121)", () => {
  it("an unavailable alert shows its message, and Back returns to Inbox", () => {
    const { activeStockAlertId, resolvePurchasesPane } = rules();
    const alert = unavailable();
    assert.equal(alert.kind, "unavailable");
    assert.equal(activeStockAlertId(alert), "alert-1");
    assert.equal(
      resolvePurchasesPane({ ...NOTHING_OPEN, alert }),
      "stock-alert",
    );
    const message = between(live, 'pane === "stock-alert"', "</section>");
    assert.match(message, /onClick=\{onReturnToInbox\}/);
  });

  it("a valid alert opens the prefilled request form", () => {
    const {
      activeStockAlertSuggestion,
      initStockAlert,
      resolvePurchasesPane,
      resolveStockAlert,
    } = rules();
    const alert = resolveStockAlert(
      initStockAlert("alert-1"),
      "alert-1",
      SUGGESTION,
    );
    assert.equal(activeStockAlertSuggestion(alert), SUGGESTION);
    assert.equal(
      resolvePurchasesPane({
        ...NOTHING_OPEN,
        alert,
        editor: true,
        draft: true,
      }),
      "draft",
    );
  });

  it("while the alert is active it holds the detail pane", () => {
    const { resolvePurchasesPane } = rules();
    const alert = unavailable();
    for (const open of ["record", "legacyOrder"] as const)
      assert.equal(
        resolvePurchasesPane({ ...NOTHING_OPEN, alert, [open]: true }),
        "stock-alert",
      );
  });

  it("a multi-part order chosen after an unavailable alert opens alone", () => {
    const { activeStockAlertId, leaveStockAlert, resolvePurchasesPane } =
      rules();
    assert.equal(unavailable().kind, "unavailable");
    const alert = leaveStockAlert();
    assert.equal(activeStockAlertId(alert), undefined);
    assert.equal(
      resolvePurchasesPane({ ...NOTHING_OPEN, alert, allocated: true }),
      "allocated",
    );
  });

  it("a single order or a request chosen after an unavailable alert opens", () => {
    const { leaveStockAlert, resolvePurchasesPane } = rules();
    assert.equal(unavailable().kind, "unavailable");
    const alert = leaveStockAlert();
    // A dispatched order opens its order page; any other order or request
    // opens its record.
    assert.equal(
      resolvePurchasesPane({ ...NOTHING_OPEN, alert, legacyOrder: true }),
      "legacy-order",
    );
    assert.equal(
      resolvePurchasesPane({ ...NOTHING_OPEN, alert, record: true }),
      "record",
    );
  });

  it("an alert answer that arrives after moving on reopens nothing", () => {
    const {
      activeStockAlertSuggestion,
      initStockAlert,
      leaveStockAlert,
      resolvePurchasesPane,
      resolveStockAlert,
    } = rules();
    for (const answer of [SUGGESTION, null]) {
      const left = resolveStockAlert(leaveStockAlert(), "alert-1", answer);
      assert.equal(left.kind, "none");
      assert.equal(activeStockAlertSuggestion(left), undefined);
      assert.equal(
        resolvePurchasesPane({ ...NOTHING_OPEN, alert: left, record: true }),
        "record",
      );
      const other = resolveStockAlert(
        initStockAlert("alert-2"),
        "alert-1",
        answer,
      );
      assert.equal(other.kind, "loading");
    }
  });

  it("Purchases in the navigation starts over only when the page says the alert is unavailable", () => {
    const {
      initStockAlert,
      leaveStockAlert,
      resolvePurchasesPane,
      resolveStockAlert,
      shouldResetPurchasesOnNav,
      showsUnavailableAlert,
    } = rules();
    const loading = initStockAlert("alert-1");
    const ready = resolveStockAlert(loading, "alert-1", SUGGESTION);
    const form = { editor: true, draft: true };
    const cases = [
      ["unavailable", unavailable(), {}, true, true],
      ["loading", loading, {}, true, false],
      ["valid, its form open", ready, form, true, false],
      ["left for New request", leaveStockAlert(), form, true, false],
      ["offline, so it cannot load", loading, {}, false, true],
    ] as const;
    for (const [name, alert, open, canLoad, resets] of cases) {
      const pane = resolvePurchasesPane({ ...NOTHING_OPEN, ...open, alert });
      const shown = showsUnavailableAlert(pane, alert, canLoad);
      assert.equal(
        shouldResetPurchasesOnNav("purchases", "purchases", shown),
        resets,
        name,
      );
    }
  });
});

describe("the highlighted Purchases row (#1121)", () => {
  const closed = {
    pane: "none",
    shown: "request-1",
    legacy: undefined,
    editing: undefined,
  } as const;

  it("a multi-part order leaves no other row highlighted", () => {
    const { openPurchaseRow } = rules();
    assert.equal(openPurchaseRow({ ...closed, pane: "allocated" }), undefined);
  });

  it("the open request or order is highlighted", () => {
    const { openPurchaseRow } = rules();
    assert.equal(openPurchaseRow({ ...closed, pane: "record" }), "request-1");
    assert.equal(
      openPurchaseRow({ ...closed, pane: "legacy-order", legacy: "request-2" }),
      "request-2",
    );
    assert.equal(
      openPurchaseRow({ ...closed, pane: "draft", editing: "request-2" }),
      "request-2",
    );
  });

  it("no row is highlighted behind a new request, an alert or a combined order", () => {
    const { openPurchaseRow } = rules();
    for (const pane of ["draft", "stock-alert", "allocation", "none"] as const)
      assert.equal(openPurchaseRow({ ...closed, pane }), undefined, pane);
  });
});

describe("the Purchases detail at narrow widths (#1121)", () => {
  const closed = {
    pane: "none",
    openedRecord: false,
    legacyOrder: false,
    editor: false,
    allocation: false,
    allocated: false,
  } as const;

  it("an alert from Inbox shows in place of the list, with its Back", () => {
    const { purchaseBodyOpen } = rules();
    assert.equal(purchaseBodyOpen({ ...closed, pane: "stock-alert" }), true);
  });

  it("a record shows only once the reader opens it", () => {
    const { purchaseBodyOpen } = rules();
    assert.equal(purchaseBodyOpen({ ...closed, pane: "record" }), false);
    assert.equal(
      purchaseBodyOpen({ ...closed, pane: "record", openedRecord: true }),
      true,
    );
  });

  it("an order page, form or combined order shows as before", () => {
    const { purchaseBodyOpen } = rules();
    assert.equal(purchaseBodyOpen(closed), false);
    for (const open of [
      "openedRecord",
      "legacyOrder",
      "editor",
      "allocation",
      "allocated",
    ] as const)
      assert.equal(purchaseBodyOpen({ ...closed, [open]: true }), true, open);
  });

  it("LivePurchases opens the detail through the rule", () => {
    assert.match(
      between(live, "purchase-body", "<section"),
      /purchaseBodyOpen\(\{/,
    );
  });
});

describe("stock alert wiring (#1121)", () => {
  it("the stock alert prop only seeds the alert state", () => {
    assert.match(live, /initStockAlert\(stockAlert\)/);
    // The prop's name, its type and its one use.
    assert.equal(live.match(/\bstockAlert\b/g)?.length, 3);
  });

  it("opening a record, a new request or the other list leaves the alert", () => {
    const handlers = {
      "multi-part order": between(
        live,
        "matchingAllocations.map",
        "matches.map",
      ),
      "single order or request": between(live, "matches.map", "</ul>"),
      "New request": between(live, "queue && !orders", "{w.newRequest}"),
      Combine: between(live, "combined.length > 0", "{w.combine}"),
      "requests or orders": between(
        live,
        "onSelectionChange",
        "<SegmentedControlItem",
      ),
    };
    for (const [name, handler] of Object.entries(handlers))
      assert.match(handler, /clearStockAlert\(\)/, name);
  });

  it("a multi-part order closes the form, the allocation and the order page", () => {
    const handler = between(live, "matchingAllocations.map", "matches.map");
    for (const reset of [
      /edit\(null\)/,
      /setAllocation\(null\)/,
      /setLegacyOrder\(undefined\)/,
    ])
      assert.match(handler, reset);
  });

  it("a late alert answer is dropped once the alert is left", () => {
    const fetch = between(live, "stockAlertPath(", "return () =>");
    assert.match(
      fetch,
      /stockAlertAbort\.current = controller|controller\.signal\.aborted/,
    );
    assert.match(fetch, /resolveStockAlert\(/);
    const clear = between(live, "function clearStockAlert", "}");
    assert.match(clear, /stockAlertAbort\.current\?\.abort\(\)/);
  });

  it("Shell starts Purchases over through the leave guard, on what the page reports", () => {
    const goTo = between(shell, "const goTo = ", "\n  };");
    assert.match(
      goTo,
      /shouldResetPurchasesOnNav\(page, next, stockAlertUnavailable\)/,
    );
    assert.match(goTo, /guard\(\(\) => leavePage\(\(\) => setPage\(next\)\)\)/);
    assert.match(
      between(shell, "<LivePurchases", "viewer={{"),
      /onStockAlertUnavailable=\{setStockAlertUnavailable\}/,
    );
    assert.match(live, /onStockAlertUnavailable\?\.\(alertUnavailable\)/);
  });

  it("each list highlights only its open order", () => {
    assert.match(
      live,
      /aria-current=\{\s*!oneColumn && order\.id === allocated\s*\?/,
    );
    assert.match(live, /aria-current=\{item\.id === openRow \?/);
  });

  it("opening the same alert again remounts Purchases", () => {
    const opens = between(
      shell,
      'case "part_stock_alert":',
      "return;\n      case",
    );
    assert.match(opens, /openKey:/);
    const key = between(shell, "<LivePurchases", "site={site}");
    assert.match(key, /purchaseInitial\?\.openKey/);
  });
});

describe("queue totals after a delivery (#1113)", () => {
  const rows = [
    { id: "r1", order: { id: "o1" }, total: "120.00" },
    { id: "r2", order: null, allocation_orders: [{ id: "a1" }], total: "5.00" },
    { id: "r3", order: null, total: "9.00" },
  ];

  it("finds the rows that list an order, single or combined", () => {
    assert.deepEqual(rules().purchaseRowsOf(rows, "o1"), ["r1"]);
    assert.deepEqual(rules().purchaseRowsOf(rows, "a1"), ["r2"]);
    assert.deepEqual(rules().purchaseRowsOf(rows, "none"), []);
  });

  it("puts fresh rows in place and keeps the order and the rest", () => {
    const fresh = { id: "r1", order: { id: "o1" }, total: "140.00" };
    assert.deepEqual(rules().withFreshRows(rows, [fresh]), [
      fresh,
      rows[1],
      rows[2],
    ]);
  });

  it("both order pages report a delivery change to the queue", () => {
    for (const [page, end] of [
      ["<LiveAllocatedOrder", "onOpenRequest"],
      ["<PurchaseOrderPage", "onOpenRequest"],
    ] as const)
      assert.match(
        between(live, page, end),
        /onReceiving=\{\(\) => void refreshRows\(/,
      );
    for (const file of ["LiveAllocatedOrder.tsx", "PurchaseOrderPage.tsx"])
      assert.match(
        between(read(file), "<PurchaseReceiving", "/>"),
        /onReceiving\?\.\(\)/,
        file,
      );
  });
});
