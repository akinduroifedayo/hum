import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import { type PmCapabilities, pmCapabilities } from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { pmDetailView } from "../src/pms-model.ts";
import {
  BY_PERSON,
  openOrder,
  orderBody,
  PAUSED,
  pmDetail,
  pmRow,
} from "./pm-state-samples.ts";

// Node strips types from .ts but can't load .tsx or .css.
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
    if (url.endsWith(".css"))
      return { format: "module", source: "", shortCircuit: true };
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

const { PmOrderFlag, PmRefusalNote, PmStateNotes, SwitchDialog } = await import(
  "../src/pms/PmSwitch.tsx"
);
const { PmsPage } = await import("../src/pms/PmScreens.tsx");

const none = () => undefined;
/** What the page shows; the spoken copy of a · line is left out. */
const words = (html: string) =>
  html
    .replace(/<svg.*?<\/svg>/gs, "")
    .replace(/<span class="sr-only sr-spoken">[^<]*<\/span>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&gt;", ">")
    .replace(/\s+/g, " ")
    .trim();
const button = (html: string, text: string) => {
  const found = html
    .match(/<button.*?<\/button>/gs)
    ?.find((b) => words(b) === text);
  assert.ok(found, `no ${text} button in ${words(html)}`);
  return found;
};

describe("switch dialog", () => {
  const dialog = (
    move: "off" | "on",
    detail: ReturnType<typeof pmDetail>,
    online = true,
  ) =>
    renderToStaticMarkup(
      createElement(SwitchDialog, {
        move,
        view: pmDetailView(detail),
        today: "2026-12-13",
        online,
        send: async () => ({ ok: true as const, value: detail }),
        read: async () => ({ ok: true as const, value: detail }),
        onDone: none,
        onRead: none,
        onLeft: none,
        onOpenWorkOrder: none,
        onClose: none,
      }),
    );

  it("names the PM and the open order that stays, and asks for a reason", () => {
    const html = dialog("off", pmDetail({}, openOrder));
    const text = words(html);
    assert.match(
      text,
      /Switch off this PM\? Inspect air intake and filters · PM-0142/,
    );
    assert.match(text, /WO-1130 stays open · Scheduled · Due 14 Dec\./);
    assert.match(text, /Reason \(required\)/);
    assert.doesNotMatch(button(html, "Switch off"), /disabled/);
  });
  it("offline, says why and turns the write off", () => {
    const html = dialog("off", pmDetail(), false);
    assert.match(words(html), /Connect to switch this PM off\. Your reason/);
    assert.match(button(html, "Switch off"), /disabled/);
  });
  it("switching on asks for no reason, and says what the asset still holds back", () => {
    const html = dialog(
      "on",
      pmDetail({ ...PAUSED, ...BY_PERSON, start_on_chosen: false }),
    );
    assert.doesNotMatch(html, /<textarea/);
    assert.match(words(html), /Its schedule starts today\./);
    assert.match(words(html), /The asset is Out of service/);
  });
  it("a refusal explains itself and links the open order", () => {
    const html = renderToStaticMarkup(
      createElement(PmRefusalNote, {
        answer: {
          kind: "refused",
          refusal: "open_order",
          now: pmDetail({}, openOrder),
        },
        onOpenWorkOrder: none,
      }),
    );
    assert.equal(
      words(html),
      "This PM already has an open work order. Open WO-1130",
    );
  });
});

describe("planner flag", () => {
  it("shows on the PM with a link to the order", () => {
    const html = renderToStaticMarkup(
      createElement(PmStateNotes, {
        view: pmDetailView(pmDetail(PAUSED, openOrder)),
        timeZone: "UTC",
        onOpenWorkOrder: none,
      }),
    );
    assert.match(words(html), /Paused · Out of service\./);
    assert.match(words(html), /Planner flag · WO-1130 stays open\./);
    button(html, "Open WO-1130");
  });
  it("shows on the order, with the asset's state when it is known", () => {
    const flag = (by: "in_storage" | null) =>
      words(renderToStaticMarkup(createElement(PmOrderFlag, { by })));
    assert.match(flag("in_storage"), /^Planner flag · Asset In storage/);
    assert.match(flag(null), /^Planner flag · Asset not in service/);
  });
});

const planner = pmCapabilities(["Planner"]);
const viewer = pmCapabilities(["Viewer"]);
type Options = {
  rows?: ReturnType<typeof pmRow>[] | null;
  may?: PmCapabilities;
  online?: boolean;
  failed?: string | null;
  screen?: "list" | "stale";
};
function page({
  rows = null,
  may = planner,
  online = true,
  failed = null,
  screen = "stale",
}: Options) {
  const pms = {
    api: {},
    siteId: "site",
    online,
    may,
    screen: { kind: screen },
    query: "",
    filter: "all",
    listScroll: { current: 0 },
    leftFrom: { current: null },
    kind: "all",
    setKind: none,
    openNewRoute: none,
    pmId: "",
    routes: { saved: undefined, failed: null, busy: false, reload: none },
    route: undefined,
    list: {
      saved: rows ? { value: rows, at: "2026-12-13T09:42:00.000Z" } : undefined,
      failed,
      busy: false,
      reload: none,
      put: none,
    },
  } as unknown as Parameters<typeof PmsPage>[0]["pms"];
  return renderToStaticMarkup(
    createElement(PmsPage, {
      pms,
      pmMeters: {} as Parameters<typeof PmsPage>[0]["pmMeters"],
      siteName: "Sample Plant",
      timeZone: "UTC",
      notify: none,
      onOpenWorkOrder: none,
      onOpenAsset: none,
      onDirty: none,
    }),
  );
}

describe("stale list", () => {
  const stale = { needs_attention: true, last_completed_on: "2026-11-02" };
  const raisable = pmRow(stale);
  const open = pmRow({
    ...stale,
    id: "66666666-6666-4666-8666-666666666666",
    code: "PM-0190",
    title: "Inspect conveyor tracking",
    open_work_order: orderBody,
  });
  const off = pmRow({
    ...stale,
    ...BY_PERSON,
    state: "switched_off",
    id: "77777777-7777-4777-8777-777777777777",
    code: "PM-0201",
  });
  const raise =
    /aria-label="Raise work order for Inspect air intake and filters, PM-0142"/g;

  it("offers the raise only on the PM a Planner can raise", () => {
    const html = page({ rows: [raisable, open, off, pmRow()] });
    assert.equal(html.match(raise)?.length, 1);
    assert.equal(html.match(/class="pm-stale-row"/g)?.length, 3);
    button(html, "Open order WO-1130");
    assert.match(words(html), /Drive Motor M-304 AST-0304 Last done 2 Nov/);
    assert.match(words(html), /Switched off/);
    assert.doesNotMatch(html, /hum-btn--primary/);
  });
  it("gives a reader the list without the raise, and nobody a raise offline", () => {
    const reader = page({ rows: [raisable, open], may: viewer });
    assert.doesNotMatch(reader, raise);
    button(reader, "Open order WO-1130");
    const offline = page({ rows: [raisable], online: false });
    assert.doesNotMatch(offline, raise);
    assert.match(words(offline), /Showing PMs saved at 09:42/);
  });
  it("explains an empty list and leads back to PMs", () => {
    const html = page({ rows: [pmRow()] });
    assert.match(
      words(html),
      /No PMs were last done more than one interval ago/,
    );
    assert.match(button(html, "Back to PMs"), /hum-btn--secondary/);
  });
  it("covers loading, a failed load, a failed refresh, offline and lost access", () => {
    assert.match(page({}), /pm-skeleton/);
    button(page({ failed: "server_error" }), "Try again");
    const kept = page({ rows: [raisable], failed: "server_error" });
    assert.match(words(kept), /Showing the saved list\./);
    button(kept, "Try again");
    const offline = page({ online: false });
    assert.match(words(offline), /PMs aren’t saved on this device/);
    assert.doesNotMatch(offline, /Try again/);
    const refused = page({ failed: "role_refused" });
    assert.match(refused, /pm-empty/);
    assert.doesNotMatch(refused, /Try again/);
  });
});

describe("PM list", () => {
  it("limits asset PM reads to the lists so Back refreshes a retired PM", () => {
    const hook = readFileSync(new URL("pms/usePms.ts", src), "utf8");
    assert.match(
      hook,
      /const pmRows = usePmRead\(\s*siteId,\s*enabled && onList,\s*online,\s*loadList,/,
    );
  });

  it("shows the state, what the state leaves out, and the way to the stale list", () => {
    const html = page({
      screen: "list",
      rows: [
        pmRow(),
        pmRow({
          ...PAUSED,
          ...BY_PERSON,
          id: "66666666-6666-4666-8666-666666666666",
          open_work_order: orderBody,
        }),
      ],
    });
    const text = words(html);
    assert.match(text, /14 Dec On /);
    assert.match(text, /Out of service · Switched off · WO-1130 flagged/);
    assert.match(
      button(html, "Last done > one interval"),
      /hum-btn--secondary/,
    );
    assert.equal(html.match(/hum-btn--primary/g)?.length, 1);
  });
});
