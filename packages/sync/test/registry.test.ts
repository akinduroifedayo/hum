import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SYNC_REGISTRY } from "../src/registry.ts";

describe("sync registry", () => {
  it("every table a device may write names the role permission it needs", () => {
    const writable = SYNC_REGISTRY.flatMap((t) =>
      "needs" in t ? [[t.table, t.needs]] : [],
    );
    assert.deepEqual(writable, [["location", "editAssetsAndLocations"]]);
  });
});
