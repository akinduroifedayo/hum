import { DeviceStore, SyncEngine } from "../../src/device/index.ts";
import { nodeSqliteDriver } from "../../src/device/node-sqlite.ts";

type Mode = "edit" | "upload";

function parseMode(arg: string | undefined): Mode {
  if (arg === "edit" || arg === "upload") return arg;
  throw new Error(`mode must be "edit" or "upload", got ${arg}`);
}

const [dbPath, modeArg] = process.argv.slice(2);
if (!dbPath) throw new Error("db path required");
const mode = parseMode(modeArg);
const store = DeviceStore.open(nodeSqliteDriver(dbPath));
const [site] = store.records("site");
if (!site) throw new Error("seed the site first");
store.update("site", site.id, { name: "Edited before the kill" });

if (mode === "edit") process.kill(process.pid, "SIGKILL");

const engine = new SyncEngine(store, {
  push: () => {
    process.kill(process.pid, "SIGKILL");
    return new Promise(() => {});
  },
  pull: () => new Promise(() => {}),
});
await engine.push();
