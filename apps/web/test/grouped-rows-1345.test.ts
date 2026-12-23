import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import type { WorkOrder } from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { queueList } from "../src/work-orders/queue-groups.ts";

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

const { GroupedRows } = await import("../src/work-orders/QueueRows.tsx");
const page = readFileSync(
  new URL("work-orders/WorkOrdersPage.tsx", src),
  "utf8",
);

const order = (id: string, finish_by: string): WorkOrder =>
  ({ id, finish_by, status: "planned", readiness: [] }) as unknown as WorkOrder;

// Tuesday 22 December 2026, 10:00 in New York.
const now = new Date("2026-12-22T15:00:00Z");
const orders = [
  order("spring", "2027-03-01T15:00:00Z"),
  order("late", "2026-12-20T15:00:00Z"),
  order("today", "2026-12-22T20:00:00Z"),
  order("alsoLate", "2026-12-21T15:00:00Z"),
];

const drawn = (byFinish: boolean) =>
  renderToStaticMarkup(
    createElement(GroupedRows, {
      ...queueList(orders, byFinish, now, "America/New_York"),
      level: 2,
      row: ({ id }: WorkOrder) =>
        createElement("li", { key: id, "data-row": id }),
    }),
  );
const rowsIn = (html: string) =>
  [...html.matchAll(/data-row="(\w+)"/g)].map(([, id]) => id);

describe("rows under their finish times (#1345)", () => {
  it("gives each group one heading with its count, and each order one row", () => {
    const html = drawn(true);
    assert.deepEqual(
      [...html.matchAll(/<h2 class="([^"]+)">(.*?)<\/h2>/g)].map(
        ([, name, words]) => [name, words?.replace(/<[^>]+>/g, "|")],
      ),
      [
        ["nq-head is-late", "Late||2||2 work orders||"],
        ["nq-head", "Today||1||1 work order||"],
        ["nq-head", "Later||1||1 work order||"],
      ],
    );
    assert.deepEqual(rowsIn(html), ["late", "alsoLate", "today", "spring"]);
  });

  it("draws one run with no heading when a choice orders the list", () => {
    const html = drawn(false);
    assert.doesNotMatch(html, /<h2|nq-group/);
    assert.deepEqual(rowsIn(html), ["spring", "late", "today", "alsoLate"]);
  });

  it("groups the narrow page's list too, and its pager follows that order", () => {
    assert.match(
      page,
      /<ul className="wo-narrow-rows">\s*<GroupedRows\s*\{\.\.\.queue\}\s*level=\{2\}/,
    );
    assert.match(
      page,
      /const listOrders = listBeside \|\| !tabular \? queue\.orders : register\.orders;/,
    );
    assert.match(
      page,
      /shown === "open" && !tabular\s*\? t\("web\.orderPage\.soonestFirst"\)/,
    );
  });
});
