// Builds apps/server/data/leaked-passwords.txt, the offline list of known
// leaked passwords (Foundation rule 1), from SecLists at a pinned commit.
// Keeps entries of 12 or more characters (shorter ones fail the length rule
// anyway), lower-cased and de-duplicated. Run: pnpm passwords:update
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const COMMIT = "2d5dc7504a40962c53f932a6d9d5ece4b213dfc6";
const FILE =
  "Passwords/Common-Credentials/10-million-password-list-top-1000000.txt";
const SHA256 =
  "1843265e3860a97f417b2236dfa332a0d93b38efef0fee1a0a291fdba5458478";
const MIN_LENGTH = 12;

const url = `https://raw.githubusercontent.com/danielmiessler/SecLists/${COMMIT}/${FILE}`;
const out = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../apps/server/data/leaked-passwords.txt",
);

const res = await fetch(url);
if (!res.ok) throw new Error(`${url} answered ${res.status}`);
const body = Buffer.from(await res.arrayBuffer());
const digest = createHash("sha256").update(body).digest("hex");
if (digest !== SHA256)
  throw new Error(`${FILE} has SHA-256 ${digest}, expected ${SHA256}`);

const entries = [
  ...new Set(
    body
      .toString("utf8")
      .split("\n")
      .map((line) => line.replace(/\r$/, "").toLowerCase())
      .filter((line) => line.length >= MIN_LENGTH),
  ),
].sort();

const header = [
  "# Known leaked passwords of 12 or more characters, lower-cased.",
  `# Source: SecLists (https://github.com/danielmiessler/SecLists), ${FILE}`,
  `# Commit: ${COMMIT}`,
  "# Licence: MIT, Copyright (c) 2018 Daniel Miessler.",
  "# Built by scripts/leaked-passwords.mjs; do not edit by hand.",
];
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${[...header, ...entries].join("\n")}\n`);
console.log(
  `Wrote ${entries.length} passwords to ${path.relative(process.cwd(), out)}`,
);
