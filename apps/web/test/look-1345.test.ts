import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { applyLook, lookIsNext } from "../src/look.ts";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("the new look's switch", () => {
  it("stays off unless the setting is exactly next", () => {
    for (const setting of [undefined, "", "1", "true", "NEXT", "today"]) {
      const root = { dataset: {} as DOMStringMap };
      applyLook(root, setting);
      assert.deepEqual(root.dataset, {}, String(setting));
    }
    const root = { dataset: {} as DOMStringMap };
    applyLook(root, "next");
    assert.equal(root.dataset.look, "next");
  });

  it("reads as off where there is no page", () => {
    assert.equal(lookIsNext(), false);
  });

  it("has one owner, set from the build before the first render", () => {
    const main = read("src/main.tsx");
    const applied = main.indexOf(
      "applyLook(document.documentElement, import.meta.env.VITE_HUM_LOOK)",
    );
    assert.ok(applied > 0);
    assert.ok(applied < main.indexOf("createRoot(root).render"));
    assert.doesNotMatch(read("index.html"), /data-look|location\.search/);
  });
});
