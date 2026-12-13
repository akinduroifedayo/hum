import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { manageGroup } from "../src/manage.ts";
import { type Role, roles } from "../src/roles.ts";

const design = readFileSync(
  new URL("../../../DESIGN.md", import.meta.url),
  "utf8",
);

function designTable(): Map<string, string[]> {
  const start = design.indexOf("**Role-aware `Manage` group");
  assert.ok(start >= 0, "Manage group section missing from DESIGN.md");
  const lines = design
    .slice(start)
    .split("\n")
    .map((l) => l.trim());
  const first = lines.findIndex((l) => l.startsWith("|"));
  const end = lines.findIndex((l, i) => i > first && !l.startsWith("|"));
  // An item noted "(…, from #525)" ships with that ticket, so it isn't built yet.
  const built = (cell: string) =>
    cell.replace(/`[^`]+` \([^)]*\bfrom #\d+\)/g, "");
  const ticked = (cell: string) =>
    [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "");
  const table = new Map<string, string[]>();
  for (const line of lines.slice(first + 2, end)) {
    const [who = "", shows = ""] = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    const items = shows.startsWith("No `Manage` group")
      ? []
      : ticked(built(shows));
    for (const role of ticked(who)) table.set(role, items);
  }
  return table;
}

describe("Manage group", () => {
  const table = designTable();

  it("covers all nine roles in DESIGN.md", () => {
    assert.deepEqual([...table.keys()].sort(), [...roles].sort());
  });

  for (const role of roles) {
    it(`matches DESIGN.md for ${role}`, () => {
      assert.deepEqual(manageGroup([role]), table.get(role));
    });
  }

  it("combines every role held at the site (Foundation rule 10)", () => {
    assert.deepEqual(manageGroup(["Viewer", "Planner"]), ["Locations"]);
    assert.deepEqual(manageGroup(["Technician", "Admin"]), table.get("Admin"));
    assert.deepEqual(manageGroup([]), []);
  });

  it("is empty for the roles with nothing to manage", () => {
    const none: Role[] = ["Requester", "Viewer", "Technician", "Team lead"];
    assert.deepEqual(
      roles.filter((r) => manageGroup([r]).length === 0),
      none,
    );
  });
});
