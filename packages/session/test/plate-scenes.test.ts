import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";

// The Plate scenes (#659) and the phone Inbox tray (#822): web and phone draw
// the approved brand file, word for word, from one generated module.

const BRAND = new URL("../../../brand/", import.meta.url);

type Drawings = Record<string, string>;

async function generated(): Promise<{
  plateScenes: Drawings;
  brandIllustrations: Drawings;
}> {
  const module = (await import("../src/plate-scenes.ts").catch(() => ({}))) as {
    plateScenes?: Drawings;
    brandIllustrations?: Drawings;
  };
  assert.ok(module.plateScenes, "packages/session exports plateScenes");
  assert.ok(
    module.brandIllustrations,
    "packages/session exports brandIllustrations",
  );
  return {
    plateScenes: module.plateScenes,
    brandIllustrations: module.brandIllustrations,
  };
}

async function generator(): Promise<{
  SCENES: Record<string, string>;
  ILLUSTRATIONS: Record<string, string>;
}> {
  return import(
    new URL("../../../scripts/plate-scenes.mjs", import.meta.url).href
  );
}

function brandFile(file: string): string {
  return fs.readFileSync(new URL(file, BRAND), "utf8").trim();
}

describe("Plate scenes (#659)", () => {
  it("carries the light empty scene exactly as brand/plate/app has it", async () => {
    assert.equal(
      (await generated()).plateScenes.emptyLight,
      brandFile("plate/app/scene-empty-on-plate-light.svg"),
    );
  });

  it("carries every scene exactly as its brand file has it", async () => {
    const { plateScenes } = await generated();
    const { SCENES } = await generator();
    assert.deepEqual(Object.keys(plateScenes), Object.keys(SCENES));
    for (const [name, file] of Object.entries(SCENES)) {
      assert.equal(
        plateScenes[name],
        brandFile(file),
        `${name} matches brand/${file}`,
      );
    }
  });

  it("carries the Inbox tray in both themes exactly as brand/illustrations has it (#822)", async () => {
    const { brandIllustrations } = await generated();
    assert.equal(
      brandIllustrations.inboxTrayLight,
      brandFile("illustrations/inbox-tray-light.svg"),
    );
    assert.equal(
      brandIllustrations.inboxTrayDark,
      brandFile("illustrations/inbox-tray-dark.svg"),
    );
    const { ILLUSTRATIONS } = await generator();
    assert.deepEqual(
      Object.keys(brandIllustrations),
      Object.keys(ILLUSTRATIONS),
    );
  });

  it("is reachable from @hum/session", () => {
    const index = fs.readFileSync(
      new URL("../src/index.ts", import.meta.url),
      "utf8",
    );
    assert.match(index, /export \* from "\.\/plate-scenes\.ts";/);
  });
});
