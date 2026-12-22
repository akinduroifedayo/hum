import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

it("uses the whole-site Backlog filters when the Home card has no comparison", () => {
  const home = read("home/HomePage.tsx");
  const shell = read("shell/Shell.tsx");
  assert.match(
    home,
    /onBacklogReport\(\s*change\s*\? monitorContext\(change, "jobs", position\(\)\)\s*:\s*\{ filters: openingBacklogView\.filters \}/,
  );
  assert.match(shell, /filters: from\.filters,\s+listed: null/);
});

it("routes a permitted Home kit to the exact job and focuses its existing pick list", () => {
  const shell = read("shell/Shell.tsx");
  assert.match(
    shell,
    /partsApi\?\.reservations !== undefined\s*&&\s*mayHere\(session, "kitPartReservations"\)/,
  );
  assert.match(
    shell,
    /onPickList=\{\s*mayOpenHomePickList\s*\?\s*\(id\) =>\s*openFromHome\(\s*`work_order:\$\{id\}`,\s*\(\) => openWorkOrder\(id\),\s*true,?\s*\)/,
  );
  assert.match(shell, /fromHome\.opened !== `work_order:\$\{orderShown\}`/);
  assert.match(shell, /document\.getElementById\("wo-pick-list"\)/);
  assert.match(read("work-orders/PartKit.tsx"), /id="wo-pick-list"/);
});
