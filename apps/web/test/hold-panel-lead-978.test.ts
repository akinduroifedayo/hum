import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// #978 (look sweep F-A): the hold panel leads with the reason. "Time on hold"
// is a right-aligned mono readout on the reason's row, and below 768 px it
// drops under the note, label left and value right. Its value keeps a fixed
// width so "28 min" growing to "19 h 32 min" does not move the layout.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");

function holdPanel(): string {
  const text = read("work-orders/HoldPanel.tsx");
  const at = text.indexOf("export function HoldPanel(");
  assert.ok(at >= 0, "HoldPanel.tsx has HoldPanel");
  const next = text.slice(at + 1).search(/\n(?:export )?function /);
  return text.slice(at, at + 1 + next);
}

/** Declarations of the first rule whose selector list is exactly `selector`. */
function rule(css: string, selector: string, from = 0): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(
    css.slice(from),
  );
  assert.ok(match, `CSS has a rule for ${selector}`);
  return match[1] ?? "";
}

describe("the hold panel leads with the reason (#978)", () => {
  it("puts the reason before Time on hold, on the same row", () => {
    const panel = holdPanel();
    const row = panel.indexOf('className="wo-hold-reason-row"');
    const reason = panel.indexOf('className="wo-hold-reason-name"');
    const duration = panel.indexOf('className="wo-hold-duration"');
    assert.ok(row >= 0 && reason > row, "reason sits in the reason row");
    assert.ok(
      duration > reason,
      "Time on hold comes after the reason, inside the reason row",
    );
    const readiness = panel.indexOf("wo-hold-readiness");
    assert.ok(
      duration < readiness,
      "Time on hold is not in the readiness line",
    );
  });

  it("drops the head row that made Time on hold the headline", () => {
    assert.doesNotMatch(holdPanel(), /wo-hold-head/);
  });

  it("shows the duration as a right-aligned mono readout that keeps its width", () => {
    const css = read("work-orders.css");
    const row = rule(css, ".wo-hold-reason-row");
    assert.match(row, /display:\s*grid/);
    assert.match(row, /grid-template-columns:\s*20px minmax\(0, 1fr\) auto/);
    const value = rule(css, ".wo-hold-duration .wo-mono-reading");
    assert.match(value, /min-inline-size:\s*11ch/);
    assert.match(value, /text-align:\s*end/);
    const panel = holdPanel();
    assert.match(
      panel,
      /className="wo-hold-duration"[\s\S]*className="wo-mono-reading"/,
    );
  });

  it("moves Time on hold under the note below 768 px, label left and value right", () => {
    const css = read("work-orders.css");
    const blocks = [...css.matchAll(/@media \(width < 768px\) \{/g)];
    const narrow = blocks
      .map((m) => {
        try {
          return rule(css, ".wo-hold-duration", m.index ?? 0);
        } catch {
          return "";
        }
      })
      .find((body) => /grid-row:\s*2/.test(body));
    assert.ok(narrow, "a width < 768px rule puts the duration on row 2");
    assert.match(narrow, /grid-column:\s*2 \/ -1/);
    assert.match(narrow, /justify-content:\s*space-between/);
  });
});
