import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import type { SiteRequest } from "@hum/session";
import ts from "typescript";
import type { ReviewItem } from "../src/review-model.ts";

// What the new look changes in the Inbox's and Requests' markup (#1352): a
// row's second line carries its words whole, a choice that wasn't saved says so
// above its buttons, and a request's three choices stay at the foot. With the
// switch off each stays as it was.
const src = new URL("../src/", import.meta.url);
const shared = globalThis as { triageRequests?: SiteRequest[] };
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
    // A static render runs no effect, so the page's list is given to it loaded.
    if (url.endsWith("/requests/useTriage.ts"))
      return {
        format: "module",
        source: `export const useTriage = () => ({
          list: { kind: "loaded", requests: globalThis.triageRequests, at: "" },
          reload() {},
          decide() {},
        });`,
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

// A static render reads the client copy of each store.
const react = createRequire(import.meta.url)("react");
const store = react.useSyncExternalStore;
react.useSyncExternalStore = (
  subscribe: unknown,
  get: () => unknown,
  server?: () => unknown,
) => store(subscribe, get, server ?? get);
const { createElement } = react;
const { renderToStaticMarkup } = await import("react-dom/server");
const { ReviewRows, ReviewSheet } = await import(
  "../src/conflicts/ReviewQueue.tsx"
);
const { TriagePage } = await import("../src/requests/TriagePage.tsx");
const { triageCopy: words } = await import("../src/triage-copy.ts");

const noop = () => {};
const HALL = "00000000-0000-4000-8000-0000000000b1";

const late: ReviewItem = {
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
    fields: { quantity: 1, seen_returned: 0 },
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
    current_fields: { quantity: "1.000", currency: "USD", amount: "8.0000" },
    version: 1,
  },
};

const rows = () =>
  renderToStaticMarkup(
    createElement(ReviewRows, {
      items: [late],
      selected: null,
      why: "all",
      record: "all",
      onWhy: noop,
      onRecord: noop,
      onSelect: noop,
      // biome-ignore lint/suspicious/noExplicitAny: the filters' first values
    } as any),
  );

const sheet = (problem: string | null) =>
  renderToStaticMarkup(
    createElement(ReviewSheet, {
      item: late,
      position: { at: 1, total: 1 },
      timeZone: "America/Chicago",
      online: true,
      show: String,
      problem,
      onMove: noop,
      onAccept: noop,
      onReject: async () => true,
      onOpenRecord: noop,
    }),
  );

const request: SiteRequest = {
  id: "00000000-0000-4000-8000-0000000000c1",
  site_id: null,
  asset_id: null,
  location_id: HALL,
  description: "Belt squeals at start-up",
  state: "sent",
  work_order_id: null,
  reject_reason: null,
  decided_at: null,
  decided_by: null,
  decided_by_name: null,
  created_at: "2026-12-20T07:00:00.000Z",
  created_by: null,
  photos: [],
};

const triage = (over: Partial<SiteRequest> = {}, online = true) => {
  shared.triageRequests = [{ ...request, ...over }];
  return renderToStaticMarkup(
    createElement(TriagePage, {
      initialRequestId: request.id,
      api: {},
      siteId: "33333333-3333-4333-8333-333333333333",
      siteName: "North plant",
      timeZone: "America/Chicago",
      orders: [],
      setting: null,
      assets: [],
      places: [{ id: HALL, name: "Hall 2", path: "Packaging" }],
      online,
      layout: "wide",
      filterRef: { current: null },
      drawer: { open: false, onOpen: noop, onClose: noop },
      notify: noop,
      onDecided: noop,
      onOpenOrder: noop,
      // biome-ignore lint/suspicious/noExplicitAny: only what the page reads
    } as any),
  );
};

/** The foot bar's buttons, in reading order. */
const foot = (html: string) => {
  const bar = html.split('class="wo-bar triage-bar"')[1]?.split("</main>")[0];
  return [...(bar ?? "").matchAll(/<button([^>]*)>(.*?)<\/button>/gs)].map(
    ([, attributes = "", inner = ""]) => ({
      label: inner.replace(/<[^>]+>/g, ""),
      filled: attributes.includes("hum-btn--primary"),
      disabled: attributes.includes("disabled"),
    }),
  );
};

const lookNext = () =>
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      documentElement: { dataset: { look: "next" } },
      addEventListener: noop,
    },
  });

describe("the Inbox and requests to decide in the new look", () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "document");
    delete shared.triageRequests;
  });

  it("puts what a row holds on one line that carries its words whole", () => {
    const off = rows();
    assert.match(off, /Example Seal/);
    assert.doesNotMatch(off, /inbox-row-second/);
    lookNext();
    const title = rows().match(
      /<span class="inbox-row-second" title="([^"]+)"/,
    )?.[1];
    assert.match(title ?? "", / · Late entry · .*Dana Example/);
  });

  it("says why a choice wasn't saved above the buttons that failed", () => {
    assert.doesNotMatch(sheet(null), /role="alert"/);
    const failed = sheet("Hum could not save it.");
    const said = failed.indexOf("Hum could not save it.");
    assert.ok(said > 0);
    assert.ok(said < failed.indexOf('class="review-decisions"'));
  });

  it("keeps Approve, Merge and Reject at the foot of a wide page", () => {
    const off = triage();
    assert.match(off, /triage-header-actions/);
    assert.deepEqual(foot(off), []);
    lookNext();
    const on = triage();
    assert.doesNotMatch(on, /triage-header-actions|triage-actions/);
    assert.deepEqual(foot(on), [
      { label: words.approve, filled: true, disabled: false },
      { label: words.merge, filled: false, disabled: false },
      { label: words.reject, filled: false, disabled: false },
    ]);
  });

  it("disables them with no connection and drops them once decided", () => {
    lookNext();
    assert.deepEqual(
      foot(triage({}, false)).map((button) => button.disabled),
      [true, true, true],
    );
    assert.deepEqual(foot(triage({ state: "rejected" })), []);
  });
});
