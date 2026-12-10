import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// DESIGN.md › "Decided requests" (#706) and Activity's Change entry (#410):
// on the request's own Activity the decision is one quiet line,
// `Priya Nair merged it into WO-0004 · 05:41`, with the state's icon and no
// Was/Now (#827). The server names the line; the wiring reads the source,
// since tests can't import .tsx.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const activity = read("audit/RecordActivity.tsx");
const entry = read("audit/AuditEntry.tsx");
const css = read("audit.css");

const changeEntry =
  /export function ChangeEntry\([\s\S]*?\n}\n/.exec(entry)?.[0] ?? "";

describe("a decided request on its own Activity (#827)", () => {
  it("draws as a change entry, not a full entry", () => {
    assert.match(
      activity,
      /activity\.table === "request" && entry\.request\)\s*return \(\s*<ChangeEntry/,
    );
  });

  it("has the state's 15px icon, the title and the site clock, and no Was/Now", () => {
    assert.ok(changeEntry, "ChangeEntry exists");
    assert.match(
      changeEntry,
      /<Icon id=\{STATE_ICON\[state\]\} size=\{15\} \/>/,
    );
    assert.match(
      changeEntry,
      /\{auditEntryTitle\(entry\)\} · \{siteClock\(shownTime\(entry\), timeZone\)\}/,
    );
    assert.doesNotMatch(changeEntry, /WasNow|audit-reason|Marks/);
  });

  it("is 12px in --text-secondary", () => {
    const line = /\.audit-change-line \{[^}]*\}/.exec(css)?.[0] ?? "";
    assert.match(line, /font-size: 12px;/);
    assert.match(line, /color: var\(--text-secondary\);/);
  });
});
