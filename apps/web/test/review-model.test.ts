import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { type ReviewRow, wasNowOf } from "@hum/session";
import type { ConflictsView } from "../src/conflicts-api.ts";
import {
  acceptLabel,
  comparisonOf,
  decisionChange,
  decisionRefusalText,
  isLateCheckpoint,
  lateCheckpointLine,
  lateCheckpointNote,
  lateOf,
  openTarget,
  reviewQueueOf,
  sentForReview,
} from "../src/review-model.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const PUMP = "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
const BAY = "1d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
const PIA = "11111111-2222-4333-8444-555555555555";

function detail(
  id: string,
  over: Partial<Extract<ReviewRow, { detail: true }>> = {},
): ReviewRow {
  return {
    detail: true,
    id,
    site_id: SITE,
    table_name: "asset",
    record_id: PUMP,
    status: "open",
    version: 1,
    late_reason: "retired",
    late_at: "2026-12-04T09:30:00Z",
    late_was: { make: "Old make" },
    op: "update",
    fields: { make: "New make" },
    change_id: `change-${id}`,
    client_person_id: PIA,
    client_name: "Pia Planner",
    client_device: "phone",
    client_made_at: "2026-12-04T09:00:00Z",
    client_made_offline: true,
    client_received_at: "2026-12-04T10:00:00Z",
    resolution: null,
    resolved_by: null,
    resolved_name: null,
    resolved_at: null,
    reject_reason: null,
    ...over,
  };
}

function view(
  review: ConflictsView["review"],
  seesAll: boolean,
): ConflictsView {
  return {
    open: [],
    review,
    refused: [],
    settled_first: [],
    may_settle_own: true,
    sees_all: seesAll,
  };
}

const retiredPump = {
  code: "AST-0001",
  name: "Pump",
  state: "retired",
  version: 7,
};

it("#1109 links a late return to its work order and sends its credit destination", () => {
  const item = {
    entry: detail("late-stock", {
      table_name: "part_movement",
      op: "create",
      late_reason: "closed",
      fields: { issue_id: BAY, quantity: 1 },
    }),
    record: { ...retiredPump, state: "closed", work_order_id: PUMP },
  };
  assert.ok(item.entry.detail);
  const stock = view([item], true);
  assert.equal(reviewQueueOf(stock, "any", "work_order").items.length, 1);
  assert.equal(lateOf(stock, PIA, "work_order", PUMP)?.open, 1);
  assert.deepEqual(wasNowOf(item.entry), [
    { field: "Returned", was: null, now: 1 },
  ]);
  assert.deepEqual(
    wasNowOf({ ...item.entry, fields: { part_bin_id: BAY, quantity: 2 } }),
    [{ field: "Issued", was: null, now: 2 }],
  );
  assert.equal(acceptLabel({ ...item, entry: item.entry }), "Accept & reopen");
  assert.equal(
    acceptLabel({
      ...item,
      entry: item.entry,
      record: { ...item.record, asset_retired: true },
    }),
    "Accept & attach (status unchanged)",
  );
  assert.equal(
    acceptLabel({
      ...item,
      entry: item.entry,
      record: { ...item.record, state: "cancelled" },
    }),
    "Accept & attach (status unchanged)",
  );
  assert.equal(
    acceptLabel({
      ...item,
      entry: item.entry,
      record: { ...item.record, state: "complete" },
    }),
    "Accept",
  );
  assert.deepEqual(
    decisionChange(
      { ...item, entry: item.entry },
      {
        kind: "reject",
        reason: " Credit the bench ",
        recharge: { cost_centre: "Bench" },
      },
    ).fields,
    {
      kind: "reject",
      reason: "Credit the bench",
      recharge: { cost_centre: "Bench" },
    },
  );
});

describe("the web review queue (#77)", () => {
  const queue = view(
    [
      { entry: detail("r1"), record: retiredPump },
      {
        entry: detail("r2", {
          late_reason: "access_ended",
          table_name: "location",
          record_id: BAY,
          op: "create",
          late_was: null,
          fields: { name: "Bay 9" },
        }),
        record: null,
      },
      { entry: detail("r3", { status: "resolved" }), record: retiredPump },
    ],
    true,
  );

  it("shows only an author's detailed open submissions, separate from the review queue", () => {
    const mine = view(
      [
        ...queue.review,
        {
          entry: detail("theirs", { client_person_id: "other" }),
          record: retiredPump,
        },
      ],
      false,
    );
    assert.deepEqual(
      sentForReview(mine, PIA).items.map((i) => i.entry.id),
      ["r1", "r2"],
    );
    assert.equal(sentForReview(mine, PIA, "retired", "asset").items.length, 1);
    assert.equal(sentForReview(mine, PIA, "any", "work_order").total, 2);
    assert.equal(sentForReview(queue, PIA).total, 0);
    assert.equal(reviewQueueOf(mine).total, 0);
  });

  it("lists open late entries for a reviewer, through the Why late and Record filters", () => {
    assert.deepEqual(
      reviewQueueOf(queue).items.map((i) => i.entry.id),
      ["r1", "r2"],
    );
    assert.equal(reviewQueueOf(queue, "access_ended").items.length, 1);
    assert.equal(reviewQueueOf(queue, "any", "asset").items[0]?.entry.id, "r1");
    assert.equal(reviewQueueOf(queue, "retired", "location").total, 2);
    assert.deepEqual(reviewQueueOf(view(queue.review, false)).items, []);
  });

  it("says what accepting does: a note on a Retired asset, Accept elsewhere", () => {
    const [onAsset, onLocation] = reviewQueueOf(queue).items;
    assert.ok(onAsset && onLocation);
    assert.equal(acceptLabel(onAsset), "Keep as note (fields unchanged)");
    assert.equal(
      acceptLabel({
        ...onAsset,
        record: { ...retiredPump, state: "in_storage" },
      }),
      "Keep as note (fields unchanged)",
      "still a note after a restore",
    );
    assert.equal(acceptLabel(onLocation), "Accept");
  });

  it("shows Was and Now, with no Was for a new record, and a command as its effect", () => {
    const [onAsset, onLocation] = reviewQueueOf(queue).items;
    assert.deepEqual(wasNowOf(onAsset?.entry as never), [
      { field: "Make", was: "Old make", now: "New make" },
    ]);
    assert.deepEqual(wasNowOf(onLocation?.entry as never), [
      { field: "Name", was: undefined, now: "Bay 9" },
    ]);
    assert.deepEqual(
      wasNowOf(
        detail("r4", {
          op: "command",
          fields: { kind: "state", from: "in_service", to: "out_of_service" },
          late_was: { state: "retired" },
        }) as never,
      ),
      [{ field: "State", was: "retired", now: "out_of_service" }],
    );
  });

  it("lists a late clash choice as the value picked, accepted over the record version seen (#240)", () => {
    const choice = detail("r5", {
      late_reason: "access_ended",
      late_was: { model: "Changed meanwhile" },
      op: "choice",
      fields: { model: "Device model" },
      choice: { field: "model", keep: "device" },
    });
    const pump = { ...retiredPump, state: "in_service", version: 9 };
    const [item] = reviewQueueOf(
      view([{ entry: choice, record: pump }], true),
    ).items;
    assert.ok(item);
    assert.equal(acceptLabel(item), "Accept");
    assert.deepEqual(wasNowOf(item.entry), [
      { field: "Model", was: "Changed meanwhile", now: "Device model" },
    ]);
    assert.deepEqual(decisionChange(item, { kind: "accept" }).fields, {
      kind: "accept",
      seen: 9,
    });
  });

  it("sends an accept over the version seen, and a trimmed reject reason", () => {
    const [onAsset] = reviewQueueOf(queue).items;
    assert.ok(onAsset);
    assert.deepEqual(decisionChange(onAsset, { kind: "accept" }).fields, {
      kind: "accept",
      seen: 7,
    });
    assert.deepEqual(
      decisionChange(onAsset, { kind: "reject", reason: "  Scrapped " }).fields,
      { kind: "reject", reason: "Scrapped" },
    );
    assert.equal(
      decisionRefusalText(onAsset, "invalid", "author_not_allowed"),
      "Pia Planner’s roles at this site no longer allow this change. Reject it with a reason instead.",
    );
    assert.equal(
      decisionRefusalText(onAsset, "unknown_record"),
      "This record is no longer available at this site.",
    );
  });

  it("marks a record with its open late entries for everyone, opens it for reviewers, and shows the author a rejection", () => {
    const marker: ReviewRow = {
      detail: false,
      id: "m1",
      site_id: SITE,
      table_name: "asset",
      record_id: PUMP,
      status: "open",
      version: 1,
    };
    assert.deepEqual(
      lateOf(
        view([{ entry: marker, record: null }], false),
        "x",
        "asset",
        PUMP,
      ),
      {
        open: 1,
        itemId: null,
        rejected: null,
        cards: [],
        held: 0,
      },
    );
    assert.deepEqual(lateOf(queue, "x", "asset", PUMP), {
      open: 1,
      itemId: "r1",
      rejected: null,
      cards: [
        {
          id: "r1",
          why: "After it was Retired",
          name: "Pia Planner",
          made: "2026-12-04T09:00:00Z",
          received: "2026-12-04T10:00:00Z",
          madeAhead: false,
          rows: [{ field: "Make", was: "Old make", now: "New make" }],
          approvalHold: false,
        },
      ],
      held: 0,
    });
    const rejected = view(
      [
        {
          entry: detail("r5", {
            status: "resolved",
            resolution: "rejected",
            reject_reason: "Scrapped",
            resolved_name: "Sam Supervisor",
            resolved_at: "2026-12-04T11:00:00Z",
          }),
          record: retiredPump,
        },
      ],
      false,
    );
    assert.deepEqual(lateOf(rejected, PIA, "asset", PUMP), {
      open: 0,
      itemId: null,
      rejected: { by: "Sam Supervisor", reason: "Scrapped" },
      cards: [],
      held: 0,
    });
    const pending = view(
      [
        {
          entry: detail("r5", {
            status: "resolved",
            resolution: "rejected",
            reject_reason: "Scrapped",
            pending: true,
          }),
          record: retiredPump,
        },
      ],
      false,
    );
    assert.deepEqual(lateOf(pending, PIA, "asset", PUMP), {
      open: 1,
      itemId: null,
      rejected: null,
      cards: [],
      held: 0,
    });
    assert.equal(lateOf(rejected, "someone-else", "asset", PUMP), null);
  });

  it("shows a work order its late time, close-out and files, with the device's time apart from Hum's (#177, #153)", () => {
    const ORDER = "2d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
    const onOrder = { ...retiredPump, state: "closed", work_order_id: ORDER };
    const entries = view(
      [
        {
          entry: detail("t1", {
            table_name: "work_order_time",
            record_id: "3d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6",
            op: "create",
            late_was: null,
            fields: {
              work_order_id: ORDER,
              kind: "manual",
              started_at: "2026-12-04T08:00:00Z",
              ended_at: "2026-12-04T08:45:00Z",
            },
            // The phone's clock was ahead of Hum's.
            client_made_at: "2026-12-04T10:30:00Z",
          }),
          record: onOrder,
        },
        {
          entry: detail("c1", {
            table_name: "work_order_closeout",
            record_id: ORDER,
            late_reason: "completed",
            late_was: null,
            fields: { note: "Belt replaced" },
            client_person_id: "someone-else",
          }),
          record: onOrder,
        },
        {
          entry: detail("o1", {
            table_name: "work_order_time",
            record_id: "4d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6",
          }),
          record: { ...onOrder, work_order_id: "another-order" },
        },
      ],
      false,
    );
    const late = lateOf(entries, PIA, "work_order", ORDER);
    assert.equal(late?.open, 2, "the other work order's entry stays there");
    // Pia reads her own entry only; she doesn't work the queue.
    assert.deepEqual(late?.cards, [
      {
        id: "t1",
        why: "After it was Retired",
        name: "Pia Planner",
        made: "2026-12-04T10:00:00Z",
        received: "2026-12-04T10:00:00Z",
        madeAhead: true,
        rows: [{ field: "Time worked", was: null, now: "45 min added" }],
        approvalHold: false,
      },
    ]);
    const reviewer = lateOf(
      { ...entries, sees_all: true },
      "x",
      "work_order",
      ORDER,
    );
    assert.deepEqual(
      reviewer?.cards.map((c) => [c.id, c.why]),
      [
        ["t1", "After it was Retired"],
        ["c1", "Before they saw it marked Complete"],
      ],
    );
    assert.equal(
      acceptLabel({
        entry: entries.review[0]?.entry as never,
        record: onOrder,
      }),
      "Accept & attach (status unchanged)",
      "Retired wins over Closed",
    );
    // A field edit on it stays a note (Foundation rule 14).
    assert.equal(
      acceptLabel({
        entry: detail("e1", {
          table_name: "work_order",
          record_id: ORDER,
          late_reason: "retired",
          fields: { description: "Offline field note" },
        }) as never,
        record: onOrder,
      }),
      "Keep as note (fields unchanged)",
    );
  });
});

describe("a route's late checkpoint in the review queue (#522)", () => {
  const ORDER = "2d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
  const ZONE = "America/Chicago";
  const late = (state: string, fields: Record<string, unknown> = {}) => {
    const [item] = reviewQueueOf(
      view(
        [
          {
            entry: detail("k1", {
              table_name: "checkpoint_result",
              record_id: "5d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6",
              op: "create",
              late_reason: "completed",
              late_was: null,
              fields: { status: "done", ...fields },
              client_name: "Ravi Patel",
              client_made_at: "2026-12-07T20:10:00Z",
              client_received_at: "2026-12-08T12:02:00Z",
            }),
            record: {
              code: "WO-2498",
              name: "Checkpoint 5 · Gearbox GB-12",
              state,
              version: 6,
              work_order_id: ORDER,
            },
          },
        ],
        true,
      ),
      "any",
      "work_order",
    ).items;
    assert.ok(item, "work orders' filter keeps it");
    return item;
  };

  it("gives who, both times and what the work order is now", () => {
    const closed = late("closed");
    assert.ok(isLateCheckpoint(closed));
    assert.equal(
      lateCheckpointLine(closed, ZONE),
      "Ravi Patel · done Mon 7 Dec 14:10, synced Tue 8 Dec 06:02 · WO-2498 is Closed",
    );
    assert.equal(
      lateCheckpointLine(
        late("closed", { status: "skipped", skip_reason: "Guard locked" }),
        ZONE,
      ),
      "Ravi Patel · skipped Mon 7 Dec 14:10, synced Tue 8 Dec 06:02 · WO-2498 is Closed",
    );
  });

  it("reopens a Closed work order and only attaches to a Cancelled one", () => {
    const closed = late("closed");
    assert.equal(acceptLabel(closed), "Accept & reopen");
    assert.equal(
      lateCheckpointNote(closed),
      "Accepting reopens the Closed work order as “late offline entry”.",
    );
    const cancelled = late("cancelled");
    assert.equal(acceptLabel(cancelled), "Accept & attach (status unchanged)");
    assert.match(lateCheckpointNote(cancelled) ?? "", /status does not change/);
  });

  it("opens the checkpoint's work order", () => {
    assert.deepEqual(openTarget(late("closed")), {
      table: "work_order",
      id: ORDER,
    });
  });
});

describe("late evidence about a temporary fix in the review queue (#1726)", () => {
  const FIX = "3d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
  const REPAIR = "4d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
  const late = (
    kind: "mark" | "link" | "answer" | "resolve",
    {
      held = true,
      code = "WO-101",
      round = 0,
      reopened = 0,
      repair = REPAIR,
      answering = "WO-202",
    }: {
      held?: boolean;
      repair?: string;
      answering?: string | null;
      code?: string | null;
      round?: number;
      reopened?: number;
    } = {},
  ) => {
    const onRepair = kind === "link" || kind === "answer";
    const [item] = reviewQueueOf(
      view(
        [
          {
            entry: detail(`t-${kind}`, {
              table_name: "temporary_fix_record",
              record_id: "5d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6",
              op: "create",
              late_reason: "closed",
              late_was: null,
              fields: {
                kind,
                work_order_id: FIX,
                round,
                ...(onRepair && { repair_id: repair }),
                ...(kind === "answer" && {
                  repair_round: reopened,
                  answer: "yes",
                }),
                ...(kind === "resolve" && { reason: "Line replaced" }),
              },
            }),
            record: held
              ? {
                  code: onRepair ? answering : "WO-101",
                  name: onRepair ? "Replace pipe" : "Clamp pipe",
                  state: "closed",
                  version: 0,
                  work_order_id: onRepair ? REPAIR : FIX,
                  current_fields: { temporary_fix_code: code },
                }
              : null,
          },
        ],
        true,
      ),
      "any",
      "any",
    ).items;
    assert.ok(item);
    return item;
  };
  const rows = (item: ReturnType<typeof late>) =>
    comparisonOf(item).map(({ field, now }) => `${field}: ${now}`);

  it("opens the work order Hum judged it by, never the statement", () => {
    for (const [kind, id] of [
      ["mark", FIX],
      ["link", REPAIR],
      ["answer", REPAIR],
      ["resolve", FIX],
    ] as const) {
      assert.deepEqual(openTarget(late(kind)), { table: "work_order", id });
      assert.equal(openTarget(late(kind, { held: false })), null, kind);
      assert.equal(
        acceptLabel(late(kind)),
        "Accept & attach (status unchanged)",
      );
    }
    // The shell opens that as a work order, and not on the Assets page.
    const shell = fs.readFileSync(
      new URL("../src/shell/Shell.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      shell,
      /openConflictRecord = [^{]*\{\s+if \(table === "work_order" [^{]*\{\s+openTarget\(\{ kind: table, id \}\);\s+return;/,
    );
  });

  it("tells two fixes on one repair, and two rounds of one fix, apart", () => {
    const yes = "Temporary fix: This work resolved it";
    assert.deepEqual(rows(late("answer")), [yes, "Repair job: WO-101"]);
    assert.deepEqual(rows(late("answer", { code: "WO-102" })), [
      yes,
      "Repair job: WO-102",
    ]);
    assert.deepEqual(rows(late("answer", { round: 1 })), [
      yes,
      "Repair job: WO-101, after it was reopened",
    ]);
    for (const [reopened, more] of [
      [0, []],
      [1, ["Times reopened: WO-202 · 1"]],
      [2, ["Times reopened: WO-202 · 2"]],
    ] as const)
      assert.deepEqual(rows(late("answer", { reopened })), [
        yes,
        "Repair job: WO-101",
        ...more,
      ]);
    for (const hidden of [
      late("answer", { code: null }),
      late("answer", { held: false }),
    ])
      assert.deepEqual(rows(hidden), [
        yes,
        "Repair job: A work order that isn’t available here",
      ]);
  });

  it("counts the answering job's reopenings beside its own code, or alone for the same job", () => {
    const times = (options: Parameters<typeof late>[1]) =>
      rows(late("answer", { reopened: 2, ...options }))[2];
    for (const repair of [FIX, FIX.toUpperCase()])
      assert.equal(times({ repair, answering: "WO-101" }), "Times reopened: 2");
    assert.equal(times({ answering: "WO-101" }), "Times reopened: WO-101 · 2");
    for (const gone of [
      { answering: null },
      { answering: "" },
      { held: false },
    ])
      assert.equal(
        times(gone),
        "Times reopened: A work order that isn’t available here · 2",
      );
    for (const none of [{ repair: FIX }, { held: false }, {}])
      assert.equal(times({ ...none, reopened: 0 }), undefined);
  });

  it("shows on its work order's page in the same words", () => {
    const { entry, record } = late("answer", { code: "WO-102", reopened: 1 });
    const item = { entry: { detail: true as const, ...entry }, record };
    const shown = (id: string) =>
      lateOf(view([item], true), PIA, "work_order", id)?.cards[0]?.rows.map(
        ({ now }) => now,
      );
    assert.deepEqual(shown(REPAIR), [
      "This work resolved it",
      "WO-102",
      "WO-202 · 1",
    ]);
    assert.equal(shown(FIX), undefined);
  });
});
