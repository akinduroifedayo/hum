#!/usr/bin/env node
// Synthetic fixture for PR #1778. Run it from the root of a checkout of the PR,
// against a verify-hum launch of the same checkout (see replay.md).
// It talks only to this machine and only through Hum's own API.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const HUM = process.env.HUM_URL ?? "http://127.0.0.1:4867";
assert.ok(
  ["127.0.0.1", "localhost"].includes(new URL(HUM).hostname),
  "only a Hum on this machine",
);
// The shared made-up password of the repo's own sample people.
const password = /const password = "([^"]+)"/.exec(
  readFileSync("scripts/dev-fixture.mjs", "utf8"),
)?.[1];
assert.ok(password, "run this from the root of the checkout");
// What this run made, so a later `off` finds it. Ids only.
const STATE = process.env.STATE ?? "/tmp/hum-1778-fixture.json";

async function call(token, method, path, body) {
  const res = await fetch(`${HUM}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token && { authorization: `Bearer ${token}` }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const ok = ({ status, data }, what) => {
  assert.ok(status < 300, `${what}: ${status} ${JSON.stringify(data)}`);
  return data;
};
const say = (what, answer) =>
  console.log(`${what} -> ${answer.status}${answer.data?.error ? ` ${answer.data.error}` : ""}`);

async function signIn(email) {
  const body = { email, password, client: "phone", device_id: randomUUID() };
  const view = ok(await call(null, "POST", "/api/auth/sign-in", body), email);
  return view.token;
}
const ada = await signIn("ada.admin@example.test"); // Admin for the company
const mei = await signIn("mei.tanaka@example.test"); // Manager at D02
const sam = await signIn("sam.kim@example.test"); // Supervisor at D02

const session = ok(await call(ada, "GET", "/api/session"), "session");
const site = session.sites.find((s) => s.code === "D02")?.id;
assert.ok(site, "no Dallas Plant 02 (D02)");
const root = `/api/sites/${site}`;
const exceptions = `${root}/pm-coverage/exceptions`;
const coverage = async (token) =>
  ok(await call(token, "GET", `${root}/pm-coverage`), "coverage");
const machine = async (name) =>
  (await coverage(sam)).machines.find((m) => m.asset.name === name);
const withdraw = async (name) => {
  const { exception } = await machine(name);
  const answer = await call(sam, "POST", `${exceptions}/${exception.id}/withdraw`, {
    version: exception.version,
  });
  say(`Sam withdraws the exception on ${name}`, answer);
  ok(answer, "withdraw");
};
const blocked = async (id) => {
  const undo = ok(await call(ada, "GET", `${root}/imports/${id}/undo`), "undo");
  console.log(`Undo of the import: ${undo.state} ${JSON.stringify(undo.dependents ?? [])}`);
};

const [step] = process.argv.slice(2);
if (step === "off") {
  // The second half: withdraw the exception that holds the undo back.
  assert.ok(existsSync(STATE), "run it without `off` first");
  await withdraw("Depanner DP-7");
  await blocked(JSON.parse(readFileSync(STATE, "utf8")).import);
  process.exit(0);
}

// 1. An import of two invented machines.
const csv = 
  "ID,Machine,Place\r\nM-01,Depanner DP-7,Line 3\r\nM-02,Shrink Wrapper SW-2,Line 3\r\n";
const file = {
  file_name: "machines.csv",
  file: Buffer.from(csv).toString("base64"),
  sources: [
    {
      sheet: null,
      header_row: 1,
      mappings: [{ kind: "asset", columns: [null, "name", "location"], identify: 0, rules: [] }],
      continues: null,
      system: "new",
    },
  ],
};
const preview = ok(
  await call(ada, "POST", `${root}/imports/preview`, { files: [file] }),
  "preview",
);
const report = ok(
  await call(ada, "POST", `${root}/imports`, {
    files: [file],
    id: randomUUID(),
    digest: preview.digest,
  }),
  "import",
);
const importId = report.id;
writeFileSync(STATE, JSON.stringify({ import: importId }));
console.log(`Import made, number ${report.number ?? report.batch}`);
await blocked(importId);

// 2. Who may write: only the Supervisor.
const depanner = (await machine("Depanner DP-7")).asset.id;
const wrapper = (await machine("Shrink Wrapper SW-2")).asset.id;
const add = (token, asset_id, reason) =>
  call(token, "POST", exceptions, { id: randomUUID(), asset_id, reason });
for (const [who, token] of [["Ada (Admin)", ada], ["Mei (Manager)", mei]]) {
  const answer = await add(token, depanner, "Should be refused");
  say(`${who} adds an exception`, answer);
  assert.equal(answer.status, 403);
  assert.equal((await coverage(token)).may_except, false);
}
assert.equal((await coverage(sam)).may_except, true);

// 3. One exception added and changed, still standing: it blocks the undo.
const added = await add(sam, depanner, "Leased; the vendor services it");
say("Sam adds an exception on Depanner DP-7", added);
ok(added, "add");
const { exception } = await machine("Depanner DP-7");
const changed = await call(sam, "PUT", `${exceptions}/${exception.id}`, {
  version: exception.version,
  reason: "Leased until March; the vendor services it monthly",
});
say("Sam changes its reason", changed);
ok(changed, "change");

// 4. One exception added and withdrawn.
const second = await add(sam, wrapper, "Runs only for the winter order");
say("Sam adds an exception on Shrink Wrapper SW-2", second);
ok(second, "add");
await withdraw("Shrink Wrapper SW-2");
await blocked(importId);
