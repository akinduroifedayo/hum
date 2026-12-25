import assert from "node:assert/strict";
import { test } from "node:test";
import { shardFiles } from "./shard-files.mjs";

const times = { a: 9, b: 5, c: 4, d: 1, gone: 30 };
const files = ["a", "b", "c", "d", "new"];

test("every file runs in exactly one share, a new one without a time too", () => {
  for (const count of [1, 2, 3, 8]) {
    const shares = Array.from({ length: count }, (_, i) =>
      shardFiles(files, times, `${i + 1}/${count}`),
    );
    assert.deepEqual(shares.flat().sort(), files);
  }
});

test("shares are even by time, and a long file shares with little else", () => {
  assert.deepEqual(shardFiles(["a", "b", "c", "d"], times, "1/2"), ["a"]);
  assert.deepEqual(shardFiles(["a", "b", "c", "d"], times, "2/2"), [
    "b",
    "c",
    "d",
  ]);
});

test("a shard that isn't one of the shares is refused, so no file is skipped quietly", () => {
  for (const shard of ["0/8", "9/8", "2", "x"])
    assert.throws(() => shardFiles(files, times, shard), /HUM_TEST_SHARD/);
});
