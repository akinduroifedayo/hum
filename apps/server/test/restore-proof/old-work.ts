import assert from "node:assert/strict";
import { createRecord, withActor } from "@hum/db";
import type { ColumnRule, ImportField, ImportReport } from "@hum/session";
import type { Pool } from "pg";
import {
  csv,
  importRunner,
  idIn as madeFor,
  upload,
} from "../import-runner.ts";
import type { SyncHarness } from "../sync-harness.ts";

// Work orders an old system had, open and closed (#1489), through Hum's own
// routes at an invented rope walk (#1507): what an undo kept because a person
// had cancelled it, and the same order brought back by a later import.

const told = ({ outcomes }: ImportReport): string[] =>
  outcomes.map(
    ({ kind, source_id, name, result }) =>
      `${kind} ${source_id ?? name} ${result}`,
  );

export const ROPE_WALK = "OW Rope Walk";

/** The undo each of the walk's imports has before the export, oldest first. */
export const WALK_UNDO = ["undone", "undone", "later", "ready"];

const HEADS: [head: string, field: ImportField | null][] = [
  ["ID", null],
  ["Title", "name"],
  ["Asset", "asset"],
  ["Status", "status"],
  ["Priority", "priority"],
  ["Type", "work_type"],
  ["Hours", "estimated_hours"],
  ["Created", "created_on"],
  ["Due", "due"],
  ["Started", "started_on"],
  ["Done", "completed_on"],
  ["Closed", "closed_on"],
  ["Assigned to", "assigned_to"],
  ["Done by", "completed_by"],
  ["Problem", "problem"],
  ["Cause", "cause"],
  ["Remedy", "remedy"],
  ["Time", "time_taken"],
  ["Parts", "parts_used"],
];
const WORDS: Record<string, Record<string, string>> = {
  Status: { Open: "approved", Ready: "planned", "Signed off": "closed" },
  Priority: { Red: "high", Routine: "normal" },
  Type: { Fix: "corrective", Walk: "inspection" },
};

/** Work orders as one file, each row by its headings. Its people are confirmed. */
function orders(name: string, lines: Record<string, string>[]) {
  const rows = lines.map((line) => HEADS.map(([head]) => line[head] ?? ""));
  const file = upload(csv(name, [HEADS.map(([head]) => head), ...rows]), {
    kind: "work_order",
    heads: Object.fromEntries(
      HEADS.flatMap(([head, field]) => (field ? [[head, field]] : [])),
    ),
    words: Object.fromEntries(
      Object.entries(WORDS).map(([head, words]) => [
        head,
        Object.fromEntries(
          Object.entries(words).filter(([word]) =>
            lines.some((line) => line[head] === word),
          ),
        ),
      ]),
    ),
  });
  for (const source of file.sources)
    for (const mapping of source.mappings) {
      const rules: ColumnRule[] = mapping.rules;
      rules.push({
        column: HEADS.findIndex(([head]) => head === "Assigned to"),
        separator: ";",
      });
    }
  return {
    ...file,
    sources: file.sources.map((source) => ({
      ...source,
      people: { confirmed: true, merges: [] },
    })),
  };
}

const plain = { Status: "Open", Priority: "Routine", Type: "Fix" };

export async function seedOldWork(h: SyncHarness) {
  const { id: site } = await h.createSite(ROPE_WALK, []);
  const planner = await h.person("OW Bryn Hale");
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: planner,
      roles: ["Planner"],
    }),
  );
  const on = importRunner(h, (await h.signIn(h.admin)).token, site);
  const token = (await h.signIn(planner)).token;
  async function cancel(id: string) {
    const reply = await on.call(
      "POST",
      `/api/work-orders/${id}/cancel`,
      { from: "approved", reason: "OW Asked for twice" },
      token,
    );
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
  }
  const place = (name: string, machine: string, prefix: string) => [
    upload(
      csv(`${name}-places.csv`, [
        ["ID", "Name"],
        [`${prefix}-L1`, `OW ${name} floor`],
      ]),
      { kind: "location", heads: { Name: "name" } },
    ),
    upload(
      csv(`${name}-machines.csv`, [
        ["ID", "Name", "At"],
        [`${prefix}-A1`, machine, `${prefix}-L1`],
      ]),
      { kind: "asset", heads: { Name: "name", At: "location" } },
    ),
  ];

  // A small old list, undone after a person had cancelled one of its orders.
  // No later import has it, so that order stays hidden, with what it is on.
  const small = await on.load(
    ...place("shed", "OW Tar kettle", "K"),
    orders("shed-work.csv", [
      { ...plain, ID: "K-1", Title: "OW Skim the kettle", Asset: "K-A1" },
      { ...plain, ID: "K-2", Title: "OW Patch the lid", Asset: "K-A1" },
    ]),
  );
  const hidden = madeFor(small, "K-1");
  await cancel(hidden);
  await on.undo(small.id);

  const main = () => [
    ...place("walk", "OW Laying top", "W"),
    orders("walk-work.csv", [
      {
        ...plain,
        ID: "W-1",
        Title: "OW True the spindle",
        Asset: "W-A1",
        Priority: "Red",
        Hours: "2.5",
        Created: "2026-08-03",
        Due: "2026-09-10",
        "Assigned to": "OW Ines Twine;OW Moss Ferrier",
      },
      {
        ...plain,
        ID: "W-2",
        Title: "OW Walk the rails",
        Asset: "W-A1",
        Status: "Ready",
        Type: "Walk",
      },
      // Two rows of one finished order, each with its own line of history.
      ...[
        ["Top slips", "Worn key", "Cut a new key", "3 h 20", "Key steel x 1"],
        ["Top slips", "Loose collar", " Pinned Ω ", "about 1", ""],
      ].map(
        ([Problem = "", Cause = "", Remedy = "", Time = "", Parts = ""]) => ({
          ...plain,
          ID: "W-3",
          Title: "OW Key the top",
          Asset: "W-A1",
          Status: "Signed off",
          Created: "2024-02-01",
          Due: "2024-02-20",
          Started: "2024-02-05",
          Done: "2024-02-06",
          Closed: "2024-02-09",
          "Done by": "OW Moss Ferrier",
          Problem,
          Cause,
          Remedy,
          Time,
          Parts,
        }),
      ),
      // Finished, and the old system never said when.
      {
        ...plain,
        ID: "W-4",
        Title: "OW Oil the traveller",
        Asset: "W-A1",
        Status: "Signed off",
      },
      { ...plain, ID: "W-5", Title: "OW Repaint the posts", Asset: "W-A1" },
    ]),
  ];
  const first = await on.load(...main());
  const cancelled = madeFor(first, "W-5");
  await cancel(cancelled);
  const undone = await on.undo(first.id);
  assert.deepEqual(
    undone.kept.map(({ name, reason }) => `${name} ${reason}`).sort(),
    [
      "OW Laying top linked",
      "OW Repaint the posts cancelled",
      "OW walk floor linked",
    ],
  );

  // The same files again: that very order comes back, cancelled as it was, and
  // the others are new.
  const again = await on.load(...main());
  assert.deepEqual(
    told(again).filter((line) => line.startsWith("work_order")),
    [
      "work_order W-1 new",
      "work_order W-2 new",
      "work_order W-3 new",
      "work_order W-4 new",
      "work_order W-5 refreshed",
    ],
  );
  assert.equal(madeFor(again, "W-5"), cancelled);
  assert.notEqual(madeFor(again, "W-1"), madeFor(first, "W-1"));

  // Work orders alone, on the machine that came back, by its Hum code.
  const { rows } = await h.pool.query<{ code: string }>(
    "SELECT code FROM asset WHERE id = $1",
    [madeFor(again, "W-A1")],
  );
  const Asset = rows[0]?.code ?? "";
  const alone = await on.load(
    orders("yard-work.csv", [
      { ...plain, ID: "Y-1", Title: "OW Rake the yard", Asset },
    ]),
  );
  assert.deepEqual(told(alone), ["work_order Y-1 new"]);
  // Preserve the original order-to-machine links even for rows hidden by Undo.
  const links = [small, first, again, alone].flatMap((batch) => {
    const parent = batch === alone ? again : batch;
    const prefix = batch === small ? "K" : "W";
    return batch.outcomes
      .filter((o) => o.kind === "work_order" && o.result === "new")
      .map((o) => [
        batch.id,
        o.source_id,
        o.record_id,
        madeFor(parent, `${prefix}-A1`),
        madeFor(parent, `${prefix}-L1`),
      ]);
  });
  assert.equal(links.length, 12);
  return {
    links,
    site,
    planner,
    hidden,
    cancelled,
    closed: madeFor(again, "W-3"),
    again: again.id,
  };
}

const read = async (pool: Pool, text: string, ...values: unknown[]) =>
  (await pool.query({ text, values, rowMode: "array" })).rows;
export async function verifyOldWork(
  pool: Pool,
  walkSeed: Awaited<ReturnType<typeof seedOldWork>>,
) {
  const links = await read(
    pool,
    `SELECT i.batch_id,i.source_id,w.id,w.asset_id,w.location_id
    FROM work_order_import i JOIN work_order w ON w.id=i.work_order_id
    JOIN import_batch b ON b.id=i.batch_id WHERE i.site_id=$1 ORDER BY b.number,i.source_id`,
    walkSeed.site,
  );
  assert.deepEqual(links, walkSeed.links);
  const line = (
    [cause, remedy, time_taken]: [string, string, string],
    row: number,
    more = {},
  ) => ({
    problem: "Top slips",
    cause,
    remedy,
    time_taken,
    ...more,
    origins: [{ source: "walk-work.csv", row }],
  });
  const orders = await read(
    pool,
    `SELECT b.number, i.source_id, w.title, w.status, i.status, a.name, l.name,
             i.created_on::text, i.due::text, i.started_on::text, i.completed_on::text, i.closed_on::text,
             w.undone_at IS NOT NULL, w.deleted_at IS NOT NULL
           FROM work_order_import i JOIN work_order w ON w.id = i.work_order_id
           JOIN import_batch b ON b.id = i.batch_id JOIN asset a ON a.id = w.asset_id
           JOIN location l ON l.id = w.location_id
           WHERE i.site_id = $1 AND (w.deleted_at IS NULL OR b.number = 1) ORDER BY 1, 2`,
    walkSeed.site,
  );
  const walk = ["OW Laying top", "OW walk floor"];
  const shed = ["OW Tar kettle", "OW shed floor"];
  const undated = [null, null, null, null, null];
  // biome-ignore format: one line an order
  assert.deepEqual(orders, [
          [1, "K-1", "OW Skim the kettle", "cancelled", "approved", ...shed, ...undated, true, false],
          [1, "K-2", "OW Patch the lid", "approved", "approved", ...shed, ...undated, true, true],
          [2, "W-5", "OW Repaint the posts", "cancelled", "approved", ...walk, ...undated, false, false],
          [3, "W-1", "OW True the spindle", "approved", "approved", ...walk, "2026-08-03", "2026-09-10", null, null, null, false, false],
          [3, "W-2", "OW Walk the rails", "planned", "planned", ...walk, ...undated, false, false],
          [3, "W-3", "OW Key the top", "closed", "closed", ...walk, "2024-02-01", "2024-02-20", "2024-02-05", "2024-02-06", "2024-02-09", false, false],
          [3, "W-4", "OW Oil the traveller", "closed", "closed", ...walk, ...undated, false, false],
          [4, "Y-1", "OW Rake the yard", "approved", "approved", ...walk, ...undated, false, false],
        ]);
  // Who each row names, as the person Hum made for them.
  assert.deepEqual(
    await read(
      pool,
      `SELECT i.source_id, x.field, x.name, p.name, x.origin
             FROM work_order_import i CROSS JOIN LATERAL jsonb_to_recordset(i.people)
               AS x (field text, name text, person_id uuid, origin jsonb)
             LEFT JOIN person p ON p.id = x.person_id
             WHERE i.batch_id = $1 ORDER BY 1, 3, x.origin ->> 'row'`,
      walkSeed.again,
    ),
    [
      ["W-1", "assigned_to", "OW Ines Twine", 2],
      ["W-1", "assigned_to", "OW Moss Ferrier", 2],
      ["W-3", "completed_by", "OW Moss Ferrier", 4],
      ["W-3", "completed_by", "OW Moss Ferrier", 5],
    ].map(([number, field, name, row]) => [
      number,
      field,
      name,
      name,
      { source: "walk-work.csv", row },
    ]),
  );
  assert.deepEqual(
    await read(
      pool,
      `SELECT history FROM work_order_import WHERE work_order_id = $1`,
      walkSeed.closed,
    ),
    [
      [
        [
          line(["Worn key", "Cut a new key", "3 h 20"], 4, {
            parts_used: "Key steel x 1",
          }),
          line(["Loose collar", "Pinned Ω", "about 1"], 5),
        ],
      ],
    ],
  );
  const { hidden, cancelled, planner, again } = walkSeed;
  assert.deepEqual(
    await read(
      pool,
      `SELECT u.kept -> 0 ->> 'reason', u.kept -> 0 ->> 'source_id', (u.kept -> 0 ->> 'id')::uuid,
               w.id, e.reason, e.created_by, r.batch_id, r.before, r.undone_at = u.created_at
             FROM work_order_import_undo u JOIN work_order_import i ON i.batch_id = u.batch_id
             JOIN work_order w ON w.id = i.work_order_id AND w.status = 'cancelled'
             JOIN work_order_event e ON e.work_order_id = w.id AND e.to_status = 'cancelled'
             LEFT JOIN import_batch_refresh r ON r.record_id = w.id
             WHERE u.site_id = $1 ORDER BY 2`,
      walkSeed.site,
    ),
    [
      ["K-1", hidden, null, null, null],
      ["W-5", cancelled, again, {}, true],
    ].map(([number, id, ...back]) => [
      "cancelled",
      number,
      id,
      id,
      "OW Asked for twice",
      planner,
      ...back,
    ]),
  );
}
