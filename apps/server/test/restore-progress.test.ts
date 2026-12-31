import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import pg from "pg";
import { createRestoreJobs } from "../src/restore-orders.ts";

function missing(name = "hum_restore_job_progress", code = "42883") {
  const error = new pg.DatabaseError(
    `function ${name}(unknown) does not exist`,
    0,
    "error",
  );
  error.code = code;
  return error;
}

function failing(...errors: Error[]) {
  const calls: unknown[][] = [];
  const pool = Object.assign(new pg.Pool(), {
    async query(...args: unknown[]) {
      calls.push(args);
      const error = errors.shift();
      if (error) throw error;
      return { rows: [{ answer: { state: "complete" } }] };
    },
  });
  return { jobs: createRestoreJobs(pool), calls };
}

it("reads progress again with the same browser hash across a schema replacement", async () => {
  const { jobs, calls } = failing(missing());
  assert.deepEqual(await jobs.progress("hash"), { state: "complete" });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], calls[0]);
  assert.deepEqual(calls[1]?.[1], ["hash"]);
});

it("propagates the second missing progress lookup", async () => {
  const second = missing();
  const { jobs, calls } = failing(missing(), second);
  await assert.rejects(jobs.progress(null), (err) => err === second);
  assert.equal(calls.length, 2);
});

it("propagates other progress errors immediately", async () => {
  for (const error of [
    missing("hum_restore_job_progress_other"),
    missing(undefined, "42501"),
    new Error("connection lost"),
  ]) {
    const { jobs, calls } = failing(error);
    await assert.rejects(jobs.progress(null), (err) => err === error);
    assert.equal(calls.length, 1);
  }
});

it("never retries an order, a login claim or an availability check", async () => {
  const error = missing();
  const { jobs, calls } = failing(error, error, error);
  const order = {
    browserHash: "hash",
    uploadId: randomUUID(),
    admin: { personId: randomUUID(), passwordHash: "fixture" },
  };
  await assert.rejects(jobs.enqueue(order), (err) => err === error);
  await assert.rejects(jobs.takeLogin("hash"), (err) => err === error);
  await assert.rejects(jobs.available(), (err) => err === error);
  assert.equal(calls.length, 3);
});
