import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #433: under 768px the Week options trigger wraps to the left of the header,
// so a list pinned to the trigger's right edge ran off the left of the screen
// (Schedule changes and Unlock week started 69.7px offscreen at 390px). Under
// 768px the list spans the header's content width instead, so it is on screen
// wherever the trigger wraps.

const css = readFileSync(new URL("../src/week.css", import.meta.url), "utf8");

/** Bodies of every `@media (max-width: 767px)` block. */
function phoneBlocks(source: string): string {
  const out: string[] = [];
  const re = /@media \(max-width: 767px\) \{/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (depth > 0 && i < source.length) {
      if (source[i] === "{") depth++;
      if (source[i] === "}") depth--;
      i++;
    }
    out.push(source.slice(start, i - 1));
  }
  return out.join("\n");
}

const rule = (block: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[\\s,}])${escaped}\\s*\\{([^}]*)\\}`).exec(block)?.[2];
};

describe("Week options list under 768px (#433)", () => {
  const phone = phoneBlocks(css);

  it("is placed against the header, not the trigger", () => {
    assert.match(rule(phone, ".pw-head") ?? "", /position:\s*relative/);
    assert.match(rule(phone, ".wk-options") ?? "", /position:\s*static/);
  });

  it("spans the header's content width, inside its side padding", () => {
    const list = rule(phone, ".wk-options-list") ?? "";
    assert.match(
      list,
      /inset:\s*calc\(100% - var\(--space-lg\) \+ var\(--space-unit\)\)\s+var\(--space-xl\)\s+auto;/,
    );
    assert.match(list, /min-width:\s*0/);
  });

  it("keeps the trigger-anchored list at 768px and wider", () => {
    const wide = rule(css, ".wk-options-list") ?? "";
    assert.match(
      wide,
      /inset:\s*calc\(100% \+ var\(--space-unit\)\) 0 auto auto/,
    );
  });
});
