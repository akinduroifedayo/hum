import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { it } from "node:test";
import ts from "typescript";
import type { ReviewItem } from "../src/review-model.ts";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { ReviewSheet } = await import("../src/conflicts/ReviewQueue.tsx");

const ISSUE = "11111111-1111-4111-8111-111111111111";
const item: ReviewItem = {
  entry: {
    id: "22222222-2222-4222-8222-222222222222",
    site_id: "33333333-3333-4333-8333-333333333333",
    table_name: "part_movement",
    record_id: "44444444-4444-4444-8444-444444444444",
    status: "open",
    version: 1,
    late_reason: "closed",
    late_at: "2026-12-20T07:00:00.000Z",
    late_was: null,
    op: "create",
    fields: { issue_id: ISSUE, quantity: 1, seen_returned: 0 },
    change_id: "late-return",
    client_person_id: "55555555-5555-4555-8555-555555555555",
    client_name: "Dana Example",
    client_device: "phone",
    client_made_at: "2026-12-20T07:06:00.000Z",
    client_made_offline: true,
    client_received_at: "2026-12-20T07:08:00.000Z",
    resolution: null,
    resolved_by: null,
    resolved_name: null,
    resolved_at: null,
    reject_reason: null,
  },
  author: { roles: ["Technician"], guest: false },
  record: {
    code: "SEAL-1",
    name: "Example Seal",
    state: "closed",
    work_order_id: "66666666-6666-4666-8666-666666666666",
    current_fields: {
      issue_id: ISSUE,
      quantity: "1.000",
      pending: true,
      currency: "USD",
      amount: "8.0000",
      work_order_code: "WO-1109",
    },
    version: 1,
  },
};
const sheet = (shown: ReviewItem, reviewer = true) =>
  renderToStaticMarkup(
    createElement(ReviewSheet, {
      item: shown,
      position: { at: 1, total: 1 },
      timeZone: "America/Chicago",
      online: true,
      show: String,
      onMove: () => {},
      ...(reviewer && { onAccept: () => {}, onReject: async () => true }),
      onOpenRecord: () => {},
    }),
  );
const card = (html: string) =>
  /<section class="review-wasnow".*?<\/section>/s.exec(html)?.[0];

it("keeps an author's sent entry readable without decision controls", () => {
  const sent = sheet(item, false);
  assert.match(sent, /Sent for review/);
  assert.ok(card(sent));
  assert.doesNotMatch(sent, /review-decisions|Your decision|Reject with/);
  assert.match(sheet(item), /review-decisions/);
});

it("shows a late stock movement's entry, author and role, never its ids", () => {
  const html = sheet(item);
  const shown = card(html) ?? "";
  assert.match(shown, /Returned/);
  assert.match(shown, /Dana Example · Technician/);
  assert.doesNotMatch(html, new RegExp(ISSUE));
});

it("names a contractor's guest login and leaves out a role Hum doesn't know", () => {
  assert.match(
    sheet({ ...item, author: { roles: [], guest: true } }),
    /Dana Example · Contractor guest/,
  );
  assert.doesNotMatch(sheet({ ...item, author: null }), /Dana Example · /);
});

it("draws no box when an entry has nothing to compare", () => {
  const { entry } = item;
  const html = sheet({
    ...item,
    author: null,
    record: null,
    entry: { ...entry, table_name: "asset", op: "update", fields: {} },
  });
  assert.equal(card(html), undefined);
});

const count: ReviewItem = {
  entry: {
    ...item.entry,
    table_name: "part_bin_count",
    late_reason: "count_discrepancy",
    late_was: { expected_quantity: "10.000" },
    fields: {
      quantity: "8.000",
      proposed_adjustment: "-2.000",
      reason: "Two seals missing",
    },
  },
  record: null,
};

it("shows a held count's cost variance, and no empty row without cost access", () => {
  const permitted = card(
    sheet({
      ...count,
      entry: {
        ...count.entry,
        cost_variance: { amount: "16.0000", currency: "USD" },
      },
    }),
  );
  assert.match(permitted ?? "", /Cost variance.*16\.00/s);
  const withheld = card(sheet(count)) ?? "";
  assert.match(withheld, /Two seals missing/);
  assert.doesNotMatch(withheld, /Cost variance|\$/);
});
