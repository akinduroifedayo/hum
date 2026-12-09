import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";

// The Plate scenes (#659): web and phone draw the approved brand file, word
// for word, from one generated module.

const PLATE = new URL("../../../brand/plate/app/", import.meta.url);

async function scenes(): Promise<Record<string, string>> {
  const module = (await import("../src/plate-scenes.ts").catch(() => ({}))) as {
    plateScenes?: Record<string, string>;
  };
  assert.ok(module.plateScenes, "packages/session exports plateScenes");
  return module.plateScenes;
}

describe("Plate scenes (#659)", () => {
  it("carries the light empty scene exactly as brand/plate/app has it", async () => {
    const file = fs
      .readFileSync(new URL("scene-empty-on-plate-light.svg", PLATE), "utf8")
      .trim();
    assert.equal((await scenes()).emptyLight, file);
  });

  it("is reachable from @hum/session", () => {
    const index = fs.readFileSync(
      new URL("../src/index.ts", import.meta.url),
      "utf8",
    );
    assert.match(index, /export \* from "\.\/plate-scenes\.ts";/);
  });
});
