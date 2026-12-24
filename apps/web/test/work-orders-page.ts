/**
 * Draws the whole Work Orders page without a browser (#1345). A server render
 * runs no effects, so each of `uses` fires a control's own handler the first
 * time the page draws it, and the page redraws from what the handler changed.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { mock } from "node:test";
import { sampleSession, type WorkOrder } from "@hum/session";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { layoutFor } from "../src/shell-model.ts";
import type { WorkOrderChoices } from "../src/work-orders/WorkOrdersPage.tsx";
import { shownDetail } from "../src/work-orders-model.ts";
import { order } from "./week-fixtures.ts";

export type Props = Record<string, unknown>;
export interface Use {
  /** What to use, for a failure to name. */
  what: string;
  when: (type: unknown, props: Props) => boolean;
  fire: (props: Props) => void;
}
const seam = globalThis as unknown as {
  window: unknown;
  humWorks: unknown;
  humDrawn: (type: unknown, props: Props) => void;
  humEffects: Set<{ current: (() => void) | undefined }> | undefined;
};
// Modules make elements of their own while they load.
seam.humDrawn = () => {};
Object.assign(globalThis, { getComputedStyle: () => ({ fontSize: "16px" }) });

const src = new URL("../src/", import.meta.url);
const runtime = new URL("jsx/jsx-runtime.ts", src).href;
const module = (source: string) => ({
  format: "module" as const,
  source,
  shortCircuit: true,
});
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@hum/web-jsx/jsx-runtime")
      return { url: "hum-test:jsx", shortCircuit: true };
    if (specifier === "react" && context.parentURL?.startsWith(src.href))
      return { url: "hum-test:react", shortCircuit: true };
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    // Vite finds a file whose import leaves its ending out.
    if (
      specifier.startsWith(".") &&
      !/\.\w+$/.test(specifier) &&
      context.parentURL?.startsWith(src.href)
    )
      return next(`${specifier}.tsx`, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === "hum-test:jsx")
      return module(`
        import * as real from ${JSON.stringify(runtime)};
        const seen = (make) => (type, props, key) => {
          globalThis.humDrawn(type, props);
          return make(type, props, key);
        };
        export const Fragment = real.Fragment;
        export const jsx = seen(real.jsx);
        export const jsxs = seen(real.jsxs);`);
    if (url === "hum-test:react")
      return module(`
        import * as real from ${JSON.stringify(import.meta.resolve("react"))};
        export * from ${JSON.stringify(import.meta.resolve("react"))};
        export default real.default;
        // A server render asks for what a store holds before the browser runs.
        // Only a store may see a document: react-aria would listen to it.
        const read = (now) => () => {
          globalThis.document = {
            documentElement: {},
            querySelectorAll: () => [],
          };
          try {
            return now();
          } finally {
            delete globalThis.document;
          }
        };
        export const useSyncExternalStore = (watch, now) =>
          real.useSyncExternalStore(watch, read(now), read(now));
        export const useEffect = (run) => {
          if (!globalThis.humEffects) return;
          const end = real.useRef(undefined);
          end.current?.();
          end.current = run() ?? undefined;
          globalThis.humEffects.add(end);
        };`);
    if (url.endsWith("/work-orders/useWorkOrders.ts"))
      return module(`
        export const useWorkOrders = () => globalThis.humWorks;`);
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return module("export default '';");
    if (!url.endsWith(".tsx")) return next(url, context);
    return module(
      // Vite names the kind of build.
      ts.transpileModule(
        readFileSync(new URL(url), "utf8").replaceAll(
          "import.meta.env.DEV",
          "false",
        ),
        {
          fileName: url,
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.ReactJSX,
            jsxImportSource: "@hum/web-jsx",
          },
        },
      ).outputText,
    );
  },
});
const { unsavedDraft } = await import("../src/unsaved-draft.ts");
const { WorkOrdersPage } = await import(
  "../src/work-orders/WorkOrdersPage.tsx"
);

// Tuesday 22 December 2026, 10:00 at the sample site in Chicago.
mock.timers.enable({
  apis: ["Date"],
  now: new Date("2026-12-22T16:00:00Z"),
});

const nothing = () => {};
const site = sampleSession.sites[0];

/** One invented job. */
export const job = (id: string, more: Partial<WorkOrder> = {}): WorkOrder =>
  order({
    id,
    code: `WO-${id}`,
    title: `Job ${id}`,
    site_id: site?.id,
    ...more,
  });

/** Draws `element` at a width, using each of `uses` once, in order. */
export function draw(element: ReactNode, width: number, uses: Use[] = []) {
  const left = [...uses];
  const drawn: { type: unknown; props: Props }[] = [];
  seam.window = {
    innerWidth: width,
    location: new URL("https://hum.test/"),
    matchMedia: () => ({ matches: false }),
  };
  seam.humDrawn = (type, props) => {
    drawn.push({ type, props });
    if (!left[0]?.when(type, props)) return;
    left.shift()?.fire(props);
  };
  const html = renderToStaticMarkup(element);
  assert.deepEqual(
    left.map(({ what }) => what),
    [],
    "every control was there to use",
  );
  return { html, drawn };
}

/** Draws `element` with its effects run, and says which typing it holds. */
export function drawHeld(element: ReactNode, uses: Use[] = []) {
  const effects: typeof seam.humEffects = new Set();
  seam.humEffects = effects;
  try {
    const { html } = draw(element, 1280, uses);
    return { html, held: unsavedDraft() };
  } finally {
    for (const { current } of effects) current?.();
    seam.humEffects = undefined;
  }
}

/** What the page reads: these jobs, each with its record loaded. */
export function hold(orders: readonly WorkOrder[]) {
  const at = "2026-12-22T16:00:00Z";
  seam.humWorks = {
    list: {
      kind: "loaded",
      at,
      view: {
        work_orders: orders,
        sub_types: [],
        shifts: [],
        crews: [],
        people: [],
        break_in_work_order_ids: [],
      },
    },
    details: Object.fromEntries(
      orders.map((one) => [
        one.id,
        { kind: "loaded", at, detail: shownDetail(undefined, one) },
      ]),
    ),
    reload: nothing,
    loadDetail: nothing,
  };
}

/** Draws the page at a width, using each of `uses` once, in order. */
export function drawPage({
  orders,
  width,
  opening = null,
  choices = {},
  uses = [],
}: {
  orders: readonly WorkOrder[];
  width: number;
  /** The record that is open. */
  opening?: string | null;
  choices?: Partial<WorkOrderChoices>;
  uses?: Use[];
}) {
  hold(orders);
  return draw(
    createElement(WorkOrdersPage, {
      session: sampleSession,
      personId: "p-1",
      api: {} as never,
      assets: [],
      assetTypes: new Map(),
      places: [],
      online: true,
      layout: layoutFor(width),
      filterRef: { current: null },
      drawer: { open: false, onOpen: nothing, onClose: nothing },
      notify: nothing,
      onRefused: nothing,
      opening,
      onOpened: nothing,
      kept: {
        ref: {
          current: {
            siteId: site?.id ?? "",
            replays: 0,
            choices: {
              board: "work_orders",
              shown: "open",
              query: "",
              chosen: [],
              filters: {
                mine: false,
                statuses: [],
                notReady: false,
                unplanned: false,
                sort: null,
              },
              dense: false,
              display: { hidden: [], group: null, folded: [] },
              kind: null,
              scroll: { list: 0, queue: 0 },
              ...choices,
            },
          },
        },
        replays: 1,
      },
      onHome: nothing,
      onOpenAsset: nothing,
      onDowntimeChanged: nothing,
      requestsWaiting: null,
      onCountsChanged: nothing,
    }),
    width,
    uses,
  );
}
