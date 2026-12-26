// Turns every recursive delete through node:fs into a no-op that logs its path.
const fs = require("node:fs");
const LOG = __dirname + "/stopped.log";
const append = fs.appendFileSync, cwd = process.cwd();
const note = (how, p) => { try { append(LOG, `${new Date().toISOString()}\t${process.pid}\t${how}\t${p}\tcwd=${cwd}\targv=${(process.argv[1] ?? "").split("/").slice(-3).join("/")}\n`); } catch {} };
const recursive = (o) => !!(o && typeof o === "object" && o.recursive);
for (const name of ["rm", "rmdir"]) {
  const cb = fs[name], sync = fs[name + "Sync"], prom = fs.promises[name];
  fs[name] = function (p, o, done) {
    if (!recursive(o)) return cb.apply(fs, arguments);
    note(name, p); if (typeof done === "function") process.nextTick(done, null);
  };
  fs[name + "Sync"] = function (p, o) { if (!recursive(o)) return sync.apply(fs, arguments); note(name + "Sync", p); };
  fs.promises[name] = async function (p, o) { if (!recursive(o)) return prom.apply(fs.promises, arguments); note("promises." + name, p); };
}
if (fs.mkdtempDisposableSync) { const f = fs.mkdtempDisposableSync; fs.mkdtempDisposableSync = (...a) => { const d = f(...a); const no = () => note("mkdtempDisposableSync", d.path); return { path: d.path, remove: no, [Symbol.dispose]: no }; }; }
if (fs.promises.mkdtempDisposable) { const f = fs.promises.mkdtempDisposable; fs.promises.mkdtempDisposable = async (...a) => { const d = await f(...a); const no = async () => note("promises.mkdtempDisposable", d.path); return { path: d.path, remove: no, [Symbol.asyncDispose]: no }; }; }
require("node:module").syncBuiltinESMExports();
