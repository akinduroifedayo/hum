import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const owner = (/** @type {string} */ after) => `
  const { spawn } = await import("node:child_process");
  const { startDevWatchdog } = await import(${JSON.stringify(new URL("./dev-watchdog.mjs", import.meta.url).href)});
  const watchdog = startDevWatchdog();
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    detached: true,
    stdio: "ignore",
  });
  watchdog({ group: child.pid });
  ${after}
  console.log(child.pid);
  setInterval(() => {}, 1000);
`;

/** @param {string} code */
async function startOwner(code) {
  const proc = spawn(process.execPath, ["--input-type=module", "-e", code], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [line] = await once(proc.stdout, "data");
  return { proc, child: Number(line) };
}

/** @param {number} pid */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const sleep = (/** @type {number} */ ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

test("what a killed dev run started is stopped", async () => {
  const { proc, child } = await startOwner(owner(""));
  await sleep(2000);
  assert.equal(alive(child), true, "left alone while its owner runs");
  proc.kill("SIGKILL");
  for (let i = 0; i < 40 && alive(child); i++) await sleep(250);
  assert.equal(alive(child), false);
});

test("a cluster still starting when dev dies is stopped once it is up", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-watchdog-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // Stands in for pg_ctl: finds nothing to stop until its second call.
  fs.writeFileSync(
    path.join(dir, "pg_ctl"),
    `#!/bin/sh\necho "$@" >> "${dir}/calls"\n[ "$(wc -l < "${dir}/calls")" -ge 2 ]\n`,
    { mode: 0o755 },
  );
  const cluster = JSON.stringify({ binDir: dir, dataDir: "/data" });
  const { proc, child } = await startOwner(owner(`watchdog(${cluster});`));
  proc.kill("SIGKILL");
  await sleep(3000);
  assert.equal(alive(child), false);
  assert.equal(
    fs.readFileSync(path.join(dir, "calls"), "utf8"),
    "-D /data -m fast -w stop\n".repeat(2),
  );
});

test("after a clean shutdown the watchdog signals nothing", async () => {
  const { proc, child } = await startOwner(owner("watchdog({ done: true });"));
  proc.kill("SIGKILL");
  await once(proc, "exit");
  await sleep(3000);
  const left = alive(child);
  if (left) process.kill(child, "SIGKILL");
  assert.equal(left, true);
});
