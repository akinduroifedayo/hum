import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { it } from "node:test";
import type { PurchaseOrderDispatch } from "@hum/session";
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
const { PurchaseDispatchEntry } = await import(
  "../src/PurchaseDispatchEntry.tsx"
);

const dispatch: PurchaseOrderDispatch = {
  at: "2026-12-18T15:30:00.000Z",
  actor_name: "Example Purchasing Buyer",
  actor_role: "Storekeeper",
};
const zone = "America/Chicago";
const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: zone,
}).format(new Date(dispatch.at));
// The visible words: Hum's JSX runtime adds a screen-reader copy of `·` lines.
const text = (html: string) =>
  html
    .replace(/<span class="sr-only sr-spoken">[^<]*<\/span>/g, "")
    .replace(/<[^>]+>/g, "");
const render = (value: typeof dispatch) =>
  renderToStaticMarkup(
    createElement(PurchaseDispatchEntry, { dispatch: value, zone }),
  );

it("a recorded dispatch shows its result, who sent it and when, in the site's zone", () => {
  const html = render(dispatch);
  assert.match(html, new RegExp(`<time dateTime="${dispatch.at}">`));
  assert.equal(
    text(html),
    `DispatchedExample Purchasing Buyer, Storekeeper · ${when}`,
  );
});

it("a dispatch with no recorded role or person drops the separator with it", () => {
  assert.equal(
    text(render({ ...dispatch, actor_role: null })),
    `DispatchedExample Purchasing Buyer · ${when}`,
  );
  assert.equal(
    text(render({ ...dispatch, actor_name: null, actor_role: null })),
    `Dispatched${when}`,
  );
});

it("single and combined order pages show the dispatch inside Activity", () => {
  const read = (file: string) => readFileSync(new URL(file, src), "utf8");
  for (const [file, opens, entry] of [
    [
      "PurchaseOrderPage.tsx",
      "result?.order?.dispatch) && (",
      "<PurchaseDispatchEntry\n              dispatch={order.dispatch}\n              zone={site.time_zone}",
    ],
    [
      "LiveAllocatedOrder.tsx",
      "|| Boolean(dispatch)) && (",
      "<PurchaseDispatchEntry dispatch={dispatch} zone={zone} />",
    ],
  ] as const) {
    const page = read(file);
    const aside = page.slice(page.indexOf(opens));
    assert.ok(page.includes(opens), `${file} opens Activity for a dispatch`);
    const activity = aside.slice(0, aside.indexOf("</aside>"));
    assert.ok(activity.includes("{w.activity}</h2>"), file);
    assert.ok(activity.includes(entry), `${file} renders the dispatch entry`);
  }
});
