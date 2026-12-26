import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkFixture, fixtures } from "./import-fixtures/cases.ts";
import { generateWorkOrders } from "./import-fixtures/generate.ts";

const fixtureDir = new URL("./import-fixtures/", import.meta.url);

test("every checked-in import input still matches its reviewed answer key", () => {
  assert.deepEqual(
    readdirSync(fixtureDir)
      .filter((name) => /\.(csv|xlsx)$/.test(name))
      .sort(),
    Object.keys(fixtures).sort(),
  );
  for (const [name, key] of Object.entries(fixtures)) {
    const bytes = readFileSync(new URL(name, fixtureDir));
    checkFixture(bytes, key);
    if ("" in key.sheets) {
      assert.equal(
        bytes.toString().trimEnd().split("\n").length - 1,
        key.sheets[""].length,
        name,
      );
    }
  }
});

test("a corrupted fixture is rejected even when its row count is unchanged", () => {
  const bytes = readFileSync(new URL("atlas-part.csv", fixtureDir), "utf8");
  const corrupted = Buffer.from(bytes.replace("2.50", "7.50"));
  assert.throws(
    () => checkFixture(corrupted, fixtures["atlas-part.csv"]),
    /Fixture bytes disagree/,
  );
});

test("split and volume exports match the independent work order key on every page", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "hum-import-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  generateWorkOrders(directory);

  for (const [name, files, size] of [
    ["split", 2, 200],
    ["volume", 100, 500],
  ] as const) {
    assert.equal(readdirSync(join(directory, name)).length, files);
    let expectedId = 1;
    let expectedStatus = "Queued";
    for (let page = 1; page <= files; page++) {
      const file = join(directory, name, `work-orders-${page}.csv`);
      const [header, ...rows] = readFileSync(file, "utf8")
        .trimEnd()
        .split("\n");
      assert.equal(header, "ID,Title,Status", file);
      assert.equal(rows.length, size, file);
      for (const row of rows) {
        const [id, title, status, ...extra] = row.split(",");
        assert.equal(id, `W-${expectedId}`, file);
        assert.equal(title, `Inspect fixture ${expectedId}`, file);
        assert.equal(status, expectedStatus, file);
        assert.equal(extra.length, 0, file);
        expectedId++;
        expectedStatus = expectedStatus === "Queued" ? "Signed off" : "Queued";
      }
    }
  }
});
