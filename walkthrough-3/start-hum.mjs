#!/usr/bin/env node
// Starts a throwaway Hum for walkthrough.mjs, with the repo's own
// hum-verify launcher, and stays in the foreground. Ctrl+C stops it.
//
//   node start-hum.mjs --checkout <clean checkout> --run <new folder>
//        [--web-port 5867] [--server-port 4867] [--pg-port 54867]
//        [--receiver-port 5443]
//
// It makes a certificate for *.example.test in the run folder, which only this
// server trusts. Nothing it writes belongs in the repo.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values: given } = parseArgs({
  options: {
    checkout: { type: "string" },
    run: { type: "string" },
    "web-port": { type: "string", default: "5867" },
    "server-port": { type: "string", default: "4867" },
    "pg-port": { type: "string", default: "54867" },
    "receiver-port": { type: "string", default: "5443" },
  },
});
if (!given.checkout || !given.run) {
  console.error("Give --checkout and --run. See the top of this file.");
  process.exit(2);
}
const checkout = path.resolve(given.checkout);
const run = path.resolve(given.run);
const here = path.dirname(fileURLToPath(import.meta.url));
mkdirSync(run);
const at = (name) => path.join(run, name);

writeFileSync(
  at("openssl.cnf"),
  `[req]
distinguished_name = name
x509_extensions = own
prompt = no
[name]
CN = Hum walkthrough
[own]
basicConstraints = critical, CA:TRUE
keyUsage = critical, digitalSignature, keyCertSign
subjectAltName = DNS:*.example.test
`,
);
execFileSync(
  "openssl",
  [
    ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3"],
    ...["-config", at("openssl.cnf")],
    ...["-keyout", at("receiver.key"), "-out", at("receiver.pem")],
  ],
  { stdio: "ignore" },
);
// Added to any certificates this machine already needs, such as a proxy's.
const extra = process.env.NODE_EXTRA_CA_CERTS;
writeFileSync(
  at("trusted.pem"),
  [at("receiver.pem"), ...(extra ? [extra] : [])]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n"),
);
writeFileSync(at("install.json"), '{ "install": "self_host" }\n');

const launcher = spawn(
  process.execPath,
  [
    ".agents/skills/verify-hum/scripts/hum-verify.mjs",
    ...["start", "--evidence", at("evidence")],
    ...["--web-port", given["web-port"]],
    ...["--server-port", given["server-port"]],
    ...["--pg-port", given["pg-port"]],
  ],
  {
    cwd: checkout,
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      HUM_FIXTURE: "pms",
      HUM_AI_CONFIG: at("install.json"),
      HUM_WEBHOOK_SECRET_KEY: randomBytes(32).toString("base64"),
      NODE_EXTRA_CA_CERTS: at("trusted.pem"),
      NODE_OPTIONS: `--import=${path.join(here, "loopback.mjs")}`,
      WALKTHROUGH_RECEIVER_PORT: given["receiver-port"],
    },
  },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => launcher.kill("SIGINT"));
launcher.on("exit", (code) => process.exit(code ?? 1));

let said = "";
let ready = false;
launcher.stdout.on("data", (chunk) => {
  process.stdout.write(chunk);
  said += chunk;
  if (ready || !said.includes("HUM_VERIFY_READY")) return;
  ready = true;
  const api = `http://127.0.0.1:${given["server-port"]}`;
  const database = `postgresql://hum@127.0.0.1:${given["pg-port"]}/hum_dev`;
  // A second site, more people and two programs, all invented.
  execFileSync(process.execPath, ["scripts/dev-fixture-agents.mjs"], {
    cwd: checkout,
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, HUM_URL: api, DATABASE_URL: database },
  });
  const web = `http://127.0.0.1:${given["web-port"]}`;
  writeFileSync(
    at("hum.json"),
    JSON.stringify({
      web,
      database,
      checkout,
      receiverPort: Number(given["receiver-port"]),
    }),
  );
  console.log(`WALKTHROUGH_READY ${web} --run ${run}`);
});
