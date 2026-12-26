import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import type { AuditEntryView } from "@hum/session";
import ts from "typescript";
import { cssRules } from "./css-rules.ts";

// A restore's date is the point Hum went back to (#1487), so every place that
// says Now for a first value says the field's own name for it instead.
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

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { ActivityEntry, AuditFields, InlineChange, StackedChange } =
  await import("../src/audit/AuditEntry.tsx");

const sheet = cssRules(readFileSync(new URL("audit.css", src), "utf8"));

const entry = (over: Partial<AuditEntryView>): AuditEntryView => ({
  id: "e1",
  table: "organisation",
  recordId: "o1",
  code: null,
  name: "Example Foods Ltd",
  kind: "Settings",
  activityKind: "Field edits",
  action: "Edited",
  fields: [],
  actorId: "p1",
  actorName: "Ada Admin",
  actorRole: "Admin",
  companyRole: true,
  companyWide: true,
  madeAt: "2026-12-06T09:00:00Z",
  receivedAt: "2026-12-06T09:00:00Z",
  offline: false,
  clockAhead: false,
  source: "Person",
  reason: null,
  ...over,
});
const restored = entry({
  action: "Restored from an export",
  restored: true,
  fields: [{ name: "Went back to", before: null, after: "5 Dec 2026, 23:45" }],
});
const first = entry({
  fields: [{ name: "Units", before: null, after: "Metric" }],
});
const edit = entry({
  fields: [{ name: "Units", before: "Imperial", after: "Metric" }],
});

const places = {
  detail: (e: AuditEntryView) => createElement(AuditFields, { entry: e }),
  activity: (e: AuditEntryView) =>
    createElement(ActivityEntry, {
      entry: e,
      timeZone: "Europe/Berlin",
      now: new Date("2026-12-06T10:00:00Z"),
      related: false,
    }),
  table: (e: AuditEntryView) => createElement(InlineChange, { entry: e }),
  narrow: (e: AuditEntryView) => createElement(StackedChange, { entry: e }),
};
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
/** What a place reads out, and what it shows. */
function read(place: keyof typeof places, e: AuditEntryView) {
  const html = renderToStaticMarkup(places[place](e));
  return {
    spoken: words(html.replace(/<span aria-hidden="true">[^<]*<\/span>/g, "")),
    shown: words(html.replace(/<span class="sr-only[^"]*">[^<]*<\/span>/g, "")),
  };
}

describe("a restore's audit entry (#1487)", () => {
  it("names the point it went back to, once, on screen and spoken", () => {
    for (const place of ["detail", "table", "narrow"] as const) {
      const line = "Went back to 5 Dec 2026, 23:45";
      assert.deepEqual(read(place, restored), { spoken: line, shown: line });
    }
    for (const said of Object.values(read("activity", restored))) {
      assert.match(said, / Went back to 5 Dec 2026, 23:45$/);
      assert.equal(said.split("Went back to").length, 2);
      assert.doesNotMatch(said, /\bNow\b/);
    }
  });

  it("shows its whole date in the table, under its name where both don't fit", () => {
    const html = renderToStaticMarkup(places.table(restored));
    assert.match(
      html,
      /<span class="audit-inline is-whole"><span class="audit-inline-line"><span class="audit-inline-was">Went back to <\/span>/,
    );
    assert.doesNotMatch(html, /audit-inline-more/);
    const whole = sheet.filter((r) =>
      r.selectors.some((s) => s.includes(".audit-inline.is-whole")),
    );
    assert.deepEqual(whole[0]?.selectors, [
      ".audit-row > td:has(> .audit-inline.is-whole)",
    ]);
    assert.deepEqual(
      whole.map((r) => Object.fromEntries(r.declarations)),
      [
        { "padding-block": "7px" },
        { display: "flex", "flex-wrap": "wrap", "column-gap": "4px" },
        { "white-space": "normal" },
      ],
    );
  });

  it("lets no other row grow", () => {
    for (const e of [first, edit])
      assert.doesNotMatch(renderToStaticMarkup(places.table(e)), /is-whole/);
    const of = (selector: string) =>
      sheet
        .filter((r) => r.selectors.includes(selector))
        .flatMap((r) => r.declarations);
    assert.deepEqual(
      of(".audit-row > td").filter(([name]) => name === "height"),
      [
        ["height", "40px"],
        ["height", "44px"],
      ],
    );
    assert.deepEqual(
      of(".audit-inline-line").find(([name]) => name === "white-space"),
      ["white-space", "nowrap"],
    );
  });

  it("leaves a first value as Now, and an edit as Was and Now", () => {
    assert.deepEqual(read("detail", first).shown, "Now Metric");
    assert.match(read("activity", first).shown, / Now Metric$/);
    assert.deepEqual(read("table", first), {
      spoken: "Now Metric",
      shown: "Metric",
    });
    assert.deepEqual(read("narrow", first).shown, "Now Metric");
    assert.deepEqual(read("detail", edit).shown, "Was Imperial Now Metric");
    assert.match(read("activity", edit).shown, / Was Imperial Now Metric$/);
    assert.deepEqual(read("table", edit), {
      spoken: "Imperial to , Now Metric",
      shown: "Imperial → Metric",
    });
    assert.deepEqual(read("narrow", edit).shown, "Was Imperial Now Metric");
  });

  it("gives the name the whole row below 768px, not the width of Now", () => {
    const columns = sheet.find((r) =>
      r.selectors.includes(".audit-stacked dl.audit-dismissal > div"),
    );
    assert.deepEqual(columns?.declarations[0], [
      "grid-template-columns",
      "minmax(0, 1fr)",
    ]);
  });
});
