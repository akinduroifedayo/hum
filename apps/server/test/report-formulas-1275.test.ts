import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  copyReportFormula,
  embedReportFormula,
  type Formula,
  parseSavedReportFormula,
  parseSavedReportFormulas,
  type SaveReportFormula,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let owner = "";
let north = "";
let south = "";
let mine = "";
let colleague = "";
let admin = "";

before(async () => {
  h = await startSyncHarness();
  owner = await h.person("Sample Owner");
  const other = await h.person("Sample Colleague");
  north = (await h.createSite("Example Bottling 1", [owner, other])).id;
  south = (await h.createSite("Example Bottling 2", [owner])).id;
  mine = (await h.signIn(owner)).token;
  colleague = (await h.signIn(other)).token;
  admin = (await h.signIn(h.admin)).token;
});
after(() => h?.close());

const total = (field: string): Formula => ({
  expression: {
    kind: "sum",
    of: { kind: "field", field },
    where: {
      kind: "range",
      of: { kind: "field", field },
      from: { value: "0", inclusive: true },
      to: null,
    },
  },
  classes: {
    bands: [{ name: "Low", to: { value: "1000", inclusive: false } }],
    above: "High",
  },
  formats: [],
});
const asked = (over: Partial<SaveReportFormula> = {}): SaveReportFormula => ({
  name: `Formula ${randomUUID()}`,
  description: "Adds up what each repair cost.",
  revision: 0,
  formula: total("cost"),
  ...over,
});

async function call(token: string, method: string, to: string, body?: unknown) {
  const res = await h.app.request(to, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}
const at = (site: string) => `/api/sites/${site}/report-formulas`;
const save = (id: string, body: unknown, token = mine, site = north) =>
  call(token, "PUT", `${at(site)}/${id}`, body);
const list = async (token = mine, site = north) => {
  const res = await call(token, "GET", at(site));
  assert.equal(res.status, 200);
  return parseSavedReportFormulas(res.body);
};
const found = async (id: string, site = north) =>
  (await list(mine, site)).find((each) => each.id === id);

it("saves a described formula once and reopens it at any of its owner's sites", async () => {
  const id = randomUUID();
  const first = asked();
  const made = await save(id, first);
  assert.equal(made.status, 200);
  assert.deepEqual(parseSavedReportFormula(made.body), {
    ...first,
    id,
    revision: 1,
  });
  assert.deepEqual((await save(id, first)).body, made.body);
  assert.deepEqual(await found(id), made.body);
  assert.deepEqual(await found(id, south), made.body);

  const undescribed = await save(
    id,
    { ...first, description: null, revision: 1 },
    mine,
    south,
  );
  assert.equal(parseSavedReportFormula(undescribed.body).revision, 2);
  assert.equal((await found(id))?.description, null);
});

it("keeps a newer change, and one name for each of a person's formulas", async () => {
  const id = randomUUID();
  const first = asked();
  await save(id, first);
  const next = await save(id, {
    ...first,
    formula: total("hours"),
    revision: 1,
  });
  assert.equal(parseSavedReportFormula(next.body).revision, 2);
  const stale = await save(id, { ...first, name: "Older", revision: 1 });
  assert.deepEqual([stale.status, stale.body], [409, { error: "changed" }]);
  assert.deepEqual(await found(id), next.body);

  const twin = asked({ name: first.name.toUpperCase() });
  const taken = await save(randomUUID(), twin);
  assert.deepEqual([taken.status, taken.body], [409, { error: "name_taken" }]);
  assert.equal((await save(randomUUID(), twin, colleague)).status, 200);
});

it("changes neither a copy nor an embedded definition with the private formula", async () => {
  const id = randomUUID();
  const first = asked();
  const original = parseSavedReportFormula((await save(id, first)).body);
  const embedded = embedReportFormula(original);
  const copyId = randomUUID();
  const copied = await save(
    copyId,
    copyReportFormula(original, `Copy of ${id}`),
  );
  assert.equal(copied.status, 200);

  const changed = await save(id, {
    ...first,
    description: "Changed",
    formula: total("hours"),
    revision: 1,
  });
  assert.equal(changed.status, 200);
  assert.deepEqual((await found(copyId))?.formula, first.formula);
  assert.deepEqual(embedded, {
    name: first.name,
    description: first.description,
    formula: first.formula,
  });
});

it("keeps a formula to its owner, Admins included", async () => {
  const id = randomUUID();
  const name = `Only mine ${id}`;
  await save(id, asked({ name }));
  for (const token of [colleague, admin]) {
    assert.ok(!(await list(token)).some((each) => each.id === id));
    const refused = await save(id, asked({ revision: 1 }), token);
    assert.deepEqual(
      [refused.status, refused.body],
      [404, { error: "not_found" }],
    );
  }
  for (const res of [
    await call(colleague, "GET", at(south)),
    await save(randomUUID(), asked(), colleague, south),
    await save(randomUUID(), asked({ revision: 4 })),
    await save("not-an-id", asked()),
  ])
    assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
  assert.equal((await found(id))?.name, name);
  const trail = await call(admin, "GET", `/api/sites/${north}/audit`);
  assert.equal(trail.status, 200);
  assert.ok(!JSON.stringify(trail.body).includes(name));
});

it("refuses anything but a formula, naming the part", async () => {
  for (const [field, change] of [
    ["formula", { formula: "SELECT 1" }],
    ["formula", { formula: { ...total("cost"), query: "SELECT 1" } }],
    ["formula", { formula: total("cost; DROP TABLE report") }],
    ["description", { description: "null\u0000byte" }],
    ["name", { name: "" }],
    ["definition", { person_id: h.admin }],
  ] as const) {
    const res = await save(randomUUID(), { ...asked(), ...change });
    assert.deepEqual(
      [res.status, res.body],
      [400, { error: "bad_request", field }],
    );
  }
});

it("checks access on every call, and gives the formulas back with it", async () => {
  const id = randomUUID();
  const first = asked();
  await save(id, first);
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [north, owner],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  for (const res of [
    await call(mine, "GET", at(north)),
    await save(id, { ...first, revision: 1 }),
    await save(randomUUID(), asked()),
  ])
    assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
  await setRoles(["Viewer"]);
  assert.equal((await found(id))?.revision, 1);
});

it("has the database hold a formula to its owner", async () => {
  const organisation = await h.pool.query<{ organisation_id: string }>(
    "SELECT organisation_id FROM site WHERE id = $1",
    [north],
  );
  const row = {
    organisation_id: organisation.rows[0]?.organisation_id,
    person_id: owner,
    name: "Direct",
    formula: JSON.stringify(total("cost")),
  };
  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "report_formula", row),
    ),
    /report_not_owner/,
  );
  const made = await withActor(h.appPool, owner, (tx) =>
    createRecord(tx, "report_formula", row),
  );
  await assert.rejects(
    withActor(h.appPool, owner, (tx) =>
      updateRecord(tx, "report_formula", made.id, { person_id: h.admin }),
    ),
    /report_scope_kept/,
  );
});
