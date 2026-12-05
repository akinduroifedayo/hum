import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { pill } from "../src/shell/layout.ts";
import { syncPill } from "../src/shell/sync.ts";

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("the sync pill on a record header (#258, Ink R1)", () => {
  it("reads the whole state on one line and never shrinks", () => {
    assert.equal(
      syncPill({ kind: "uploading", done: 0, total: 2 }).label,
      "Uploading · 0 of 2",
    );
    assert.equal(
      syncPill({ kind: "synced", ago: "just-now" }).label,
      "Synced · Just now",
    );
    assert.equal(pill.lines, 1);
    assert.equal(pill.shrink, 0);

    const parts = source("../src/shell/parts.tsx");
    assert.match(parts, /numberOfLines=\{pill\.lines\}>\s*\{p\.label\}/);
    assert.match(parts, /flexShrink: pill\.shrink,/);
  });

  it("leaves the back label to truncate, not the pill", () => {
    const tab = source("../src/locations/AssetsTab.tsx");
    const end = tab.match(/topRowEnd: \{[^}]*\}/)?.[0] ?? "";
    assert.match(end, /flexGrow: 1/);
    assert.doesNotMatch(end, /flex: 1|flexShrink/);
    const back = tab.match(/iosBack: \{[^}]*\}/)?.[0] ?? "";
    assert.match(back, /flexShrink: 1/);
  });
});
