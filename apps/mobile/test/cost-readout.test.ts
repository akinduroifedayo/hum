import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { costApi } from "../src/cost/api.ts";
import {
  correctionBody,
  costLines,
  costReadout,
  labourHidesMoney,
  parseAssetCostLinesPage,
  parseLabourLines,
  parseOtherCostLines,
  parseOtherCosts,
  parsePeriodCost,
  parseWorkOrderCost,
  scopeKey,
  settle,
  tileFilters,
  toggleKind,
} from "../src/cost/model.ts";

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
      ["parts", 0],
      ["services", 0],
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

test("invalid bodies fail closed", () => {
  assert.equal(parseWorkOrderCost(null), null);
  assert.equal(parseWorkOrderCost({ ...open, total: "1e3" }), null);
  assert.equal(parseWorkOrderCost({ ...open, currency: "gbp" }), null);
  // Labour money alongside excludes_labour is inconsistent.
  assert.equal(parseWorkOrderCost({ ...open, excludes_labour: true }), null);
  // Money missing where the server said it allows it.
  const { amount: _a, ...labour } = open.labour;
  assert.equal(parseWorkOrderCost({ ...open, labour }), null);
  assert.equal(parsePeriodCost(open), null);
  assert.ok(
    parsePeriodCost({
      ...open,
      direct: kind("0.00", 0),
      from: "2026-11-08",
      to: "2026-12-08",
      work_orders: 3,
    }),
  );
  assert.equal(labourHidesMoney({}), null);
  assert.equal(labourHidesMoney({ excludes_labour: false }), false);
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
  assert.equal(settle(loading, stale), loading);
});

test("hidden labour is never a filter; tapping a tile again clears it", () => {
  const hidden = costReadout(open, false);
  assert.equal(toggleKind(null, "labour", hidden), null);
  assert.equal(toggleKind(null, "other", hidden), "other");
  assert.equal(toggleKind("other", "other", hidden), null);
  // Totals stay the same whatever is filtered.
  assert.equal(hidden.total, "20.00");
});

const labourBody = (excludes: boolean) => ({
  currency: "GBP",
  total_ms: 7_200_000,
  excludes_labour: excludes,
  lines: [
    {
      person_name: "Grace Mensah",
      started_at: "2026-12-07T09:00:00Z",
      category: { key: "normal", name: "Normal", multiplier: "1" },
      ms: 7_200_000,
      ...(excludes ? {} : { cost: "80.00" }),
    },
  ],
});
const otherBody = {
  currency: "GBP",
  lines: [
    {
      id: "o1",
      description: "Crane hire",
      amount: "20.00",
      recorded_at: "2026-12-06T12:00:00Z",
      category: { key: "hire", name: "Hire" },
    },
  ],
};

test("ledger lines are oldest first and keep the server amounts", () => {
  const labour = parseLabourLines(labourBody(false));
  const other = parseOtherCostLines(otherBody);
  assert.ok(labour && other);
  const lines = costLines({
    labour: labour.lines,
    other,
    labourAllowed: true,
  });
  assert.deepEqual(
    lines.map((l) => [l.kind, l.title, l.amount]),
    [
      ["other", "Crane hire", "20.00"],
      ["labour", "Grace Mensah", "80.00"],
    ],
  );
});

test("labour rows are dropped unless both cost and labour allow money", () => {
  const labour = parseLabourLines(labourBody(false));
  const other = parseOtherCostLines(otherBody);
  assert.ok(labour && other);
  // The cost endpoint hides labour while the labour endpoint shows it.
  const { amount: _a, ...hours } = open.labour;
  const cost = parseWorkOrderCost({
    ...open,
    labour: hours,
    total: "20.00",
    excludes_labour: true,
  });
  assert.ok(cost);
  const readout = costReadout(cost, !labour.excludes_labour);
  const lines = costLines({
    labour: labour.lines,
    other,
    labourAllowed: !readout.excludes_labour,
  });
  assert.deepEqual(
    lines.map((l) => l.kind),
    ["other"],
  );
  // And the labour endpoint hiding it, whatever the cost said.
  const hidden = parseLabourLines(labourBody(true));
  assert.ok(hidden);
  assert.equal(hidden.excludes_labour, true);
  assert.equal(
    costReadout(open, !hidden.excludes_labour).excludes_labour,
    true,
  );
});

test("invalid ledger bodies fail closed", () => {
  assert.equal(parseLabourLines({ excludes_labour: false }), null);
  assert.equal(
    parseLabourLines({
      excludes_labour: false,
      lines: [{ ...labourBody(false).lines[0], cost: "lots" }],
    }),
    null,
  );
  assert.equal(parseOtherCostLines({ lines: [{ id: "o1" }] }), null);
  assert.equal(
    parseOtherCostLines({
      lines: [{ ...otherBody.lines[0], recorded_at: "soon" }],
    }),
    null,
  );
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

const otherLine = (extra: Record<string, unknown> = {}) => ({
  id: "oc-1",
  description: "Skip hire",
  amount: "120.00",
  recorded_at: "2026-12-01T10:00:00.000Z",
  category: { name: "Hire", key: "hire" },
  cost_id: "row-2",
  receipt_media_id: "media-9",
  corrections: [],
  ...extra,
});
const hire = { key: "hire", name: "Hire", retired_at: null };

test("other costs offer correction only when the server allows it, with live categories", () => {
  const body = (extra: Record<string, unknown>) => ({
    lines: [otherLine()],
    ...extra,
  });
  const retired = {
    key: "old",
    name: "Old",
    retired_at: "2026-01-01T00:00:00.000Z",
  };
  assert.deepEqual(
    parseOtherCosts(
      body({ may: { correct: true }, categories: [hire, retired] }),
    )?.correct,
    { categories: [{ key: "hire", name: "Hire" }] },
  );
  assert.equal(
    parseOtherCosts(body({ may: { correct: false }, categories: [hire] }))
      ?.correct,
    null,
  );
  assert.equal(parseOtherCosts(body({ categories: [hire] }))?.correct, null);
  assert.equal(
    parseOtherCosts(body({ may: { correct: true }, categories: [retired] }))
      ?.correct,
    null,
  );
  // A malformed category turns correction off but keeps the lines.
  const odd = parseOtherCosts(
    body({ may: { correct: true }, categories: [{ key: 1 }] }),
  );
  assert.equal(odd?.correct, null);
  assert.equal(odd?.lines.length, 1);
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

test("a line without receipt_media_id can't be corrected", () => {
  const fixOf = (line: Record<string, unknown>) => {
    const parsed = parseOtherCostLines({ lines: [line] });
    assert.ok(parsed);
    const [only] = costLines({
      labour: [],
      other: parsed,
      labourAllowed: true,
    });
    assert.equal(only?.kind, "other");
    return only?.kind === "other" ? only.fix : undefined;
  };
  const { receipt_media_id: _, ...noReceipt } = otherLine();
  assert.equal(fixOf(noReceipt), null);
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
  const lines = costLines({
    labour: [],
    other: [],
    labourAllowed: true,
    stockParts: parsed.part_lines,
  });
  assert.equal(lines.length, 2);
  assert.equal(lines[0]?.title, "Late Seal Kit");
  assert.equal(lines[0]?.category, "Issued · 1.5 each · Dana Reyes");
  assert.equal(lines[0]?.amount, "12.00");
  assert.ok(!("purchase" in (lines[0] ?? {})));
  assert.equal(lines[1]?.category, "Returned · 0.5 each · Dana Reyes");
  assert.equal(lines[1]?.amount, "-4.00");
  assert.ok(!("purchase" in (lines[1] ?? {})));

  const page = parseAssetCostLinesPage({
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
    next_cursor: null,
  });
  assert.ok(page);
  assert.equal(page.groups.length, 2);
  assert.equal(page.groups[0]?.workOrder, null);
  assert.deepEqual(page.groups[1]?.workOrder, {
    id: "wo-route",
    code: "WO-ROUTE",
  });
});

test("readRollup recomputes scope totals without labour when period excludes labour (rule 7)", async () => {
  const api = costApi("https://hum.example.test", "tok", {
    fetch: async (input) => {
      const url = String(input);
      if (url.includes("/cost/lines")) {
        return new Response(
          JSON.stringify({
            scopes: [{ asset_id: "asset-a", total: "10.00" }],
            groups: [
              {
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
                    person_name: "Dana Reyes",
                    started_at: "2026-12-07T14:00:00.000Z",
                    ended_at: "2026-12-07T15:00:00.000Z",
                    category: { name: "Normal" },
                    ms: 3_600_000,
                    cost: "10.00",
                    no_rate: false,
                  },
                ],
              },
            ],
            next_cursor: null,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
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
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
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
  assert.equal(result.status, "ready");
  assert.equal(result.readout.total, "0.00");
  assert.equal(result.readout.excludes_labour, true);
  assert.deepEqual(result.groups, []);
  assert.deepEqual(result.scopes, [{ asset_id: "asset-a", total: "0.00" }]);
});
