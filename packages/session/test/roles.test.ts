import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type Action,
  can,
  type Grant,
  grant,
  permissions,
  roles,
} from "../src/roles.ts";

const spec = readFileSync(
  new URL("../../../specs/hum-v1.md", import.meta.url),
  "utf8",
);

function specTable(): { header: string[]; rows: string[][] } {
  const start = spec.indexOf("### What each role may do");
  assert.ok(start >= 0, "role table heading missing from specs/hum-v1.md");
  const lines = spec
    .slice(start)
    .split("\n")
    .filter((l) => l.startsWith("|"));
  const cells = (l: string) =>
    l
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
  const [header, , ...rows] = lines.map(cells);
  assert.ok(header);
  return { header, rows };
}

const cellGrant: Record<string, Grant> = {
  yes: true,
  no: false,
  "own requests only": "own",
};

describe("role table", () => {
  const { header, rows } = specTable();

  it("lists the nine built-in roles in the spec's order", () => {
    assert.deepEqual(header.slice(1), [...roles]);
  });

  it("matches every cell of the spec table", () => {
    const byLabel = new Map<string, Action>(
      (Object.keys(permissions) as Action[]).map((a) => [
        permissions[a].specLabel,
        a,
      ]),
    );
    assert.equal(rows.length, byLabel.size, "row count differs from spec");
    for (const [label = "", ...cells] of rows) {
      const action = byLabel.get(label);
      assert.ok(action, `no action for spec row "${label}"`);
      roles.forEach((role, i) => {
        const expected = cellGrant[cells[i] ?? ""];
        assert.notEqual(expected, undefined, `unknown cell "${cells[i]}"`);
        assert.equal(grant(role, action), expected, `${label} / ${role}`);
      });
    }
  });

  it("does not treat own requests only as a full grant", () => {
    assert.equal(grant("Requester", "readSiteRecords"), "own");
    assert.equal(can("Requester", "readSiteRecords"), false);
    assert.equal(can("Viewer", "readSiteRecords"), true);
  });
});
