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
