// Preloaded (`--import`) into every test process the full gate starts. Logs each
// Markdown file a test file reads to HUM_MD_READS, so `scripts/gate.mjs` can
// fail when a test reads Markdown that `markdownTests` would not have found:
// the docs-only gate would skip it and a Markdown-only PR could turn main red.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isTestFile } from "./gate-rules.mjs";

const log = process.env.HUM_MD_READS;
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const testFile = path.relative(
  fs.realpathSync(root),
  fs.realpathSync(process.argv[1] ?? root),
);

if (log && isTestFile(testFile)) {
  const record = (target) => {
    const name =
      target instanceof URL ? fileURLToPath(target) : String(target ?? "");
    if (name.endsWith(".md")) {
      fs.appendFileSync(log, `${testFile}\t${path.basename(name)}\n`);
    }
  };
  const wrap = (owner, key) => {
    const original = owner[key];
    owner[key] = function (target, ...rest) {
      record(target);
      return original.call(this, target, ...rest);
    };
  };
  wrap(fs, "readFileSync");
  wrap(fs, "readFile");
  wrap(fs.promises, "readFile");
  // `import { readFileSync } from "node:fs"` reads the patched function only
  // after this.
  syncBuiltinESMExports();
}
