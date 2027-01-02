import assert from "node:assert/strict";
import { it } from "node:test";
import type { SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { comparisonOf, inboxOf } from "../src/inbox/model.ts";
import { rowTarget } from "../src/inbox/notifications.ts";
import {
  answerFinding,
  checklistOf,
  followUpProblem,
  stepAnswers,
  unassignedReadings,
} from "../src/work-orders/checklist.ts";
import { workOrdersOf } from "../src/work-orders/store.ts";

// What a phone reads of a recheck that Hum sent it (#1703). Sample: WO-1021
// Inspect drive motor, its discharge pressure at 7.4 bar over a limit of 6,
// and WO-1022, the repair linked to it.

const uuid = (n: number) =>
  `0a000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const site = uuid(1);
const pressure = uuid(12);
const inspection = uuid(21);
const repair = uuid(22);
const spare = uuid(23);
const high = uuid(51);
const dana = {
  id: uuid(31),
  name: "Dana Reyes",
  role: "Technician" as const,
};
const order = { id: inspection, site_id: site, status: "complete" };
const clock = (hour: number) => `2026-12-07T${hour}:00:00.000000Z`;

const row = (table: string, data: Record<string, unknown>): SyncedRow =>
  ({
    table,
    row: {
      site_id: site,
      version: 1,
      field_versions: {},
      deleted_at: null,
      created_at: clock(10),
      created_by: dana.id,
      ...data,
    },
  }) as unknown as SyncedRow;

const job = (id: string, status: string, more: Record<string, unknown> = {}) =>
  row("work_order", {
    id,
    code: `WO-10${id.slice(-2)}`,
    title: "Reseat relief valve",
    location_id: uuid(41),
    work_type: "corrective",
    status,
    urgency: "normal",
    priority: 3,
    target_from: clock(10),
    finish_by: clock(10),
    status_since: clock(10),
    lead_id: null,
    assignee_ids: [],
    ...more,
  });

/** The repair's moves as they reached Hum: Complete was made at 13:00 with no signal. */
const moves = [
  row("work_order_event", {
    id: uuid(62),
    work_order_id: repair,
    kind: "moved",
    to_status: "complete",
    made_at: clock(13),
    created_at: clock(15),
    sync_seq: "10",
  }),
  row("work_order_event", {
    id: uuid(61),
    work_order_id: repair,
    kind: "moved",
    to_status: "in_progress",
    made_at: null,
    created_at: clock(11),
    sync_seq: "9",
  }),
];

const recheck = (n: number, hour: number, more: Record<string, unknown>) =>
  row("checklist_finding_recheck", {
    id: uuid(n),
    work_order_id: inspection,
    result_id: high,
    step_id: pressure,
    kind: "reading",
    reading: 4,
    reason: null,
    recorded_at: clock(hour),
    recorded_by_name: "Dana Reyes",
    made_offline: true,
    ...more,
  });

const link = row("checklist_finding_response", {
  id: uuid(71),
  work_order_id: inspection,
  result_id: high,
  step_id: pressure,
  kind: "link",
  linked_work_order_id: repair,
  reason: null,
  decided_at: clock(10),
  decided_by_name: "Dana Reyes",
});

/** The finding as a phone that pulled these rows shows it. */
function phone(rows: SyncedRow[]) {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  store.applyPull({
    sites: [site],
    pages: [
      {
        site_id: site,
        cursor: "next",
        more: false,
        rows: [
          job(inspection, "complete"),
          job(repair, "complete"),
          job(spare, "approved"),
          row("checklist_step", {
            id: pressure,
            work_order_id: inspection,
            section: "",
            required: true,
            position: 1,
            kind: "reading",
            title: "Discharge pressure",
            reading_min: 2,
            reading_max: 6,
            reading_unit: "bar",
          }),
          row("checklist_result", {
            id: high,
            work_order_id: inspection,
            step_id: pressure,
            reading: 7.4,
            outcome: null,
            note: null,
            recorded_at: clock(10),
            recorded_by_name: "Dana Reyes",
          }),
          ...rows,
        ],
      },
    ],
  });
  const checklist = checklistOf(store, order, dana);
  const orders = workOrdersOf(store, site, dana, []).orders;
  const finding = stepAnswers(checklist, orders, inspection).findings.get(
    pressure,
  );
  assert.ok(finding);
  return { store, checklist, orders, finding };
}

it("settles a finding as Hum does, by when the repair was finished and not when that arrived", () => {
  const read = (...rows: SyncedRow[]) => {
    const { store, finding } = phone([link, ...moves, ...rows]);
    store.close();
    return [finding.status, finding.open];
  };
  assert.deepEqual(read(), ["work_done", true]);
  assert.deepEqual(read(recheck(81, 12, {})), ["work_done", true]);
  assert.deepEqual(read(recheck(81, 14, {})), ["verified", false]);
  assert.deepEqual(read(recheck(82, 15, { reading: 7 }), recheck(81, 14, {})), [
    "work_done",
    true,
  ]);
  assert.deepEqual(
    read(
      recheck(81, 14, { kind: "waiver", reading: null, reason: "Gauge gone" }),
    ),
    ["waived", false],
  );
});

/** A follow-up raised from the step; this phone may not hold it. */
const followUp = (more: Record<string, unknown> = {}) => {
  const raised = job(repair, "complete");
  Object.assign(raised.row, {
    follow_up_of: inspection,
    follow_up_step_id: pressure,
    ...more,
  });
  return raised;
};
const withOrder = (given: SyncedRow, rows: SyncedRow[]) => {
  const { store, finding } = phone([given, ...rows]);
  store.close();
  return [finding.status, finding.open];
};

it("shows a reading with no repair as verified only once Hum says there was none", () => {
  const normal = (more: Record<string, unknown>) => recheck(81, 14, more);
  const read = (...rows: SyncedRow[]) => {
    const { store, finding } = phone(rows);
    store.close();
    return [finding.status, finding.open];
  };
  assert.deepEqual(read(normal({ no_repair: true })), ["verified", false]);
  // A follow-up this phone doesn't hold, or a Hum that doesn't say.
  assert.deepEqual(read(normal({ no_repair: false })), ["needs_action", true]);
  assert.deepEqual(read(normal({})), ["needs_action", true]);
  // A link to work it doesn't hold, which reached Hum after the reading did.
  const hidden = row("checklist_finding_response", {
    ...link.row,
    linked_work_order_id: uuid(29),
  });
  assert.deepEqual(read(hidden, normal({ no_repair: true })), ["linked", true]);
  assert.deepEqual(
    read(
      normal({ no_repair: true }),
      recheck(82, 15, { reading: 7, no_repair: true }),
    ),
    ["needs_action", true],
  );
});

it("stops showing verified once it has a repair linked after the reading, whatever Hum said before", () => {
  const { store, finding } = phone([recheck(81, 14, { no_repair: true })]);
  try {
    assert.equal(finding.status, "verified");
    const later = row("checklist_finding_response", {
      ...link.row,
      decided_at: clock(15),
      created_at: clock(16),
    });
    store.applyPull({
      sites: [site],
      pages: [{ site_id: site, cursor: "later", more: false, rows: [later] }],
    });
    const now = stepAnswers(
      checklistOf(store, order, dana),
      workOrdersOf(store, site, dana, []).orders,
      inspection,
    ).findings.get(pressure);
    assert.deepEqual(
      [now?.status, now?.open, now?.settled_by],
      ["work_done", true, null],
    );
  } finally {
    store.close();
  }
});

it("doesn't show its own reading with no repair as verified before Hum has it", () => {
  const { store } = phone([]);
  try {
    store.create("checklist_finding_recheck", site, {
      work_order_id: inspection,
      result_id: high,
      kind: "reading",
      reading: 4,
      recorded_at: clock(14),
    });
    const finding = stepAnswers(
      checklistOf(store, order, dana),
      workOrdersOf(store, site, dana, []).orders,
      inspection,
    ).findings.get(pressure);
    assert.deepEqual(
      [finding?.status, finding?.open, finding?.rechecks.length],
      ["needs_action", true, 1],
    );
  } finally {
    store.close();
  }
});

it("counts a follow-up that was deleted or undone as a repair there was, and names none", () => {
  const normal = recheck(81, 14, { no_repair: true });
  assert.deepEqual(
    withOrder(followUp({ version: 2, deleted_at: clock(12) }), [normal]),
    ["needs_action", true],
  );
  assert.deepEqual(
    withOrder(followUp({ version: 2, status: "cancelled" }), [normal]),
    ["needs_action", true],
  );
  assert.deepEqual(withOrder(followUp({ version: 2 }), [...moves, normal]), [
    "verified",
    false,
  ]);
});

it("waits for a linked repair it doesn't hold, and not for one it knows is removed", () => {
  const gone = (rows: SyncedRow[]) =>
    withOrder(
      job(repair, "in_progress", { version: 2, deleted_at: clock(12) }),
      [link, ...rows],
    );
  assert.deepEqual(gone([]), ["needs_action", true]);
  // A reading after it was removed still needs another repair, or a waiver.
  assert.deepEqual(gone([recheck(81, 14, {})]), ["needs_action", true]);

  // The same finding with that repair never sent: unknown, so it stays open.
  const unknown = {
    ...link,
    row: { ...link.row, linked_work_order_id: uuid(99) },
  };
  for (const rows of [[], [recheck(81, 14, {})]]) {
    const { store, finding } = phone([unknown as SyncedRow, ...rows]);
    assert.deepEqual(
      [finding?.status, finding?.open, finding?.work_order_id],
      ["linked", true, uuid(99)],
    );
    store.close();
  }
});

it("takes no other answer once a reading with no repair is verified", () => {
  const { store, checklist, orders } = phone([
    recheck(81, 14, { no_repair: true }),
  ]);
  try {
    assert.deepEqual(
      answerFinding(
        store,
        order,
        high,
        { kind: "link", linked_work_order_id: spare },
        orders,
        clock(16),
      ),
      { ok: false, problem: "decided" },
    );
    assert.equal(
      followUpProblem(checklist, orders, {
        follow_up_of: inspection,
        follow_up_step_id: pressure,
      }),
      "stepDecided",
    );
  } finally {
    store.close();
  }
});

it("takes no other answer while a waiver stands with no work", () => {
  const { store, checklist, orders, finding } = phone([
    recheck(81, 14, { kind: "waiver", reading: null, reason: "Gauge gone" }),
  ]);
  try {
    assert.equal(finding.status, "waived");
    const made = answerFinding(
      store,
      order,
      high,
      { kind: "link", linked_work_order_id: spare },
      orders,
      clock(16),
    );
    assert.deepEqual(made, { ok: false, problem: "decided" });
    assert.equal(
      followUpProblem(checklist, orders, {
        follow_up_of: inspection,
        follow_up_step_id: pressure,
      }),
      "stepDecided",
    );
  } finally {
    store.close();
  }
});

it("offers one more job only after the failed reading strictly follows completion", () => {
  for (const hour of [12, 13, 14]) {
    const { store, finding } = phone([
      link,
      ...moves,
      recheck(83, hour, { reading: 8 }),
    ]);
    assert.equal(Boolean(finding.another_repair), hour > 13);
    store.close();
  }
  const { store, finding } = phone([link, recheck(83, 14, { reading: 8 })]);
  assert.equal(
    Boolean(finding.another_repair),
    false,
    "missing completion history",
  );
  store.close();
});

it("Review opens the unassigned inspection step until a confirmed reading settles it", () => {
  for (const settled of [false, true]) {
    const { store, orders } = phone(
      settled ? [recheck(85, 14, { no_repair: true })] : [],
    );
    const review = unassignedReadings(store, site, orders);
    assert.deepEqual(
      review.map((item) => [item.id, item.step]),
      settled ? [] : [[inspection, pressure]],
    );
    store.close();
  }
});

it("opens the original step from an alert even when the order must be fetched", () => {
  for (const cached of [true, false]) {
    const target = rowTarget(
      {
        record_table: "work_order",
        record_id: uuid(9),
        code: "WO-101",
        title: "Pump",
        comment_id: null,
        what: {
          kind: "recheck_reopened",
          key: "session.notifications.what.recheckReopened",
          params: { step_id: pressure },
        },
      },
      () => cached,
    );
    assert.deepEqual(target, {
      kind: cached ? "open" : "fetch",
      table: "work_order",
      id: uuid(9),
      code: "WO-101",
      name: "Pump",
      step: pressure,
    });
  }
});

it("keeps a queued and then refused normal reading separate from confirmed Review through discard", () => {
  const { store, orders } = phone([]);
  try {
    store.create("checklist_finding_recheck", site, {
      work_order_id: inspection,
      result_id: high,
      recorded_at: clock(14),
      kind: "reading",
      reading: 5,
    });
    const pending = checklistOf(store, order, dana);
    const local = pending.rechecks[0];
    assert.ok(local && pending.pending.has(local.id));
    assert.equal(unassignedReadings(store, site, orders).length, 1);
    const sent = store.outbox().at(-1);
    assert.ok(sent);
    const change_id = sent.change.change_id;
    store.applyReceipts([
      {
        change_id,
        outcome: "refused",
        reason: "invalid",
        detail: "checklist_finding_decided",
      },
    ]);
    const refused = checklistOf(store, order, dana);
    assert.equal(refused.rechecks.length, 0);
    assert.equal(refused.refusedRechecks?.[0]?.entry.reading, 5);
    const item = inboxOf(
      store,
      site,
      ["Technician"],
      new Map(),
      dana.id,
    ).items.find((i) => i.kind === "not_applied");
    assert.equal(item?.record?.step, pressure);
    assert.match(item?.record?.inspection?.submitted ?? "", /5 bar/);
    assert.match(item?.record?.inspection?.current ?? "", /7.4 bar/);
    store.discard(change_id);
    assert.equal(
      checklistOf(store, order, dana).refusedRechecks?.length ?? 0,
      0,
    );
    assert.equal(unassignedReadings(store, site, orders).length, 1);
  } finally {
    store.close();
  }
});

it("Review shows only a visible proposed job beside the original repair and governing waiver", () => {
  const other = uuid(24);
  const { store } = phone([
    link,
    ...moves,
    recheck(81, 11, {
      kind: "waiver",
      reading: null,
      reason: "Gauge replaced",
    }),
    recheck(82, 12, {}),
    ...[spare, other].map((id, i) =>
      row("sync_conflict", {
        id: uuid(90 + i),
        table_name: "checklist_finding_response",
        record_id: uuid(94 + i),
        route: "review_queue",
        status: "open",
        detail: true,
        late_reason: "access_ended",
        entry_op: "create",
        entry_fields: {
          kind: "link",
          work_order_id: inspection,
          result_id: high,
          linked_work_order_id: id.toUpperCase(),
        },
        client_person_id: dana.id,
      }),
    ),
  ]);
  try {
    const second = uuid(2);
    store.applyPull({
      sites: [site, second],
      pages: [
        {
          site_id: second,
          cursor: "other",
          more: false,
          rows: [
            job(other, "approved", { site_id: second, code: "WO-SECRET" }),
          ],
        },
      ],
    });
    assert.equal(store.record("work_order", other)?.data.code, "WO-SECRET");
    const { review } = inboxOf(store, site, ["Supervisor"]);
    assert.equal(review.length, 2);
    for (const item of review) {
      const evidence = item.record?.inspection;
      assert.ok(evidence);
      assert.ok(evidence.lines.some((line) => line.includes("WO-1022")));
      assert.ok(
        evidence.lines.some(
          (line) =>
            line.includes("Recheck waived") && line.includes("Gauge replaced"),
        ),
      );
      const visible = item.id === uuid(90);
      assert.equal(evidence.submitted.includes("WO-1023"), visible);
      assert.equal(
        comparisonOf(item).some((r) => String(r.now).includes("WO-1023")),
        visible,
      );
      assert.ok(!JSON.stringify(item).includes("WO-SECRET"));
    }
  } finally {
    store.close();
  }
});
