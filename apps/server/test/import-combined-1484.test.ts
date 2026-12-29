import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { inspect } from "node:util";
import { createRecord, withActor } from "@hum/db";
import { type ImportReport, importKinds } from "@hum/session";
import { refusalOf } from "./answers.ts";
import {
  type Answered,
  changedPreview,
  csv,
  type ImportRunner,
  idIn,
  importRunner,
  onlyId,
  upload,
} from "./import-runner.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// #1484 with #1482 and #1483: one import of every kind, a write refused late
// in it, its undo, and the locks it shares with changes made meanwhile.
// All names, steps and amounts are invented.

const SECRET = "Isolate at panel Q7.";
const WAGE = "61.75";
const NOW = "2026-10-05T12:00:00Z";
let h: SyncHarness;
let admin: string;
let ada: string;
let site: string;
let kiln: string;
let shelf: string;
let imports: ImportRunner;
/** Emails are one company's, so each test names its own. */
let turn = 0;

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
  turn++;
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
const emailOf = (name: string) => `${name.toLowerCase()}.${turn}@example.test`;
const crew = (name = "Tansy") =>
  upload(
    csv("crew.csv", [
      ["Name", "Email", "Rate"],
      [`${name} ${turn}`, emailOf(name), WAGE],
    ]),
    {
      kind: "person",
      heads: { Name: "name", Email: "email", Rate: "rate" },
    },
  );
/** Files of every kind, each naming a record of another. */
const everyKind = () => [
  crew(),
  upload(
    csv("service.csv", [
      ["ID", "Title", "Machine", "Status", "Priority", "Type"],
      ["W1", "Inspect guard", "A1", "Open", "Routine", "Fix"],
    ]),
    {
      kind: "work_order",
      heads: {
        Title: "name",
        Machine: "asset",
        Status: "status",
        Priority: "priority",
        Type: "work_type",
      },
      words: {
        Status: { Open: "approved" },
        Priority: { Routine: "normal" },
        Type: { Fix: "corrective" },
      },
    },
  ),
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

/** What a refused request logs, whole, with none of these values in it. */
function logOf(
  logged: { mock: { calls: { arguments: unknown[] }[] } },
  ...values: string[]
): string[] {
  const lines = logged.mock.calls.flatMap((c) => c.arguments);
  const shown = inspect(lines, { depth: 9, showHidden: true });
  for (const value of values) assert.ok(!shown.includes(value), value);
  return lines.map(String);
}
/** Refuses a table's rows by a sample rule while `work` runs. */
async function refusing<T>(
  table: string,
  rule: string,
  work: () => Promise<T>,
): Promise<T> {
  await h.pool.query(
    `ALTER TABLE ${table} ADD CONSTRAINT sample_rule CHECK (${rule}) NOT VALID`,
  );
  try {
    return await work();
  } finally {
    await h.pool.query(`ALTER TABLE ${table} DROP CONSTRAINT sample_rule`);
  }
}
const FAILED = { status: 500, body: "Internal Server Error" };

for (const { table, what, bad, rule } of [
  { table: "meter", what: "meter", bad: "Dial M1", rule: "name" },
  { table: "pm", what: "PM", bad: "Check P1", rule: "title" },
  {
    table: "person",
    what: "person",
    bad: "Tansy",
    rule: "split_part(name, ' ', 1)",
  },
] as const)
  it(`a ${what} the database refuses late in a combined import leaves nothing, says so as a failure, and logs no value of the file`, async (t) => {
    const files = everyKind();
    const { digest } = await imports.preview(...files);
    const id = randomUUID();
    const logged = t.mock.method(console, "error", () => {});
    await refusing(table, `${rule} <> '${bad}'`, async () => {
      const untouched = await everything();
      assert.deepEqual(await imports.confirm(files, digest, id), FAILED);
      assert.deepEqual(await everything(), untouched);
    });
    const again = await imports.preview(...files);
    assert.equal(again.digest, digest);
    const place = again.outcomes.findIndex((o) => o.kind === table) + 1;
    assert.deepEqual(
      logOf(logged, SECRET, WAGE, bad, "Tansy", emailOf("Tansy"), "Press"),
      [
        table === "person"
          ? "Error: import refused: database, 23514, sample_rule, person"
          : `Error: import refused at record ${place}: ${what} not added, 23514, sample_rule`,
      ],
    );
    assert.equal((await imports.confirm(files, digest, id)).status, 201);
  });

it("a meter and PM import, and its undo, that the database refuses elsewhere log no value either", async (t) => {
  const files = [
    meters("Kiln"),
    upload(
      csv("plans.csv", [
        ["ID", "Title", "Asset", "Every", "Steps"],
        ["P1", "Check P1", "Kiln", "7", SECRET],
        // No title, so its row keeps every cell as an error.
        ["P2", "", "Kiln", "7", SECRET],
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
    ),
  ];
  const { digest } = await imports.preview(...files);
  const logged = t.mock.method(console, "error", () => {});
  const refused = await refusing("import_batch_row", "result <> 'error'", () =>
    imports.confirm(files, digest),
  );
  assert.deepEqual(refused, FAILED);
  const report = await imports.load(...files);
  const ready = await imports.look(report.id);
  assert.ok(ready.state === "ready");
  const untouched = await everything();
  for (const table of ["pm", "meter"]) {
    const answer: Answered = await refusing(table, "deleted_at IS NULL", () =>
      imports.undoWith(report.id, ready.digest),
    );
    assert.deepEqual(answer, FAILED, table);
  }
  assert.deepEqual(await everything(), untouched);
  assert.deepEqual(
    logOf(logged, SECRET, "Check P1", "Dial M1"),
    ["import_batch_row", "pm", "meter"].map(
      (table) =>
        `Error: import refused: database, 23514, sample_rule, ${table}`,
    ),
  );
  assert.ok((await imports.undo(report.id)).undone);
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
      [...importKinds, "import_person"].map(
        async (table) =>
          (
            await h.pool.query(
              `SELECT 1 FROM ${table} WHERE id = ANY ($1::uuid[]) AND deleted_at IS NULL`,
              [report.outcomes.map((o) => o.record_id)],
            )
          ).rowCount,
      ),
    );
  assert.deepEqual(await left(), [1, 1, 1, 1, 1, 1, 1, 1]);
  const undo = await imports.look(report.id);
  assert.ok(undo.state === "ready", JSON.stringify(undo));
  assert.equal(undo.removed, 7);
  assert.deepEqual(undo.by_kind, {
    location: 1,
    asset: 1,
    part: 1,
    person: 1,
    meter: 1,
    pm: 1,
    work_order: 1,
    kept_locations: 0,
  });
  await imports.undo(report.id);
  assert.deepEqual(await left(), [0, 0, 0, 0, 0, 0, 0, 0]);
  // The same files come in again as new.
  assert.equal((await imports.load(...everyKind())).counts.new, 7);
});

const laterUses = {
  "a meter reading": {
    use: (report: ImportReport) =>
      make("meter_reading", {
        id: randomUUID(),
        meter_id: idIn(report, "M1"),
        value: 41,
        source: "typed",
        recorded_at: NOW,
      }),
    named: ["meter_reading", ["Dial M1"]],
  },
  "a work order": {
    use: (report: ImportReport) =>
      make("work_order", {
        title: "Look",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: NOW,
        finish_by: NOW,
        asset_id: idIn(report, "A1"),
      }),
    named: ["work_order", ["Look"]],
  },
  "a PM": {
    use: (report: ImportReport) =>
      make("pm", {
        title: "Later plan",
        asset_id: idIn(report, "A1"),
        interval_days: 7,
        start_on: "2026-10-01",
        lead_days: 0,
      }),
    named: ["pm", ["Later plan"]],
  },
  "a role for the person": {
    use: (report: ImportReport) =>
      make("site_member", {
        person_id: onlyId(report, "person"),
        roles: ["Technician"],
      }),
    named: ["person_use", ["Tansy"]],
  },
} as const;
for (const [what, { use, named }] of Object.entries(laterUses))
  it(`${what} made later blocks the undo of every kind, and changes nothing`, async () => {
    const report = await imports.load(...everyKind());
    const ready = await imports.look(report.id);
    assert.ok(ready.state === "ready");
    await use(report);
    const untouched = await everything();
    const answer = await imports.undoWith(report.id, ready.digest);
    assert.equal(refusalOf(answer.body), "undo_changed");
    const blocked = await imports.look(report.id);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map(({ kind, records }) => [
        kind,
        records.map((r) => r.name.replace(` ${turn}`, "")),
      ]),
      [named],
    );
    assert.deepEqual(await everything(), untouched);
  });

/** Invites the person an import brought in, through People & roles. */
const invite = (id: string, email: string) =>
  imports.call("POST", `/api/sites/${site}/people/invite`, {
    site_id: site,
    roles: ["Technician"],
    people: [{ id, email }],
  });

it("undoing every kind keeps the person invited since, by their record, and takes back the rest", async () => {
  const report = await imports.load(...everyKind());
  const before = await imports.look(report.id);
  assert.ok(before.state === "ready");
  const tansy = onlyId(report, "person");
  const { status } = await invite(tansy, emailOf("Tansy"));
  assert.equal(status, 200);
  assert.equal(
    refusalOf((await imports.undoWith(report.id, before.digest)).body),
    "undo_changed",
  );
  const undo = await imports.look(report.id);
  assert.ok(undo.state === "ready");
  assert.deepEqual(
    [undo.removed, undo.by_kind?.person, undo.kept.invited],
    [6, 0, 1],
  );
  const { kept } = await imports.undo(report.id);
  assert.deepEqual(
    kept.map(({ id, reason }) => [id, reason]),
    [[tansy, "invited"]],
  );
  for (const kind of importKinds) {
    const { rows } = await h.pool.query(
      `SELECT deleted_at IS NULL AS here FROM ${kind} WHERE id = $1`,
      [onlyId(report, kind)],
    );
    assert.deepEqual(rows, [{ here: kind === "person" }], kind);
  }
});

it("a PM file's people columns make nobody and assign nobody, though a person here has that name", async () => {
  const name = `Tansy ${turn}`;
  await imports.load(crew());
  const held = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT count(*) FROM person)::int AS people,
           (SELECT count(*) FROM import_person)::int AS waiting,
           (SELECT count(*) FROM site_member)::int AS members,
           (SELECT count(*) FROM login)::int AS logins`,
      )
    ).rows;
  const before = await held();
  const report = await imports.load(
    upload(
      csv("plans.csv", [
        [
          "ID",
          "Title",
          "Asset",
          "Every",
          "Assigned To",
          "Team",
          "Additional Workers",
        ],
        [
          "P1",
          "Check P1",
          "Kiln",
          "7",
          name,
          "Night crew",
          `${name}, New Hand`,
        ],
      ]),
      {
        kind: "pm",
        heads: { Title: "title", Asset: "asset", Every: "interval_days" },
      },
    ),
  );
  assert.deepEqual(
    report.outcomes.map(({ kind, result }) => [kind, result]),
    [["pm", "new"]],
  );
  assert.deepEqual(await held(), before);
  const pm = await h.pool.query(
    "SELECT to_jsonb(p) AS row FROM pm p WHERE id = $1",
    [onlyId(report, "pm")],
  );
  assert.equal(pm.rows[0].row.default_crew_id, null);
  assert.doesNotMatch(JSON.stringify(pm.rows), /Tansy|Night crew|New Hand/);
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
  "person, part, meter and pm": () => [
    crew("Sorrel"),
    parts("B1", "Spare chain"),
    meters("Kiln"),
    pms("Kiln"),
  ],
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
            const uploads = sent();
            const { digest } = await imports.preview(...uploads);
            start = () => imports.confirm(uploads, digest);
          } else {
            const report = await imports.load(...sent());
            const ready = await imports.look(report.id);
            assert.ok(ready.state === "ready");
            start = () => imports.undoWith(report.id, ready.digest);
            const made = report.outcomes.find(
              (o) => o.kind === "meter" || o.kind === "pm",
            );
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

for (const step of ["import", "undo"] as const)
  for (const first of [step, "invitation"] as const)
    it(`${step} of people, parts, meters and PMs and the invitation of the same person end one after the other, ${first} first`, async () => {
      const files = [
        crew(),
        parts("B1", "Spare chain"),
        meters("Kiln"),
        pms("Kiln"),
      ];
      let tansy: string;
      let start: () => Promise<Answered>;
      let row: readonly [string, string];
      if (step === "import") {
        tansy = onlyId(await imports.load(crew()), "person");
        const { digest } = await imports.preview(...files);
        start = () => imports.confirm(files, digest);
        row = ["asset", kiln];
      } else {
        const report = await imports.load(...files);
        const ready = await imports.look(report.id);
        assert.ok(ready.state === "ready");
        tansy = onlyId(report, "person");
        start = () => imports.undoWith(report.id, ready.digest);
        row = ["pm", onlyId(report, "pm")];
      }
      const inviting = () => invite(tansy, emailOf("Tansy"));
      const [one, two, gate] =
        first === "invitation"
          ? ([inviting, start, ["person", tansy]] as const)
          : ([start, inviting, row] as const);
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
        first === "invitation" ? answers.toReversed() : answers;
      assert.ok(mine && theirs);
      const invited = await h.pool.query(
        "SELECT 1 FROM login WHERE person_id = $1",
        [tansy],
      );
      // An undo that went first took the person with it, so there is nobody to invite.
      const gone = step === "undo" && first === "undo";
      assert.equal(theirs.status, 200, JSON.stringify(theirs.body));
      assert.equal(invited.rowCount, gone ? 0 : 1);
      // An invitation keeps the person, which the undo the Admin saw didn't say.
      if (step === "undo" && first === "invitation")
        assert.equal(refusalOf(mine.body), "undo_changed");
      else assert.ok(mine.status < 300, JSON.stringify(mine.body));
    });
