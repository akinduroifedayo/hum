import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

// #1363: Print label opened behind the part on Android. Hiding the page from
// the screen reader made React Native start drawing its flattened view, which
// moved the part's window to a new parent. Android reopened it over the label.
it("keeps the page under a label a real view, hidden or not", () => {
  const shell = readFileSync(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  );
  const [body] = /<View\b[^>]*\{accessibilityHidden\}[^>]*>/.exec(shell) ?? [];
  assert.match(body ?? "", /collapsable=\{false\}/);
});
