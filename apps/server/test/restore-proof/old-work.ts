import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import type { SyncHarness } from "../sync-harness.ts";
import { guided, madeFor, mapped, sheet, told } from "./guided.ts";

// Work orders an old system had, open and closed (#1489), through Hum's own
// routes at an invented rope walk (#1507): what an undo kept because a person
// had cancelled it, and the same order brought back by a later import.

export const ROPE_WALK = "OW Rope Walk";

/** The undo each of the walk's imports has before the export, oldest first. */
export const WALK_UNDO = ["undone", "undone", "later", "ready"];

const HEADS: [head: string, field: string | null][] = [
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
function orders(name: string, lines: Record<string, string>[], more = {}) {
  const rows = lines.map((line) => HEADS.map(([head]) => line[head] ?? ""));
  return mapped(
    sheet(name, [HEADS.map(([head]) => head), ...rows]),
    [
      {
        kind: "work_order",
        columns: HEADS.map(([, field]) => field),
        identify: 0,
        rules: HEADS.flatMap(([head], column): object[] => {
          if (head === "Assigned to") return [{ column, separator: ";" }];
          const words = WORDS[head];
          const used = new Set(rows.map((row) => row[column]));
          return words
            ? [
                {
                  column,
                  matches: Object.entries(words)
                    .filter(([from]) => used.has(from))
                    .map(([from, to]) => ({ from, to })),
                },
              ]
            : [];
        }),
      },
    ],
    { people: { confirmed: true, merges: [] }, ...more },
  );
}

const plain = { Status: "Open", Priority: "Routine", Type: "Fix" };

export async function seedOldWork(
  h: SyncHarness,
  photo?: { id: string; bytes: Buffer },
) {
  const { id: site } = await h.createSite(ROPE_WALK, []);
  const planner = await h.person("OW Bryn Hale");
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: planner,
      roles: ["Planner"],
    }),
  );
  const on = guided(h.appPool, (await h.signIn(h.admin)).token, site);
  const plans = guided(h.appPool, (await h.signIn(planner)).token, site);
  const cancel = (id: string) =>
    plans.call("POST", `/api/work-orders/${id}/cancel`, {
      from: "approved",
      reason: "OW Asked for twice",
    });
  const place = (name: string, machine: string, prefix: string) => [
    mapped(
      sheet(`${name}-places.csv`, [
        ["ID", "Name"],
        [`${prefix}-L1`, `OW ${name} floor`],
      ]),
      [{ kind: "location", columns: [null, "name"], identify: 0 }],
    ),
    mapped(
      sheet(`${name}-machines.csv`, [
        ["ID", "Name", "At"],
        [`${prefix}-A1`, machine, `${prefix}-L1`],
      ]),
      [{ kind: "asset", columns: [null, "name", "location"], identify: 0 }],
    ),
  ];

  // A small old list, undone after a person had cancelled one of its orders.
  // No later import has it, so that order stays hidden, with what it is on.
  const small = await on.load([
    ...place("shed", "OW Tar kettle", "K"),
    orders("shed-work.csv", [
      { ...plain, ID: "K-1", Title: "OW Skim the kettle", Asset: "K-A1" },
      { ...plain, ID: "K-2", Title: "OW Patch the lid", Asset: "K-A1" },
    ]),
  ]);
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
  const first = await on.load(main());
  const cancelled = madeFor(first, "W-5");
  await cancel(cancelled);
  if (photo) {
    const hash = createHash("sha256").update(photo.bytes).digest();
    await plans.call("POST", "/api/comments", {
      table: "work_order",
      record: cancelled,
      id: randomUUID(),
      body: "OW The same posts",
      mentions: [],
      photos: [
        {
          id: photo.id,
          mime_type: "image/jpeg",
          byte_size: photo.bytes.length,
          part_size: 65536,
          part_count: 1,
          digest: createHash("sha256").update(hash).digest("hex"),
        },
      ],
    });
    await plans.call(
      "PUT",
      `/api/media/${photo.id}/parts/0`,
      new Uint8Array(photo.bytes),
      {
        "x-hum-part-sha256": hash.toString("hex"),
      },
    );
  }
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
  const again = await on.load(main());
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
  if (photo)
    assert.deepEqual(
      await plans.open(`/api/media/${photo.id}/content`),
      photo.bytes,
    );
  assert.notEqual(madeFor(again, "W-1"), madeFor(first, "W-1"));

  // Work orders alone, on the machine that came back, by its Hum code.
  const { rows } = await h.pool.query<{ code: string }>(
    "SELECT code FROM asset WHERE id = $1",
    [madeFor(again, "W-A1")],
  );
  const Asset = rows[0]?.code ?? "";
  const alone = await on.load([
    orders("yard-work.csv", [
      { ...plain, ID: "Y-1", Title: "OW Rake the yard", Asset },
    ]),
  ]);
  assert.deepEqual(told(alone), ["work_order Y-1 new"]);
  return {
    site,
    planner,
    hidden,
    cancelled,
    closed: madeFor(again, "W-3"),
    again: again.id,
  };
}
