import assert from "node:assert/strict";
import { it } from "node:test";
import type { Json, Receipt, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  inboxCopy,
  notAppliedReason,
  notAppliedRowTitle,
  notAppliedTitle,
} from "../src/inbox/copy.ts";
import {
  discardedWith,
  type InboxItem,
  inboxOf,
  notAppliedChoices,
  recordedLines,
} from "../src/inbox/model.ts";

// The Inbox after Hum refused a second follow-up from one step (#1701).
// Sample: WO-1056 Inspect drive motor failed its guard step. Hum kept
// WO-1060 Refit guard; this phone's own follow-up was refused with an hour, a
// photo and a comment on it.

const id = (n: number) =>
  `0a000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const site = id(1);
const step = id(2);
const inspection = id(3);
const kept = id(4);
const raisedAgain = id(5);
const alex = id(6);
const at = "2026-12-07T15:52:00.000Z";

const work = (record: string, code: string, more: Record<string, unknown>) =>
  ({
    table: "work_order",
    row: {
      id: record,
      site_id: site,
      code,
      title: "Refit guard",
      status: "approved",
      created_at: at,
      deleted_at: null,
      version: 1,
      field_versions: {},
      ...more,
    },
  }) as unknown as SyncedRow;

const pull = (store: DeviceStore, ...rows: SyncedRow[]) =>
  store.applyPull({
    sites: [site],
    pages: [{ site_id: site, cursor: "next", more: false, rows }],
  });

function refusedFollowUp(
  accepted?: string,
  detail = "checklist_finding_linked",
) {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  pull(store, work(inspection, "WO-1056", { title: "Inspect drive motor" }));
  const order = store.create("work_order", site, {
    title: "Guard loose",
    status: "approved",
    follow_up_of: inspection,
    follow_up_step_id: step,
  }).record_id;
  store.create("work_order_time", site, {
    work_order_id: order,
    person_id: alex,
    kind: "manual",
    started_at: "2026-12-07T14:00:00.000Z",
    ended_at: "2026-12-07T15:00:00.000Z",
  });
  const fields = {
    kind: "photo" as const,
    mime_type: "image/jpeg",
    byte_size: 4,
    part_size: 4,
    part_count: 1,
    duration_ms: null,
    digest: "00",
  };
  const photo = store.attachMedia({
    siteId: site,
    recordTable: "work_order",
    recordId: order,
    path: "/photos/guard.jpg",
    fields,
  }).media_id;
  const comment = store.create("comment", site, {
    work_order_id: order,
    body: "Two clips gone",
    mentions: [],
    to_requester: false,
  }).record_id;
  store.attachMedia({
    siteId: site,
    recordTable: "comment",
    recordId: comment,
    workOrderId: order,
    path: "/photos/clips.jpg",
    fields,
  });
  store.applyReceipts(
    store.outbox().map(
      ({ change }): Receipt => ({
        change_id: change.change_id,
        outcome: "refused",
        ...(change.table === "work_order"
          ? {
              reason: "invalid",
              detail,
              ...(accepted && { accepted_id: accepted }),
            }
          : { reason: "unknown_record" }),
      }),
    ),
  );
  return { store, order, photo, comment };
}

type NotApplied = Extract<InboxItem, { kind: "not_applied" }>;
const itemsOf = (store: DeviceStore, roles = ["Technician"] as const) =>
  inboxOf(store, site, [...roles], new Map(), alex).items as NotApplied[];
const itemFor = (store: DeviceStore, table: string) =>
  itemsOf(store).find((i) => i.refusal.change.table === table) as NotApplied;

it("offers the kept job by name on the follow-up and on each entry", () => {
  const { store } = refusedFollowUp(kept);
  pull(store, work(kept, "WO-1060", { follow_up_step_id: step }));

  assert.deepEqual(
    itemsOf(store).map((i) => [
      i.refusal.change.table,
      i.move?.destinations.map((d) => [d.code, d.locked]),
    ]),
    ["work_order", "work_order_time", "media", "comment"].map((table) => [
      table,
      [["WO-1060", null]],
    ]),
  );
  const job = itemFor(store, "work_order");
  assert.deepEqual(
    recordedLines(job.move?.entries ?? []).map((l) => l.now),
    ["60 min added", "Photo attached", "Two clips gone", "Photo attached"],
  );
  const [to] = job.move?.destinations ?? [];
  assert.ok(to);
  assert.equal(inboxCopy.moveTo(to.code ?? ""), "Move to WO-1060");
  assert.match(inboxCopy.moveHelp(to, true), /Refit guard/);
  assert.equal(
    notAppliedTitle(itemFor(store, "work_order_time").refusal),
    "This time wasn’t added",
  );
});

it("keeps every entry to move after the follow-up is discarded", () => {
  const { store, order } = refusedFollowUp(kept);
  pull(store, work(kept, "WO-1060", { follow_up_step_id: step }));
  const job = itemFor(store, "work_order");
  assert.deepEqual(discardedWith(job), [job.id]);
  store.discard(job.id);
  const discard = store.outbox().at(-1)?.change.change_id as string;
  store.applyReceipts([
    {
      change_id: discard,
      outcome: "applied",
      record_version: 0,
      field_versions: {},
      conflicts: [],
    },
  ]);
  assert.equal(store.record("work_order", order), undefined);
  assert.equal(itemsOf(store).length, 3);
  const comment = itemFor(store, "comment");
  // Its photo goes where it goes.
  assert.equal(comment.move?.entries.length, 2);
  assert.equal(discardedWith(comment).length, 2);
  for (const item of itemsOf(store))
    store.moveEntries(
      item.move?.entries.map((e) => e.change.change_id) ?? [],
      kept,
    );
  assert.deepEqual(itemsOf(store), []);
  assert.equal(store.mediaOn("work_order", kept).length, 1);
  assert.equal(store.mediaOn("work_order", order).length, 0);
});

it("names no job this phone doesn't hold, and still keeps the entries", () => {
  const { store } = refusedFollowUp();
  assert.equal(itemsOf(store).length, 4);
  for (const item of itemsOf(store))
    assert.deepEqual(item.move?.destinations, []);
});

it("offers the job raised again once the first is cancelled, else says who reviews", () => {
  const { store } = refusedFollowUp(kept);
  pull(
    store,
    work(kept, "WO-1060", { follow_up_step_id: step, status: "cancelled" }),
  );
  const only = itemFor(store, "media").move?.destinations[0];
  assert.equal(only?.locked, "cancelled");
  assert.match(inboxCopy.moveHelp(only, false), /Cancelled.*Supervisor/);
  pull(store, work(raisedAgain, "WO-1071", { follow_up_step_id: step }));
  assert.deepEqual(
    itemFor(store, "media").move?.destinations.map((d) => d.code),
    ["WO-1071"],
  );
});

it("keeps the entries when the step was marked as needing no action, and says so", () => {
  const { store } = refusedFollowUp(undefined, "checklist_finding_decided");
  const job = itemFor(store, "work_order");
  assert.equal(
    notAppliedReason(job.refusal),
    "This step was marked as needing no action first.",
  );
  assert.deepEqual(notAppliedChoices(job.refusal), { correct: false });
  assert.deepEqual(discardedWith(job), [job.id]);
  store.discard(job.id);
  for (const item of itemsOf(store)) {
    assert.deepEqual(item.move?.destinations, []);
    assert.ok(item.move && item.move.entries.length > 0);
    assert.match(
      inboxCopy.noMove[item.move.answer],
      /marked as needing no action.*What you recorded stays here/,
    );
  }
  const left = store.recoveries()[0];
  assert.deepEqual([left?.answer, left?.entries.length], ["decided", 4]);
});

/** The lines an item shows of what the person entered. */
const shownOn = (item: NotApplied) =>
  (item.lines ?? []).map((l) => [l.field, l.now]);

it("shows a refused follow-up in readable words, never its fields or ids", () => {
  const { store, order } = refusedFollowUp(kept);
  const pump = id(30);
  const raw = store.create("work_order", site, {
    asset_id: pump,
    location_id: id(31),
    status: "approved",
    urgency: "high",
    title: "Guard loose",
    work_type: "corrective",
    sub_type_id: id(32),
    description: "Two clips gone",
    estimated_hours: 2,
    planned_headcount: null,
    follow_up_of: inspection,
    follow_up_step_id: step,
  });
  store.applyReceipts([
    {
      change_id: raw.change_id,
      outcome: "refused",
      reason: "invalid",
      detail: "checklist_finding_linked",
    },
  ]);
  const item = () =>
    itemsOf(store).find((i) => i.id === raw.change_id) as NotApplied;
  const typed = [
    ["Title", "Guard loose"],
    ["Description", "Two clips gone"],
  ];
  const rest = [
    ["Urgency", "High"],
    ["Work type", "Corrective"],
    ["Estimated duration", "2 h"],
  ];
  // The asset isn't on this phone: nothing is said of it.
  assert.deepEqual(shownOn(item()), [...typed, ...rest]);
  pull(store, {
    table: "asset",
    row: {
      id: pump,
      site_id: site,
      code: "M-304",
      name: "Drive motor",
      deleted_at: null,
      version: 1,
      field_versions: {},
    },
  } as unknown as SyncedRow);
  assert.deepEqual(shownOn(item()), [
    ...typed,
    ["Asset", "M-304 · Drive motor"],
    ...rest,
  ]);
  for (const each of itemsOf(store))
    assert.doesNotMatch(
      JSON.stringify([
        shownOn(each),
        recordedLines(each.move?.entries ?? []),
        notAppliedRowTitle(each),
      ]),
      /[0-9a-f]{8}-[0-9a-f]{4}|_id|urgency/,
    );
  assert.ok(order);
});

it("names each thing recorded on a refused follow-up on its own row", () => {
  const { store, order } = refusedFollowUp(kept);
  const more: [string, Record<string, Json>][] = [
    ["work_order_other_cost", { description: "Clips", amount: "12.50" }],
    ["asset_downtime", { stopped_at: at, asset_id: id(30) }],
    ["part_movement", { kind: "issue", quantity: 1, part_id: id(33) }],
    ["serial_spare_action", { kind: "remove" }],
    ["serial_spare_repair_cycle", { original_issue_id: id(34) }],
  ];
  for (const [table, fields] of more)
    store.create(table, site, { work_order_id: order, ...fields });
  store.attachMedia({
    siteId: site,
    recordTable: "work_order",
    recordId: order,
    path: "/photos/rattle.m4a",
    fields: {
      kind: "recording",
      mime_type: "audio/mp4",
      byte_size: 4,
      part_size: 4,
      part_count: 1,
      duration_ms: 900,
      digest: "01",
    },
  });
  store.applyReceipts(
    store.outbox().flatMap(({ change, receipt }): Receipt[] =>
      receipt
        ? []
        : [
            {
              change_id: change.change_id,
              outcome: "refused",
              reason: "unknown_record",
            },
          ],
    ),
  );
  const titles = itemsOf(store).map(notAppliedRowTitle);
  assert.deepEqual(titles, [
    "Guard loose",
    "This time wasn’t added",
    "This photo wasn’t added",
    "This comment wasn’t added",
    "This other cost wasn’t added",
    "This downtime record wasn’t added",
    "This stock movement wasn’t added",
    "This spare part change wasn’t added",
    "This spare part repair wasn’t added",
    "This recording wasn’t added",
  ]);
  // Everything that can move is listed on the follow-up too.
  assert.equal(
    recordedLines(itemFor(store, "work_order").move?.entries ?? []).length,
    itemFor(store, "work_order").move?.entries.length,
  );
});

it("says where what was recorded went, once it moved, and keeps Discard to the person", () => {
  const { store, order } = refusedFollowUp(kept);
  pull(store, work(kept, "WO-1060", { follow_up_step_id: step }));
  assert.equal(itemFor(store, "work_order").movedTo, undefined);
  store.moveEntries(
    itemFor(store, "work_order").move?.entries.map((e) => e.change.change_id) ??
      [],
    kept,
  );
  const left = itemsOf(store);
  assert.deepEqual(
    left.map((i) => [i.refusal.change.record_id, i.movedTo, i.move]),
    [[order, "WO-1060", undefined]],
  );
  assert.equal(
    inboxCopy.movedTo("WO-1060"),
    "What you recorded on it moved to WO-1060.",
  );
  assert.deepEqual(notAppliedChoices((left[0] as NotApplied).refusal), {
    correct: false,
  });
  // The person lost that job: it isn't named.
  store.applyPull({
    sites: [site],
    pages: [
      {
        site_id: site,
        cursor: "later",
        more: false,
        rows: [work(kept, "WO-1060", { deleted_at: at, version: 2 })],
      },
    ],
  });
  assert.equal(itemFor(store, "work_order").movedTo, undefined);
});
