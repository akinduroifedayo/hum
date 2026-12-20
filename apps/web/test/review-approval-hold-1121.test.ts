import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { it } from "node:test";
import ts from "typescript";
import type { ConflictsView } from "../src/conflicts-view.ts";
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
const { ReviewRows, ReviewSheet, ReviewTimeline } = await import(
  "../src/conflicts/ReviewQueue.tsx"
);
const { ReviewBadge, ReviewBanner, ReviewContext } = await import(
  "../src/conflicts/ReviewBanner.tsx"
);
const { lateOf, reviewQueueOf } = await import("../src/review-model.ts");

// A count held because its value met the site's approval limit is not late
// (#1121 slot 46): every surface says Awaiting approval, and a genuine late
// entry keeps saying Late entry.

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
    work_order_id: "66666666-6666-4666-8666-666666666666",
    version: 1,
  },
};
const held: ReviewItem = {
  entry: {
    ...late.entry,
    id: "77777777-7777-4777-8777-777777777777",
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
// An expired guest's count waits for approval too, but for its own reason
// (DESIGN.md, Discrepancy approval), whatever its value.
const guestHeld: ReviewItem = {
  ...held,
  entry: {
    ...held.entry,
    id: "88888888-8888-4888-8888-888888888888",
    late_reason: "access_ended",
    late_was: null,
    fields: { quantity: "8.000", reason: "Two seals missing" },
  },
  author: { roles: [], guest: true },
};

const zone = "America/Chicago";
// The visible words: Hum's JSX runtime adds a screen-reader copy of `·` lines.
const text = (html: string) =>
  html
    .replace(/<span class="sr-only sr-spoken">[^<]*<\/span>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
const rows = (items: ReviewItem[]) =>
  renderToStaticMarkup(
    createElement(ReviewRows, {
      items,
      selected: null,
      why: "any",
      record: "any",
      onWhy: () => {},
      onRecord: () => {},
      onSelect: () => {},
    }),
  );
const sheet = (item: ReviewItem) =>
  renderToStaticMarkup(
    createElement(ReviewSheet, {
      item,
      position: { at: 1, total: 1 },
      timeZone: zone,
      online: true,
      show: String,
      onMove: () => {},
      onAccept: () => {},
      onReject: async () => true,
      onOpenRecord: () => {},
    }),
  );
const timeline = (item: ReviewItem) =>
  renderToStaticMarkup(
    createElement(ReviewTimeline, { item, timeZone: zone, path: "Stores" }),
  );

const awaiting = "Awaiting approval";
const needed = "Why approval is needed";
const explained =
  "The value of this adjustment meets or exceeds the site’s approval limit.";
const guestReason = "Waiting for a Supervisor · guest access ended";
const lateWords = /Late entr|Why it’s late|An entry is late/;

it("the review list badges a held count Awaiting approval, never Late entry", () => {
  const shown = text(rows([held]));
  assert.match(shown, new RegExp(awaiting));
  assert.doesNotMatch(shown, lateWords);
  const mixed = text(rows([late, held]));
  // Its heading and its own badge.
  assert.equal(mixed.split(awaiting).length - 1, 2);
  // Each heading counts only its own kind, in the order the rows show.
  assert.match(mixed, /Late entries 1 .*Awaiting approval 1 /);
  assert.match(mixed, /Late entry/);
});

it("the review sheet badges a held count Awaiting approval, never Late entry", () => {
  const shown = text(sheet(held));
  assert.match(shown, new RegExp(awaiting));
  assert.doesNotMatch(shown, lateWords);
  assert.match(text(sheet(late)), /Late entry/);
});

it("the timeline says why approval is needed for a held count, and why it's late otherwise", () => {
  const shown = text(timeline(held));
  assert.match(shown, new RegExp(needed));
  assert.match(shown, new RegExp(awaiting));
  assert.ok(shown.includes(explained));
  assert.doesNotMatch(shown, lateWords);
  const genuine = text(timeline(late));
  assert.match(genuine, /Why it’s late/);
  assert.match(genuine, /Late entries/);
  assert.doesNotMatch(genuine, new RegExp(`${needed}|${awaiting}`));
});

it("an expired guest's count awaits approval for its own reason, never the value limit or Late entry", () => {
  const list = text(rows([guestHeld]));
  assert.match(list, /Awaiting approval 1 /);
  assert.match(list, /After access ended/);
  const opened = text(sheet(guestHeld));
  assert.match(opened, new RegExp(awaiting));
  assert.match(opened, /Arrived after Dana Example’s access ended/);
  const why = text(timeline(guestHeld));
  assert.match(why, new RegExp(needed));
  assert.match(why, /Dana Example’s access ended/);
  assert.ok(why.includes(guestReason), why);
  for (const shown of [list, opened, why]) {
    assert.doesNotMatch(shown, lateWords);
    assert.ok(!shown.includes(explained));
  }
  assert.ok(!text(timeline(held)).includes(guestReason));
});

it("another entry sent after access ended is still a late entry", () => {
  const reading: ReviewItem = {
    ...late,
    entry: { ...late.entry, late_reason: "access_ended" },
  };
  assert.match(text(rows([reading])), /Late entries 1 .*Late entry/);
  assert.match(text(sheet(reading)), /Late entry/);
  const why = text(timeline(reading));
  assert.match(why, /Why it’s late/);
  assert.doesNotMatch(why, new RegExp(`${needed}|${awaiting}`));
});

it("a held count's cost variance still shows only to someone allowed to see cost", () => {
  const permitted = text(
    sheet({
      ...held,
      entry: {
        ...held.entry,
        cost_variance: { amount: "16.0000", currency: "USD" },
      },
    }),
  );
  assert.match(permitted, /Cost variance.*16\.00/);
  assert.match(permitted, new RegExp(awaiting));
  assert.doesNotMatch(text(sheet(held)), /Cost variance/);
});

it("a record's badge and banner count a held count as Awaiting approval, never as late", () => {
  const view = (items: ReviewItem[]): ConflictsView =>
    ({
      conflicts: [],
      review: items.map(({ entry, record }) => ({
        entry: { ...entry, detail: true },
        record: { ...(record ?? late.record), work_order_id: "wo" },
      })),
      refused: [],
      settled_first: [],
      may_settle_own: true,
      sees_all: true,
    }) as unknown as ConflictsView;
  const onRecord = (items: ReviewItem[]) => {
    // A count on a work order shows there, as a guest's assigned count does.
    const shown = items.map((item) => ({
      ...item,
      entry: { ...item.entry, table_name: "part_movement" },
    }));
    const record = lateOf(view(shown), "reviewer", "work_order", "wo");
    const context = {
      review: () => null,
      onSettle: () => {},
      late: () => record,
      fields: () => [],
      target: null,
      openReview: () => {},
      landed: () => {},
      timeZone: zone,
    };
    const draw = (part: typeof ReviewBadge | typeof ReviewBanner) =>
      text(
        renderToStaticMarkup(
          createElement(
            ReviewContext.Provider,
            { value: context },
            createElement(part, { table: "work_order", id: "wo" }),
          ),
        ),
      );
    return { record, badge: draw(ReviewBadge), banner: draw(ReviewBanner) };
  };
  const holds = onRecord([held]);
  assert.equal(holds.record?.held, 1);
  assert.deepEqual(
    holds.record?.cards.map((card) => card.approvalHold),
    [true],
  );
  assert.match(holds.badge, new RegExp(awaiting));
  assert.match(holds.banner, new RegExp(awaiting));
  assert.doesNotMatch(`${holds.badge}${holds.banner}`, /Late entr|late entr/);
  const mixed = onRecord([held, late]);
  assert.equal(mixed.record?.held, 1);
  assert.match(mixed.badge, /Late entry/);
  assert.match(
    mixed.banner,
    /A late entry is waiting in the review queue · Awaiting approval/,
  );
  assert.doesNotMatch(mixed.banner, /2 late entries/);
  // The title and the held count's own card.
  assert.equal(mixed.banner.split(awaiting).length - 1, 2);
});

it("the review queue lists late entries first, then held counts, so its order matches the headings", () => {
  const view = {
    review: [held, guestHeld, late].map(({ entry, record }) => ({
      entry: { ...entry, detail: true },
      record,
    })),
    sees_all: true,
  } as unknown as ConflictsView;
  assert.deepEqual(
    reviewQueueOf(view).items.map(({ entry }) => entry.id),
    [late.entry.id, held.entry.id, guestHeld.entry.id],
  );
});
