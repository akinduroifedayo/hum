// Preloaded into each Hum server: writes down every name it looks up and every
// address it connects to, so "nothing was sent" is seen and not assumed.
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import dns from "node:dns";
import dnsPromises from "node:dns/promises";
import net from "node:net";

const file = process.env.HUM_TRACE;
const note = (what) => appendFileSync(file, `${new Date().toISOString()} ${what}\n`);
for (const mod of [dns, dnsPromises]) {
  const { lookup } = mod;
  mod.lookup = function (host, ...rest) {
    note(`lookup ${host}`);
    return lookup.call(this, host, ...rest);
  };
}
const { connect } = net.Socket.prototype;
net.Socket.prototype.connect = function (...args) {
  const [at] = Array.isArray(args[0]) ? args[0] : args;
  if (at?.port || typeof at === "number") note(`connect ${at.host ?? "localhost"}:${at.port ?? at}`);
  return connect.apply(this, args);
};
syncBuiltinESMExports();
// Each minute's sweeps by name, so a driver knows when a round has passed.
// ROUND_MS, for trial runs only, makes the minute shorter; without it every
// interval is Hum's own.
const round = Number(process.env.ROUND_MS ?? 60_000);
const { setInterval: every } = globalThis;
globalThis.setInterval = (run, ms, ...rest) =>
  every(ms === 60_000 ? (...args) => { note(`round ${run.name}`); return run(...args); } : run, ms === 60_000 ? round : ms === 5000 && round < 60_000 ? 1000 : ms, ...rest);
note("start");
