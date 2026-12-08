import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";

const child = `
  const { startEphemeralPostgres } = await import(${JSON.stringify(new URL("./postgres.mjs", import.meta.url).href)});
  const pg = await startEphemeralPostgres();
  console.log(pg.databaseUrl);
  setInterval(() => {}, 1000);
`;

// With DATABASE_URL set (CI), tests never start a throwaway cluster.
const skip = process.env.DATABASE_URL ? "DATABASE_URL is set" : false;

for (const signal of ["SIGTERM", "SIGINT", "SIGKILL"]) {
  test(`a test process stopped by ${signal} has its throwaway cluster stopped`, {
    skip,
  }, async () => {
    const proc = spawn(process.execPath, ["--input-type=module", "-e", child], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    const [line] = await once(proc.stdout, "data");
    const port = new URL(String(line).trim()).port;
    const before = spawnSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"]);
    assert.notEqual(String(before.stdout).trim(), "", "cluster listening");
    proc.kill(signal);
    const [, gotSignal] = await once(proc, "exit");
    assert.equal(gotSignal, signal);
    let listening = true;
    for (let i = 0; i < 40 && listening; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      const after = spawnSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"]);
      listening = String(after.stdout).trim() !== "";
    }
    assert.equal(listening, false, "no cluster left on the port");
  });
}

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {string} port */
const listeningOn = (port) =>
  String(
    spawnSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"]).stdout,
  ).trim();

/** Starts the child; returns it with its cluster's port and postmaster pid. */
async function startChild() {
  const proc = spawn(process.execPath, ["--input-type=module", "-e", child], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [line] = await once(proc.stdout, "data");
  const port = new URL(String(line).trim()).port;
  const postmaster = Number(listeningOn(port).split("\n")[0]);
  assert.ok(postmaster > 0, "cluster listening");
  return { proc, port, postmaster };
}

/** @param {() => boolean} done */
async function waitUntil(done) {
  for (let i = 0; i < 40 && !done(); i++) await sleep(250);
  return done();
}

test("killing the test process with its whole process tree still stops its cluster", {
  skip,
}, async () => {
  const { proc, port } = await startChild();
  // A task runner stopping a job kills every descendant, not just the top.
  const kids = String(spawnSync("pgrep", ["-P", String(proc.pid)]).stdout)
    .trim()
    .split("\n")
    .filter(Boolean);
  for (const pid of kids) process.kill(Number(pid), "SIGKILL");
  proc.kill("SIGKILL");
  await once(proc, "exit");
  assert.equal(
    await waitUntil(() => listeningOn(port) === ""),
    true,
    "no cluster left on the port",
  );
});

test("a postmaster killed outright has its shared memory freed on teardown", {
  skip,
}, async () => {
  const { listSegments } = await import("./postgres-teardown.mjs");
  const { proc, postmaster } = await startChild();
  const owned = () => listSegments().filter((s) => s.cpid === postmaster);
  assert.equal(owned().length, 1, "the cluster holds one segment");
  process.kill(postmaster, "SIGKILL");
  // Backends notice the postmaster is gone and detach.
  await waitUntil(() => owned().every((s) => s.nattch === 0));
  proc.kill("SIGTERM");
  await once(proc, "exit");
  assert.equal(
    await waitUntil(() => owned().length === 0),
    true,
    "no segment left behind",
  );
});
