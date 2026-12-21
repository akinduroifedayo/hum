import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  costLedger,
  parseAssetCostLines,
  parseOtherCosts,
  parseWorkOrderCost,
  parseWorkOrderLabour,
  projectWorkOrderCost,
  settleByScope,
} from "@hum/session";
import { costApi } from "../src/cost/api.ts";
import {
  correctionBody,
  costLine,
  costReadout,
  otherCorrection,
  scopeKey,
  tileFilters,
  toggleKind,
} from "../src/cost/model.ts";
import { rollupGroupOf, rollupView } from "../src/cost/rollup.ts";

// The phone's cost readout and ledger over `@hum/session`'s cost module,
// which parses Hum's answers (packages/session/test/client-cost.test.ts).

const kind = (amount: string, lines: number) => ({ amount, lines });
const open = {
  currency: "GBP",
  labour: { ms: 7_200_000, lines: 2, amount: "80.00" },
  parts: kind("0.00", 0),
  services: kind("0.00", 0),
  other: kind("20.00", 1),
  total: "100.00",
  excludes_labour: false,
};

test("shows server labour and total when every source allows money", () => {
  const r = costReadout(open, true);
  assert.equal(r.total, "100.00");
  assert.equal(r.excludes_labour, false);
  assert.equal(r.tiles[0]?.amount, "80.00");
  assert.deepEqual(
    r.shares.map((s) => [s.kind, s.share]),
    [
      ["labour", 0.8],
      ["other", 0.2],
    ],
  );
});

test("the labour endpoint denying money hides labour from tile, total and shares", () => {
  const r = costReadout(open, false);
  assert.equal(r.total, "20.00");
  assert.equal(r.excludes_labour, true);
  assert.equal(r.tiles[0]?.amount, undefined);
  assert.equal(r.tiles[0]?.ms, 7_200_000);
  assert.equal(
    r.shares.find((s) => s.kind === "labour"),
    undefined,
  );
  assert.equal(r.shares.find((s) => s.kind === "other")?.share, 1);
});

test("a cost denying labour keeps the server's visible total", () => {
  const { amount: _a, ...labour } = open.labour;
  const parsed = parseWorkOrderCost({
    ...open,
    labour,
    total: "20.00",
    excludes_labour: true,
  });
  assert.ok(parsed);
  const r = costReadout(parsed);
  assert.equal(r.total, "20.00");
  assert.equal(r.excludes_labour, true);
});

test("an answer for another record, site or person is dropped", () => {
  const a = scopeKey({
    record: "work_order",
    id: "w",
    siteId: "s",
    personId: "p",
  });
  const b = scopeKey({
    record: "work_order",
    id: "w",
    siteId: "s2",
    personId: "p",
  });
  const c = scopeKey({
    record: "work_order",
    id: "w",
    siteId: "s",
    personId: "q",
  });
  assert.notEqual(a, b);
  assert.notEqual(a, c);
  const loading = { status: "loading" as const, key: b };
  const stale = {
    status: "failed" as const,
    key: a,
    problem: "offline" as const,
  };
  assert.equal(settleByScope<{ key: string }>(loading, stale), loading);
});

test("hidden labour is never a filter; tapping a tile again clears it", () => {
  const hidden = costReadout(open, false);
  assert.equal(toggleKind(null, "labour", hidden), null);
  assert.equal(toggleKind(null, "other", hidden), "other");
  assert.equal(toggleKind("other", "other", hidden), null);
  // Totals stay the same whatever is filtered.
  assert.equal(hidden.total, "20.00");
});

const labourLine = {
  person_id: "p1",
  person_name: "Grace Mensah",
  started_at: "2026-12-07T09:00:00Z",
  ended_at: "2026-12-07T11:00:00Z",
  manual: false,
  ms: 7_200_000,
  time_id: "t1",
  cost_id: "c1",
  category: { key: "normal", name: "Normal", multiplier: "1" },
  corrections: [],
  cost: "80.00",
};
const labourBody = (excludes: boolean) => ({
  currency: "GBP",
  total_ms: 7_200_000,
  excludes_labour: excludes,
  ...(excludes ? {} : { total_cost: "80.00" }),
  lines: [labourLine],
});
const otherLine = (extra: Record<string, unknown> = {}) => ({
  id: "oc-1",
  cost_id: "row-2",
  work_order_id: "w1",
  description: "Skip hire",
  amount: "120.00",
  recorded_at: "2026-12-06T12:00:00.000Z",
  category: { name: "Hire", key: "hire" },
  receipt_media_id: "media-9",
  made_offline: false,
  added_by: "p2",
  added_by_name: "Sam Kim",
  corrections: [],
  ...extra,
});
const otherBody = (extra: Record<string, unknown> = {}) => ({
  currency: "GBP",
  lines: [otherLine()],
  ...extra,
});

test("ledger lines are oldest first and keep the server amounts", () => {
  const labour = parseWorkOrderLabour(labourBody(false));
  const other = parseOtherCosts(otherBody());
  assert.ok(labour && other);
  const lines = costLedger({ labour: labour.lines, other: other.lines }).map(
    costLine,
  );
  assert.deepEqual(
    lines.map((l) => [l.kind, l.title, l.amount]),
    [
      ["other", "Skip hire", "120.00"],
      ["labour", "Grace Mensah", "80.00"],
    ],
  );
});

test("labour rows are dropped unless both cost and labour allow money", () => {
  const { amount: _a, ...hours } = open.labour;
  const hiddenCost = parseWorkOrderCost({
    ...open,
    labour: hours,
    total: "20.00",
    excludes_labour: true,
  });
  const shownCost = parseWorkOrderCost(open);
  const other = parseOtherCosts(otherBody());
  assert.ok(hiddenCost && shownCost && other);
  const kinds = (cost: typeof shownCost, excludes: boolean) => {
    const labour = parseWorkOrderLabour(labourBody(excludes));
    assert.ok(labour);
    const view = projectWorkOrderCost(
      { cost, labour, other },
      { kind: null },
      "UTC",
    );
    return view.ledger.map((l) => l.kind);
  };
  // The cost endpoint hides labour while the labour endpoint shows it.
  assert.deepEqual(kinds(hiddenCost, false), ["other"]);
  // And the labour endpoint hiding it, whatever the cost said.
  assert.deepEqual(kinds(shownCost, true), ["other"]);
  assert.deepEqual(kinds(shownCost, false), ["other", "labour"]);
});

test("only visible work order tiles filter; asset tiles are static", () => {
  const hidden = costReadout(open, false);
  const [labour, , , other] = hidden.tiles;
  assert.ok(labour && other);
  assert.equal(tileFilters(labour, true), false);
  assert.equal(tileFilters(other, true), true);
  assert.equal(tileFilters(other, false), false);
  assert.equal(
    tileFilters({ kind: "parts", amount: "5.00", lines: 1 }, true),
    false,
  );
});

const hire = { key: "hire", name: "Hire", retired_at: null };

test("other costs offer correction only when the server allows it, with live categories", () => {
  const retired = {
    key: "old",
    name: "Old",
    retired_at: "2026-01-01T00:00:00.000Z",
  };
  const correct = (extra: Record<string, unknown>) => {
    const other = parseOtherCosts(otherBody(extra));
    assert.ok(other);
    return otherCorrection(other);
  };
  assert.deepEqual(
    correct({ may: { correct: true }, categories: [hire, retired] }),
    { categories: [{ key: "hire", name: "Hire" }] },
  );
  assert.equal(correct({ may: { correct: false }, categories: [hire] }), null);
  assert.equal(correct({ categories: [hire] }), null);
  assert.equal(
    correct({ may: { correct: true }, categories: [retired] }),
    null,
  );
  // A malformed category fails the read closed.
  assert.equal(
    parseOtherCosts(
      otherBody({ may: { correct: true }, categories: [{ key: 1 }] }),
    ),
    null,
  );
});

test("a correction body has exactly the server's keys and carries the receipt over", () => {
  const fix = {
    id: "oc-1",
    costId: "row-2",
    categoryKey: "hire",
    receiptId: "media-9",
  };
  const sent = correctionBody(fix, {
    description: " Skip hire, 2 days ",
    amount: " 140.00 ",
    categoryKey: "hire",
    reason: " Second day missed ",
  });
  assert.deepEqual(sent, {
    replaces: "row-2",
    description: "Skip hire, 2 days",
    amount: "140.00",
    category_key: "hire",
    receipt_media_id: "media-9",
    reason: "Second day missed",
  });
  assert.equal(
    correctionBody(
      { ...fix, receiptId: null },
      {
        description: "a",
        amount: "1.00",
        categoryKey: "hire",
        reason: "b",
      },
    ).receipt_media_id,
    null,
  );
});

test("a line's fix replaces its newest row and keeps its receipt", () => {
  const fixOf = (line: Record<string, unknown>) => {
    const parsed = parseOtherCosts({ currency: "GBP", lines: [line] });
    assert.ok(parsed);
    const [only] = costLedger({ labour: null, other: parsed.lines }).map(
      costLine,
    );
    assert.equal(only?.kind, "other");
    return only?.kind === "other" ? only.fix : undefined;
  };
  const { receipt_media_id: _, ...noReceipt } = otherLine();
  // Without the receipt field the line doesn't read, so it can't drop one.
  assert.equal(parseOtherCosts({ currency: "GBP", lines: [noReceipt] }), null);
  assert.deepEqual(fixOf(otherLine({ receipt_media_id: null })), {
    id: "oc-1",
    costId: "row-2",
    categoryKey: "hire",
    receiptId: null,
  });
  assert.deepEqual(fixOf(otherLine()), {
    id: "oc-1",
    costId: "row-2",
    categoryKey: "hire",
    receiptId: "media-9",
  });
});

test("groups each ledger day in the shared inset section (#649)", () => {
  const source = readFileSync(
    new URL("../src/cost/CostReadout.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    source,
    /import \{[^}]*\bSection\b[^}]*\} from "\.\.\/asset-types\/ui";/,
  );
  assert.match(
    source,
    /<Section key=\{day\.day \|\| "all"\} title=\{day\.label \|\| undefined\}>\s*\{day\.lines\.map\(\(line\) => \(\s*<LineRow/,
  );
  // No hand-built day header: the Section draws it (uppercase on iOS).
  assert.doesNotMatch(source, /\{day\.label\}/);
  // Rows sit on the section's inset, like the shared InfoRow.
  assert.match(
    source,
    /paddingHorizontal: spacing\.lg,\s*paddingVertical: spacing\.sm,/,
  );
});

test("the asset roll-up ledger is one shared section, not a card in a card (#649)", () => {
  const rollup = readFileSync(
    new URL("../src/cost/AssetCostRollup.tsx", import.meta.url),
    "utf8",
  );
  const details = readFileSync(
    new URL("../src/assets/AssetDetails.tsx", import.meta.url),
    "utf8",
  );
  // The roll-up is the record's strip, never inside Details.
  assert.doesNotMatch(details, /\bcost\b/);
  const tab = readFileSync(
    new URL("../src/locations/AssetsTab.tsx", import.meta.url),
    "utf8",
  );
  assert.match(tab, /strip: assetCost\?\.\(asset\.id\) \?\? null,/);
  // The groups sit in one Section titled with the newest-first count.
  assert.match(
    rollup,
    /<Section\s+title=\{t\("mobile\.cost\.rollup\.newestFirst",[\s\S]*?\}\)\}\s*>\s*\{view\.groups\.map\(\(group\) => \(\s*<GroupRow/,
  );
  assert.doesNotMatch(rollup, /accessibilityRole="header"/);
  // Show more stays below the section.
  assert.match(rollup, /<\/Section>\s*<\/View>\s*\{view\.more > 0 \?/);
  // Rows take the section inset; child lines sit under the title text.
  assert.match(rollup, /<View style=\{\{ paddingHorizontal: spacing\.lg \}\}>/);
  assert.match(rollup, /paddingLeft: 24,\s*paddingBottom: spacing\.sm,/);
});

test("stock part cost lines parse, format issuer metadata, keep negative credits and omit purchase links", () => {
  const issued = {
    id: "st-1",
    kind: "parts" as const,
    returned: false,
    name: "Late Seal Kit",
    quantity: 1.5,
    unit: "each",
    issuer: "Dana Reyes",
    amount: "12.0000",
    recorded_at: "2026-12-07T14:00:00.000Z",
  };
  const returned = {
    id: "st-2",
    kind: "parts" as const,
    returned: true,
    name: "Late Seal Kit",
    quantity: 0.5,
    unit: "each",
    issuer: "Dana Reyes",
    amount: "-4.0000",
    recorded_at: "2026-12-07T15:00:00.000Z",
  };
  const parsed = parseWorkOrderCost({
    ...open,
    parts: kind("8.00", 2),
    total: "108.00",
    part_lines: [issued, returned],
  });
  assert.ok(parsed);
  assert.deepEqual(parsed.part_lines, [issued, returned]);
  const lines = costLedger({
    labour: null,
    other: [],
    stockParts: parsed.part_lines,
  }).map(costLine);
  assert.equal(lines.length, 2);
  assert.equal(lines[0]?.title, "Late Seal Kit");
  assert.equal(lines[0]?.category, "Issued · 1.5 each · Dana Reyes");
  assert.equal(lines[0]?.amount, "12.00");
  assert.ok(!("purchase" in (lines[0] ?? {})));
  assert.equal(lines[1]?.category, "Returned · 0.5 each · Dana Reyes");
  assert.equal(lines[1]?.amount, "-4.00");
  assert.ok(!("purchase" in (lines[1] ?? {})));

  const page = parseAssetCostLines({
    scopes: [{ asset_id: "asset-b", total: "24.00" }],
    groups: [
      {
        key: "direct:asset-b:parts",
        kind: "parts",
        at: returned.recorded_at,
        scope: "asset-b",
        asset_id: "asset-b",
        work_order: null,
        amount: "12.00",
        hours_ms: null,
        lines: [returned],
      },
      {
        key: "checkpoint:wo-route:asset-b:parts",
        kind: "parts",
        at: issued.recorded_at,
        scope: "asset-b",
        asset_id: "asset-b",
        work_order: { id: "wo-route", code: "WO-ROUTE" },
        amount: "12.00",
        hours_ms: null,
        lines: [issued],
      },
    ],
    lines: 2,
    more: 0,
    next_cursor: null,
  });
  assert.ok(page);
  const groups = page.groups.map(rollupGroupOf);
  assert.equal(groups.length, 2);
  assert.equal(groups[0]?.workOrder, null);
  assert.deepEqual(groups[1]?.workOrder, {
    id: "wo-route",
    code: "WO-ROUTE",
  });
});

test("readRollup reads every page and works scope totals out without labour when the period excludes it (rule 7)", async () => {
  const sent: string[] = [];
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  const labourGroup = {
    key: "wo-1:labour",
    kind: "labour",
    at: "2026-12-07T14:00:00.000Z",
    scope: "asset-a",
    asset_id: "asset-a",
    work_order: { id: "wo-1", code: "WO-1" },
    amount: "10.00",
    hours_ms: 3_600_000,
    lines: [
      {
        ...labourLine,
        person_name: "Dana Reyes",
        started_at: "2026-12-07T14:00:00.000Z",
        ended_at: "2026-12-07T15:00:00.000Z",
        ms: 3_600_000,
        cost: "10.00",
      },
    ],
  };
  const api = costApi("https://hum.example.test", "tok", {
    fetch: async (input) => {
      const url = String(input);
      sent.push(url);
      if (url.includes("/cost/lines"))
        return json({
          scopes: [{ asset_id: "asset-a", total: "10.00" }],
          groups: url.includes("cursor=") ? [] : [labourGroup],
          lines: 1,
          more: 0,
          next_cursor: url.includes("cursor=") ? null : "next",
        });
      return json({
        currency: "USD",
        from: "2026-12-01",
        to: "2026-12-31",
        labour: { ms: 3_600_000, lines: 1 },
        parts: { amount: "0.00", lines: 0 },
        services: { amount: "0.00", lines: 0 },
        other: { amount: "0.00", lines: 0 },
        direct: { amount: "0.00", lines: 0 },
        total: "0.00",
        excludes_labour: true,
        work_orders: 1,
      });
    },
  });
  const result = await api.readRollup(
    {
      record: "asset",
      id: "asset-a",
      siteId: "s1",
      personId: "p1",
      from: "2026-12-01",
      to: "2026-12-31",
    },
    "k1",
  );
  assert.ok(result.status === "ready");
  assert.equal(result.readout.total, "0.00");
  assert.equal(result.readout.excludes_labour, true);
  assert.equal(sent.filter((url) => url.includes("/cost/lines")).length, 2);
  const view = rollupView(result.snap, { scope: null, kind: null }, 10, "UTC");
  assert.deepEqual(view.groups, []);
  assert.deepEqual([...view.totals], [["asset-a", "0.00"]]);
});
