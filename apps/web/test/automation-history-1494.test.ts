import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import ts from "typescript";
import type { AuditEntryView } from "../src/audit-api.ts";

// What an automation rule did, on a record and in the audit trail (#1494).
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
const { ActivityEntry } = await import("../src/audit/AuditEntry.tsx");
const { EntryRail } = await import("../src/audit/EntryRail.tsx");
const { AuditContext } = await import("../src/audit/RecordActivity.tsx");
const { parseAuditEntry } = await import("../src/audit-api.ts");

const AT = "2026-12-24T14:05:00Z";
const RULE = "00000000-0000-4000-8000-000000000009";
const wire = {
  id: "00000000-0000-4000-8000-000000000001",
  table: "work_order",
  recordId: "00000000-0000-4000-8000-000000000002",
  code: "WO-1067",
  name: "Conveyor stopped",
  kind: "Work orders",
  activityKind: "Work",
  action: "Notice raised by rule “Line 3 breakdowns”",
  fields: [],
  actorId: "00000000-0000-4000-8000-000000000003",
  actorName: "Line 3 breakdowns",
  actorRole: null,
  companyRole: false,
  companyWide: false,
  madeAt: AT,
  receivedAt: AT,
  offline: false,
  clockAhead: false,
  source: "Automation rule",
  sourceBy: { name: "Priya Sample", role: "Planner", company: false },
  reason: null,
};
const entry = (over: object = {}) => {
  const read = parseAuditEntry({ ...wire, ...over });
  assert.ok(read);
  return read;
};
/** What is on screen, without the copy only screen readers get. */
const words = (html: string) =>
  html
    .replace(/<span class="sr-only[^>]*>[^<]*<\/span>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const LINK = /<button[^>]*role="link"[^>]*><span>Line 3 breakdowns<\/span>/;

describe("what a rule did in a record's Activity", () => {
  const activity = (shown: AuditEntryView, onOpenRule?: () => void) =>
    renderToStaticMarkup(
      createElement(ActivityEntry, {
        entry: shown,
        timeZone: "America/Chicago",
        now: new Date("2026-12-24T18:00:00Z"),
        related: false,
        onOpenRule,
      }),
    );
  it("says what it did and which rule, never a person", () => {
    const html = activity(entry());
    assert.equal(
      words(html),
      "Notice raised by rule “Line 3 breakdowns” Automation rule · Line 3 breakdowns · Today 08:05",
    );
  });
  it("links the rule's name only for someone Hum sent the rule to", () => {
    const linked = activity(entry({ ruleId: RULE }), () => {});
    assert.match(
      linked,
      /by rule <button[^>]*role="link"[^>]*><span>“Line 3 breakdowns”<\/span><\/button>/,
      "with its quote marks, so a long name never leaves them on lines of their own",
    );
    assert.equal(linked.match(/role="link"/g)?.length, 1);
    assert.doesNotMatch(
      activity(entry(), () => {}),
      /<button/,
    );
    assert.doesNotMatch(activity(entry({ ruleId: RULE })), /<button/);
  });
  it("links the name as it was, also when a word before it is the same", () => {
    const html = activity(
      entry({
        ruleId: RULE,
        actorName: "rule",
        action: "Notice raised by rule “rule”",
      }),
      () => {},
    );
    assert.match(html, /by rule <button[^>]*><span>“rule”<\/span><\/button>/);
  });
});

describe("what a rule did in the audit trail's entry", () => {
  const rail = (shown: AuditEntryView, onOpenRule?: () => void) =>
    renderToStaticMarkup(
      createElement(
        AuditContext.Provider,
        { value: { onOpenRule } },
        createElement(EntryRail, {
          entry: shown,
          siteName: "Dallas Plant 02",
          timeZone: "America/Chicago",
          showEmail: false,
          overlay: false,
          onClose: () => {},
        }),
      ),
    );
  it("adds who wrote the rule, and links its name for a builder", () => {
    const html = rail(entry({ ruleId: RULE }), () => {});
    assert.match(words(html), /Rule by Priya Sample, Planner/);
    assert.match(html, LINK);
    assert.doesNotMatch(
      rail(entry(), () => {}),
      /role="link"/,
    );
  });
});
