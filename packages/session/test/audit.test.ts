import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { auditSources } from "../src/audit.ts";

describe("audit sources", () => {
  it("lists the Source filter in the approved order, Hum last", () => {
    assert.deepEqual(auditSources, [
      "Person",
      "Import",
      "Sensor feed",
      "Agent",
      "Hum",
    ]);
  });
});
