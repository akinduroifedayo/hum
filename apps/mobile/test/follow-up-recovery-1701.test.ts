import assert from "node:assert/strict";
import { it } from "node:test";
import type { Receipt, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { inboxCopy, notAppliedTitle } from "../src/inbox/copy.ts";
import {
  discardedWith,
  type InboxItem,
  inboxOf,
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

function refusedFollowUp(accepted?: string) {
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
              detail: "checklist_finding_linked",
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
