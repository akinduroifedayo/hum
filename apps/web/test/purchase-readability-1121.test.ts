import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { PurchaseOrderRecord, PurchaseRequestRecord } from "@hum/session";
import ts from "typescript";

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
const { LivePurchaseAllocations } = await import(
  "../src/LivePurchaseAllocations.tsx"
);
const { PurchaseReceiving } = await import("../src/PurchaseReceiving.tsx");
const { CommentThreadState } = await import("../src/comments/Thread.tsx");

const work = "263d96ee-0c5d-4a53-9c57-5d1a5a1f0c11";
const named = {
  work_order_id: work,
  units: 8,
  code: "WO-0001",
  title: "Replace bearing on M-304",
};

test("splitting a request names its work order and uses the shared fields", () => {
  const source = {
    id: "request-1",
    site_id: "site-1",
    version: 1,
    status: "approved",
    part_id: "part-1",
    part_name: "Conveyor V-Belt",
    requested_units: 8,
    allocation_remaining: 8,
    terms: { stock_units: 8 },
    allocation_jobs: [named],
    jobs: [named],
  } as unknown as PurchaseRequestRecord;
  const html = renderToStaticMarkup(
    createElement(LivePurchaseAllocations, {
      site: "site-1",
      sources: [source],
      online: true,
      onBack: () => {},
      onSaved: () => {},
      refresh: () => {},
      loading: false,
    }),
  );
  assert.ok(!html.includes(work));
  assert.match(html, /WO-0001 · Replace bearing on M-304/);
  const inputs = html.match(/<input\b(?![^>]*type="hidden")[^>]*>/g) ?? [];
  assert.equal(inputs.length, 2);
  for (const input of inputs) assert.match(input, /hum-input at-input/);
  assert.equal(html.match(/<button\b[^>]*role="combobox"/g)?.length, 1);
  assert.doesNotMatch(html, /<select\b[^>]*class="hum-input/);
});

test("received work is named, and the link still opens the exact work order", () => {
  const order = {
    id: "order-1",
    site_id: "site-1",
    terms: { pack_size: 1, whole_pack_only: false },
    receiving: {
      enabled: true,
      due: 8,
      request_id: "request-1",
      jobs: [work],
      job_names: [named],
      history: [
        {
          id: "receipt-1",
          operation_id: "operation-1",
          received_at: "2026-12-18T15:00:00Z",
          accepted: 2,
          damaged: 0,
          held: 0,
          due: 8,
        },
      ],
    },
  } as unknown as PurchaseOrderRecord;
  const html = renderToStaticMarkup(
    createElement(PurchaseReceiving, {
      order,
      zone: "America/Chicago",
      refresh: () => {},
      onOpenJob: () => {},
    }),
  );
  assert.ok(!html.includes(work));
  assert.match(
    html,
    /<button[^>]*purchase-link[^>]*><span[^>]*>WO-0001 · Replace bearing on M-304</,
  );
});

test("an empty thread names who can read its own record", () => {
  const state = (table: string) =>
    renderToStaticMarkup(
      createElement(CommentThreadState, {
        thread: {
          ref: { table },
          rows: { viewer: { may_comment: true } },
          comments: [],
          online: true,
        } as unknown as Parameters<typeof CommentThreadState>[0]["thread"],
      }),
    );
  const order = state("purchase_order");
  assert.match(order, /Everyone who can read this purchase order sees it\./);
  assert.doesNotMatch(order, /work order/);
  assert.match(
    state("work_order"),
    /Everyone who can read this work order sees it\./,
  );
});
