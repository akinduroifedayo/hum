import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { type ImportKind, importKinds } from "@hum/session";
import { refusalOf } from "./answers.ts";
import {
  type Answered,
  changedPreview,
  csv,
  type ImportRunner,
  idIn,
  importRunner,
  upload,
} from "./import-runner.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// #1484 with #1482: one import of every kind, a write refused late in it, its
// undo, and the locks it shares with asset and stock changes made meanwhile.
// All names, steps and amounts are invented.

const SECRET = "Isolate at panel Q7.";
const NOW = "2026-10-05T12:00:00Z";
let h: SyncHarness;
let admin: string;
let ada: string;
let site: string;
let kiln: string;
let shelf: string;
let imports: ImportRunner;

const make = async (
  table: string,
  fields: Record<string, unknown>,
): Promise<string> =>
  (
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, table, { site_id: site, ...fields }),
    )
  ).id;

before(async () => {
  h = await startSyncHarness({ now: () => Date.parse(NOW) });
  admin = await h.person("Example Importer", "Admin");
  ada = (await h.signIn(admin)).token;
});
after(() => h?.close());
beforeEach(async () => {
  site = (await h.createSite("Sample Works", [admin], ["Storekeeper"], "UTC"))
    .id;
  await noCloseOutRequired(h.appPool, site);
  const dock = await make("location", { name: "Dock" });
  kiln = await make("asset", { name: "Kiln", location_id: dock });
  const storeroom_id = await make("storeroom", { name: "Main store" });
  await make("storeroom_bin", { storeroom_id, name: "A-01" });
  imports = importRunner(h, ada, site);
  await imports.load(parts("S1", "Spare belt"));
  shelf = (
    await h.pool.query("SELECT id FROM part_bin WHERE site_id = $1", [site])
  ).rows[0].id;
});

const parts = (id: string, name: string) =>
  upload(
    csv("stores.csv", [
      ["ID", "Name", "Unit", "Room", "Bin", "Count", "Cost"],
      [id, name, "each", "Main store", "A-01", "5", "2"],
    ]),
    {
      kind: "part",
      heads: {
        Name: "name",
        Unit: "stock_unit",
        Room: "storeroom",
        Bin: "bin",
        Count: "quantity",
        Cost: "unit_cost",
      },
    },
  );
const meters = (asset: string, id = "M1") =>
  upload(
    csv("dials.csv", [
      ["ID", "Name", "Asset", "Kind", "Unit", "Reads"],
      [id, `Dial ${id}`, asset, "counter", "strokes", "40"],
    ]),
    {
      kind: "meter",
      heads: {
        Name: "name",
        Asset: "asset",
        Kind: "meter_kind",
        Unit: "unit",
        Reads: "latest_reading",
      },
    },
  );
const pms = (asset: string, id = "P1") =>
  upload(
    csv("plans.csv", [
      ["ID", "Title", "Asset", "Every", "Steps"],
      [id, `Check ${id}`, asset, "7", SECRET],
    ]),
    {
      kind: "pm",
      heads: {
        Title: "title",
        Asset: "asset",
        Every: "interval_days",
        Steps: "steps",
      },
    },
  );
/** Files of every kind, each naming a record of another. */
const everyKind = () => [
  pms("A1"),
  meters("A1"),
  parts("B1", "Spare chain"),
  upload(
    csv("machines.csv", [
      ["ID", "Name", "Place"],
      ["A1", "Press", "Bay 2"],
    ]),
    { kind: "asset", heads: { Name: "name", Place: "location" } },
  ),
  upload(
    csv("places.csv", [
      ["ID", "Name"],
      ["L1", "Bay 2"],
    ]),
    { kind: "location", heads: { Name: "name" } },
  ),
];

/** Every table's rows as one digest each, so nothing changed means nothing. */
async function everything(): Promise<unknown> {
  const { rows } = await h.pool.query<{ name: string }>(
    "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'",
  );
  const found = await h.pool.query(
    `${rows.map(({ name }) => `SELECT '${name}' AS name, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS digest FROM ${name} t`).join(" UNION ALL ")} ORDER BY name`,
  );
  return found.rows;
}

for (const { table, what, bad, rule } of [
  { table: "meter", what: "meter", bad: "Dial M1", rule: "name" },
  { table: "pm", what: "PM", bad: "Check P1", rule: "title" },
] as const)
  it(`a ${what} the database refuses late in a combined import leaves nothing, says so as a failure, and logs no value of the file`, async (t) => {
    const files = everyKind();
    const { digest } = await imports.preview(...files);
    const id = randomUUID();
    await h.pool.query(
      `ALTER TABLE ${table} ADD CONSTRAINT sample_rule CHECK (${rule} <> '${bad}') NOT VALID`,
    );
    const logged = t.mock.method(console, "error", () => {});
    try {
      const untouched = await everything();
      assert.deepEqual(await imports.confirm(files, digest, id), {
        status: 500,
        body: "Internal Server Error",
      });
      assert.deepEqual(await everything(), untouched);
      assert.equal((await imports.preview(...files)).digest, digest);
    } finally {
      await h.pool.query(`ALTER TABLE ${table} DROP CONSTRAINT sample_rule`);
    }
    const place = (await imports.preview(...files)).outcomes.findIndex(
      (o) => o.kind === table,
    );
    assert.deepEqual(
      logged.mock.calls.map(({ arguments: [err] }) => String(err)),
      [
        `Error: import refused at record ${place + 1}: ${what} not added, 23514, sample_rule`,
      ],
    );
    const shown = logged.mock.calls
      .map(({ arguments: [err] }) => JSON.stringify(err, null, 1) + err.stack)
      .join();
    for (const value of [SECRET, bad, "Press"])
      assert.ok(!shown.includes(value), value);
    assert.equal((await imports.confirm(files, digest, id)).status, 201);
  });

it("one import brings in every kind and one undo takes it all back", async () => {
  const report = await imports.load(...everyKind());
  assert.deepEqual(
    importKinds.map((kind) => [
      kind,
      report.outcomes.filter((o) => o.kind === kind).map((o) => o.result),
    ]),
    importKinds.map((kind) => [kind, ["new"]]),
  );
  const left = () =>
    Promise.all(
      (["location", "asset", "part", "meter", "pm"] satisfies ImportKind[]).map(
        async (table) =>
          (
            await h.pool.query(
              `SELECT 1 FROM ${table} WHERE id = ANY ($1::uuid[]) AND deleted_at IS NULL`,
              [report.outcomes.map((o) => o.record_id)],
            )
          ).rowCount,
      ),
    );
  assert.deepEqual(await left(), [1, 1, 1, 1, 1]);
  const undo = await imports.look(report.id);
  assert.ok(undo.state === "ready", JSON.stringify(undo));
  assert.deepEqual(undo.by_kind, {
    location: 1,
    asset: 1,
    part: 1,
    meter: 1,
    pm: 1,
    kept_locations: 0,
  });
  await imports.undo(report.id);
  assert.deepEqual(await left(), [0, 0, 0, 0, 0]);
  // The same files come in again as new.
  assert.equal((await imports.load(...everyKind())).counts.new, 5);
});

it("a later use of any one record blocks the undo of every kind, and changes nothing", async () => {
  const report = await imports.load(...everyKind());
  const ready = await imports.look(report.id);
  assert.ok(ready.state === "ready");
  await withActor(h.pool, h.admin, (tx) =>
    tx.client.query(
      `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at)
       VALUES ($1, $2, $3, 41, 'typed', $4)`,
      [randomUUID(), site, idIn(report, "M1"), NOW],
    ),
  );
  const untouched = await everything();
  const answer = await imports.undoWith(report.id, ready.digest);
  assert.equal(refusalOf(answer.body), "undo_changed");
  const blocked = await imports.look(report.id);
  assert.ok(blocked.state === "blocked");
  assert.deepEqual(
    blocked.dependents.map(({ kind, records }) => [
      kind,
      records.map((r) => r.name),
    ]),
    [["meter_reading", ["Dial M1"]]],
  );
  assert.deepEqual(await everything(), untouched);
});

const within = <T>(work: Promise<T>): Promise<T> =>
  Promise.race([
    work,
    new Promise<never>((_, fail) =>
      setTimeout(fail, 10_000, new Error("still waiting")).unref(),
    ),
  ]);

it("parts alone come in and go while someone holds the assets' lock", async () => {
  await withActor(h.pool, h.admin, async (tx) => {
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('asset:' || $1::text, 0))",
      [site],
    );
    const report = await within(imports.load(parts("B1", "Spare chain")));
    assert.ok((await within(imports.undo(report.id))).undone);
  });
});

/** Waits until `count` sessions queue for a lock, and fails if `work` ends first. */
async function queued(work: Promise<unknown>, count: number) {
  let ended = false;
  const end = () => {
    ended = true;
  };
  work.then(end, end);
  for (let tries = 0; tries < 200 && !ended; tries++) {
    const waiting = await h.pool.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE wait_event_type = 'Lock' AND datname = current_database()`,
    );
    if (waiting.rowCount === count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`never saw ${count} waiting for a lock`);
}

const files = {
  meter: () => [meters("Kiln")],
  pm: () => [pms("Kiln")],
  both: () => [meters("Kiln"), pms("Kiln")],
  "part and pm": () => [parts("B1", "Spare chain"), pms("Kiln")],
};
const others = {
  "an asset's retirement": {
    // Its last step writes this row, with its advisory locks held.
    row: () => ["asset", kiln] as const,
    start: () =>
      imports.call("POST", `/api/assets/${kiln}/retire`, {
        reason: "Scrapped",
        children: "move_up",
        child_ids: [],
      }),
  },
  "a stock issue": {
    row: () => ["part_bin", shelf] as const,
    start: () =>
      imports.call("POST", `/api/sites/${site}/part-issues`, {
        id: randomUUID(),
        part_bin_id: shelf,
        quantity: 1,
        cost_centre: "Bench",
        reason: "Install",
      }),
  },
};
for (const [kinds, sent] of Object.entries(files))
  for (const [what, other] of Object.entries(others))
    for (const step of ["import", "undo"] as const)
      for (const first of [step, "other"] as const)
        it(`${step} of ${kinds} and ${what} end one after the other, ${first} first`, async () => {
          let start: () => Promise<Answered>;
          let row: readonly [string, string] = ["asset", kiln];
          if (step === "import") {
            const { digest } = await imports.preview(...sent());
            start = () => imports.confirm(sent(), digest);
          } else {
            const report = await imports.load(...sent());
            const ready = await imports.look(report.id);
            assert.ok(ready.state === "ready");
            start = () => imports.undoWith(report.id, ready.digest);
            const made = report.outcomes.find((o) => o.kind !== "part");
            row = [made?.kind ?? "", made?.record_id ?? ""];
          }
          const [one, two, gate] =
            first === "other"
              ? [other.start, start, other.row()]
              : [start, other.start, row];
          let running: Promise<Answered>[] = [];
          await withActor(h.pool, h.admin, async (tx) => {
            await tx.client.query(
              `SELECT 1 FROM ${gate[0]} WHERE id = $1 FOR UPDATE`,
              [gate[1]],
            );
            const holding = one();
            await queued(holding, 1);
            const waiting = two();
            await queued(waiting, 2);
            running = [holding, waiting];
          });
          const answers = await within(Promise.all(running));
          const [mine, theirs] =
            first === "other" ? answers.toReversed() : answers;
          assert.ok(mine && theirs);
          assert.ok(theirs.status < 300, JSON.stringify(theirs.body));
          if (
            kinds !== "meter" &&
            step === "import" &&
            first === "other" &&
            what === "an asset's retirement"
          )
            // The asset is Retired by the time the import plans its PM.
            assert.ok(changedPreview(mine).counts.error > 0);
          else assert.ok(mine.status < 300, JSON.stringify(mine.body));
        });
