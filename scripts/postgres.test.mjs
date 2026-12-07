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

for (const signal of ["SIGTERM", "SIGINT"]) {
  test(`a test process stopped by ${signal} stops its throwaway cluster`, {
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
    const after = spawnSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"]);
    assert.equal(
      String(after.stdout).trim(),
      "",
      "no cluster left on the port",
    );
  });
}
