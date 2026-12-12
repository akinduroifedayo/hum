import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Change, Json } from "@hum/sync";
import type { LocalRecord, OutboxEntry } from "@hum/sync/device";
import { confirmedCrewTime } from "../src/work-orders/store.ts";

// A Supervisor's crew strip (#861): who is Free or on a work order comes
// from confirmed records only. A queued start, stop, hold or Complete may
// still be refused, so anyone it touches shows Status unavailable.

const SITE = "5a1e0000-0000-4000-8000-0000000000f1";
const ASH = "a0000000-0000-4000-8000-000000000002";
const BEA = "a0000000-0000-4000-8000-000000000003";
const WO = "c0000000-0000-4000-8000-000000000007";
const OTHER = "c0000000-0000-4000-8000-000000000008";
const ASH_START = "d0000000-0000-4000-8000-000000000001";
const SITE_B = "5a1e0000-0000-4000-8000-0000000000f2";
const WO_B = "c0000000-0000-4000-8000-0000000000b1";
const NOW = "2026-12-03T18:00:00.000Z";

function record(
  table: string,
  id: string,
  data: Record<string, Json>,
  site_id = SITE,
): LocalRecord {
  return { table, id, site_id, version: 1, field_versions: {}, data };
}

const confirmed: Record<string, LocalRecord[]> = {
  work_order: [
    record("work_order", WO, { status: "in_progress" }),
    record("work_order", OTHER, { status: "scheduled" }),
    // Bea also works at a second site, with a timer running there.
    record("work_order", WO_B, { status: "in_progress" }, SITE_B),
  ],
  work_order_time: [
    record("work_order_time", ASH_START, {
      work_order_id: WO,
      person_id: ASH,
      kind: "start",
      started_at: "2026-12-03T17:00:00.000Z",
      created_at: "2026-12-03T17:00:00.000Z",
      created_by: ASH,
    }),
    record(
      "work_order_time",
      "d0000000-0000-4000-8000-0000000000b1",
      {
        work_order_id: WO_B,
        person_id: BEA,
        kind: "start",
        started_at: "2026-12-03T16:00:00.000Z",
        created_at: "2026-12-03T16:00:00.000Z",
        created_by: BEA,
      },
      SITE_B,
    ),
  ],
  work_order_hold: [],
};

let seq = 0;
function queued(
  change: Pick<Change, "table" | "record_id" | "op" | "fields"> &
    Partial<Change>,
  state: OutboxEntry["state"] = "queued",
  awaitingCopy = false,
): OutboxEntry {
  seq += 1;
  return {
    seq,
    change: {
      change_id: `e0000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
      site_id: SITE,
      base: {},
      made_at: "2026-12-03T17:55:00.000Z",
      ...change,
    },
    state,
    receipt: null,
    attempts: 0,
    awaitingCopy,
  };
}

function crewTime(outbox: OutboxEntry[] = [], siteId = SITE) {
  return confirmedCrewTime(
    {
      confirmedRecords: (table: string) => confirmed[table] ?? [],
      outbox: () => outbox,
    },
    siteId,
    NOW,
  );
}

const stop = queued({
  table: "work_order_time",
  op: "create",
  record_id: "d0000000-0000-4000-8000-000000000002",
  fields: {
    work_order_id: WO,
    person_id: ASH,
    kind: "stop",
    ended_at: "2026-12-03T17:55:00.000Z",
    stop_reason: "stopped_by_me",
  },
});

describe("confirmedCrewTime", () => {
  it("reads running timers from confirmed time on in-progress orders", () => {
    const time = crewTime();
    assert.deepEqual([...time.running], [[ASH, WO]]);
    assert.equal(time.unsettled.size, 0);
  });

  it("a confirmed start with a queued stop is neither Free nor settled", () => {
    const time = crewTime([stop]);
    assert.equal(time.running.get(ASH), WO);
    assert.ok(time.unsettled.has(ASH));
    assert.ok(!time.unsettled.has(BEA));
  });

  it("a queued start is unsettled, never working", () => {
    const time = crewTime([
      queued({
        table: "work_order_time",
        op: "create",
        record_id: "d0000000-0000-4000-8000-000000000003",
        fields: {
          work_order_id: OTHER,
          person_id: BEA,
          kind: "start",
          started_at: "2026-12-03T17:55:00.000Z",
        },
      }),
    ]);
    assert.ok(!time.running.has(BEA));
    assert.ok(time.unsettled.has(BEA));
  });

  it("a queued hold or Complete unsettles the order's confirmed crew", () => {
    const commands: Record<string, Json>[] = [
      { kind: "hold", reason_key: "waiting_parts" },
      { kind: "complete" },
    ];
    for (const fields of commands) {
      const time = crewTime([
        queued({ table: "work_order", op: "command", record_id: WO, fields }),
      ]);
      assert.ok(time.unsettled.has(ASH));
    }
  });

  it("a queued on-the-spot start unsettles its person and the crew it stops", () => {
    const time = crewTime([
      queued({
        table: "work_order",
        op: "create",
        record_id: "c0000000-0000-4000-8000-000000000009",
        fields: {},
        on_the_spot: {
          person_id: BEA,
          machine_stopped: false,
          timer_snapshot: [],
        },
      }),
    ]);
    assert.ok(time.unsettled.has(BEA));
  });

  it("a dual-site member's selected site ignores the other site's timer and queued change", () => {
    const elsewhere = [
      queued({
        table: "work_order_time",
        op: "create",
        record_id: "d0000000-0000-4000-8000-0000000000b2",
        site_id: SITE_B,
        fields: {
          work_order_id: WO_B,
          person_id: BEA,
          kind: "stop",
          ended_at: "2026-12-03T17:55:00.000Z",
          stop_reason: "stopped_by_me",
        },
      }),
      queued({
        table: "work_order",
        op: "command",
        record_id: WO_B,
        site_id: SITE_B,
        fields: { kind: "complete" },
      }),
    ];
    const here = crewTime(elsewhere);
    assert.ok(!here.running.has(BEA));
    assert.ok(!here.unsettled.has(BEA));
    assert.deepEqual([...here.running], [[ASH, WO]]);
    // At the other site the same data does count.
    const there = crewTime(elsewhere, SITE_B);
    assert.equal(there.running.get(BEA), WO_B);
    assert.ok(there.unsettled.has(BEA));
    assert.ok(!there.running.has(ASH));
  });

  it("a timer Hum keeps running after In progress moves back to Scheduled still counts", () => {
    const before = confirmed.work_order;
    confirmed.work_order = [
      record("work_order", WO, { status: "scheduled" }),
      ...(before ?? []).filter((r) => r.id !== WO),
    ];
    try {
      const time = crewTime();
      assert.equal(time.running.get(ASH), WO);
      assert.ok(!time.unsettled.has(ASH));
    } finally {
      confirmed.work_order = before ?? [];
    }
  });

  for (const status of ["cancelled", "complete", "closed"])
    it(`a timer Hum leaves running on ${status} work is neither that work nor Free`, () => {
      const before = confirmed.work_order;
      confirmed.work_order = [
        record("work_order", WO, { status }),
        ...(before ?? []).filter((r) => r.id !== WO),
      ];
      try {
        const time = crewTime();
        assert.ok(!time.running.has(ASH));
        assert.ok(time.unsettled.has(ASH));
      } finally {
        confirmed.work_order = before ?? [];
      }
    });

  it("a change Hum applied and pulled back counts as confirmed", () => {
    assert.equal(crewTime([{ ...stop, state: "sent" }]).unsettled.size, 0);
    assert.ok(
      crewTime([{ ...stop, state: "sent", awaitingCopy: true }]).unsettled.has(
        ASH,
      ),
    );
  });

  it("is the only crew time Home's Today reads", () => {
    const source = (file: string) =>
      readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    assert.match(
      source("SignedIn.tsx"),
      /crewTime: \(nowIso\) =>\s*confirmedCrewTime\(opened, currentSite\(session\)\.id, nowIso\)/,
    );
    assert.match(
      source("shell/PhoneShell.tsx"),
      /crewTime: workOrders\.crewTime \?\? null/,
    );
    assert.doesNotMatch(source("home/role-today.ts"), /timeSheetOf/);
  });
});
