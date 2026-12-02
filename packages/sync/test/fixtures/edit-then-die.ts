// Run as a child process: makes one edit, then the process is killed with
// SIGKILL, the way a phone's OS kills an app. Usage: <db path> edit|upload
import { DeviceStore, SyncEngine } from "../../src/device/index.ts";
import { nodeSqliteDriver } from "../../src/device/node-sqlite.ts";

const [dbPath, mode] = process.argv.slice(2);
if (!dbPath) throw new Error("db path required");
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
