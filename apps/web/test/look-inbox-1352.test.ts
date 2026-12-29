import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import type { AgentProposalRow, SiteRequest } from "@hum/session";
import ts from "typescript";
import type { ReviewItem } from "../src/review-model.ts";
import { asksNobody } from "./approval-asker.ts";
import { cssRules } from "./css-rules.ts";

// The Inbox's and Requests' markup (#1352): a row's second line carries its
// words whole, a choice that wasn't saved says so above its buttons, and a
// request's three choices stay at the foot.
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
const { ProposalBlock } = await import("../src/conflicts/ProposalBlock.tsx");
const { SheetHead } = await import("../src/conflicts/SheetParts.tsx");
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
      asker: asksNobody,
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

describe("the Inbox and requests to decide", () => {
  afterEach(() => {
    delete shared.triageRequests;
  });

  it("puts what a row holds on one line that carries its words whole", () => {
    assert.match(rows(), /Example Seal/);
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
    const on = triage();
    assert.deepEqual(foot(on), [
      { label: words.approve, filled: true, disabled: false },
      { label: words.merge, filled: false, disabled: false },
      { label: words.reject, filled: false, disabled: false },
    ]);
  });

  it("disables them with no connection and drops them once decided", () => {
    assert.deepEqual(
      foot(triage({}, false)).map((button) => button.disabled),
      [true, true, true],
    );
    assert.deepEqual(foot(triage({ state: "rejected" })), []);
  });

  it("makes a narrow request's panel as wide as the details under it", () => {
    assert.match(
      readFileSync(new URL("requests.css", src), "utf8"),
      /\n\.is-compact \.wo-page\.triage-request \{\s*max-width: none;/,
    );
  });

  // What a page never shows is left out of it, not drawn and then hidden.
  it("hides no picture or icon at every width", () => {
    const hidden = [
      "agent-proposals",
      "asset-types",
      "conflicts",
      "default-pms",
      "import",
      "labour/labour-settings",
      "mail-service",
      "request-view",
      "requests",
      "sites",
    ].flatMap((sheet) =>
      cssRules(readFileSync(new URL(`${sheet}.css`, src), "utf8"))
        .filter(
          (rule) =>
            rule.within.length === 0 &&
            rule.declarations.some(
              ([name, value]) => name === "display" && value === "none",
            ),
        )
        .flatMap((rule) => rule.selectors)
        .filter((one) =>
          /\b(svg|dot)$|-(plate|tile|icon)\b|:first-child:not\(h1\)/.test(one),
        ),
    );
    assert.deepEqual(hidden, []);
  });

  it("fits the list, the item and the side column in a window from 1280", () => {
    const css = (name: string) => readFileSync(new URL(name, src), "utf8");
    const rule = (sheet: string, at: string, name: string) => {
      const found = sheet
        .slice(sheet.indexOf(at))
        .match(new RegExp(`${name}:\\s*([^;]+);`))?.[1];
      assert.ok(found, `${at} sets ${name}`);
      return found;
    };
    // What a rule comes to in pixels, in a window this wide with the dock open.
    const px = (value: string, wide: number, rail = 0): number => {
      const sum = value
        .replace(/var\(--dock-width\)/g, String(dock(wide)))
        .replace(/var\(--rail-width\)/g, String(rail))
        .replace(/var\(--work-sheet-min\)/g, "540")
        .replace(/100vw/g, String(wide))
        .replace(/calc/g, "")
        .replace(/(\d)px/g, "$1")
        .replace(/min\(/g, "Math.min(");
      const clamp = (low: number, at: number, high: number) =>
        Math.min(Math.max(low, at), high);
      return new Function("clamp", `return ${sum}`)(clamp);
    };
    const dock = (wide: number) => Math.min(Math.max(202, wide * 0.154), 234);
    const inbox = rule(
      css("conflicts.css"),
      "@media (1280px <= width < 1440px)",
      "--tray-width",
    );
    const requests = css("requests.css");
    const at = "/* An open dock leaves less room.";
    const list = rule(requests, at, "--tray-width");
    const details = rule(requests, at, "--rail-width");
    for (let wide = 1280; wide < 1440; wide += 1) {
      const room = wide - dock(wide) - 540 + 0.01;
      assert.ok(px(inbox, wide, 260) + 260 <= room, `the Inbox at ${wide}`);
      assert.ok(
        px(list, wide) + px(details, wide) <= room,
        `Requests at ${wide}`,
      );
    }
    assert.equal(px(inbox, 1302, 260), 300);
    assert.equal(px(details, 1400), 340);
    assert.equal(px(list, 1400), 300);
  });
});

describe("the pushed sheet's pager", () => {
  it("keeps its arrows at the far end with or without a position", () => {
    const head = (position?: { at: number; total: number }) =>
      renderToStaticMarkup(
        createElement(SheetHead, {
          back: { onBack() {} },
          ...(position && { position }),
          onMove() {},
        }),
      );
    assert.match(head({ at: 4, total: 8 }), /inbox-position/);
    assert.doesNotMatch(head(), /inbox-position/);
    for (const html of [head(), head({ at: 4, total: 8 })])
      assert.match(html, /^<header[^>]*><button[^>]*class="inbox-back"/);

    // The free space sits after Back, which both heads show.
    const auto = cssRules(readFileSync(new URL("conflicts.css", src), "utf8"))
      .filter((rule) =>
        rule.declarations.some(
          ([name, value]) =>
            name.startsWith("margin") && value.includes("auto"),
        ),
      )
      .flatMap((rule) => rule.selectors);
    assert.ok(auto.includes(".inbox-back"));
    assert.ok(!auto.some((selector) => selector.includes(".inbox-position")));
  });
});

describe("a proposal with one field that still differs", () => {
  it("says which other fields already match and which never changed", () => {
    const row = (
      field: AgentProposalRow["field"],
      [base, now, proposed]: (string | number | null)[],
      changed_since: AgentProposalRow["changed_since"] = null,
    ) => ({
      field,
      base: { value: base ?? null, names: [] },
      now: { value: now ?? null, names: [] },
      proposed: { value: proposed ?? null, names: [] },
      changed_since,
      saved: null,
      outcome: null,
    });
    const at = "2026-12-09T08:12:00.000Z";
    const html: string = renderToStaticMarkup(
      createElement(ProposalBlock, {
        view: {
          id: "00000000-0000-4000-8000-0000000000a1",
          kind: "change",
          site_id: "00000000-0000-4000-8000-000000000d02",
          agent: {
            id: "00000000-0000-4000-8000-0000000000b1",
            name: "Plant Copilot",
            acting_role: "Planner",
            acting_company: false,
            site_code: "D02",
            key_ending: "7Q2m",
            key_revoked_at: null,
          },
          record: null,
          place: null,
          rows: [
            row("title", ["Check oil", "Inspect oil", "Replace oil"], {
              by_name: "Sam Kim",
              at,
            }),
            row("description", [null, null, "Drain it first"]),
            row("estimated_hours", [2, 3.5, 3.5]),
          ],
          reason: "The oil is dark.",
          sources: [],
          cited: false,
          created_at: at,
          may_decide: true,
          needs: { roles: ["Planner"], site_code: "D02" },
          waits_for: { names: [], more: 0 },
          state: "waiting",
          final: false,
          decided: null,
          undo_until: null,
          reject_reason: null,
          closed_as: null,
          seen: {},
          urgency: null,
        },
        online: true,
        offlineSince: "",
        timeZone: "UTC",
        busy: false,
        options: null,
        async onConfirm() {},
        async onReject() {},
        onOpenSource() {},
      }),
    );
    assert.match(
      html,
      /<p class="inbox-note ap-stale">.*Changed since the proposal/,
    );
    const rules = cssRules(
      readFileSync(new URL("agent-proposals.css", src), "utf8"),
    );
    const note = rules.find((rule) => rule.selectors.includes(".ap-stale"));
    assert.deepEqual(note?.declarations, [
      ["color", "var(--signal-amber-text)"],
    ]);
    const [, title, description, estimate] = html.split("ap-tr-group");
    assert.ok(title && description && estimate);
    assert.match(title, /For Title keep/);
    assert.match(description, /Not changed since the proposal/);
    assert.match(estimate, /Already matches the proposal/);
    assert.doesNotMatch(estimate, /Not changed|keep:/);
  });
});
