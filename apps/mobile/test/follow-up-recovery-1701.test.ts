import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { Json, Receipt, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  enteredRows,
  inboxCopy,
  notAppliedReason,
  notAppliedRowTitle,
  notAppliedTitle,
} from "../src/inbox/copy.ts";
import {
  discardedWith,
  type InboxItem,
  inboxOf,
  jobsToChoose,
  notAppliedChoices,
  recordedLines,
  reviewOf,
} from "../src/inbox/model.ts";
import { workOrdersOf } from "../src/work-orders/store.ts";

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
  db = nodeSqliteDriver(":memory:"),
) {
  const store = DeviceStore.open(db, () => true);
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

/** A job as Hum numbers it, whole enough for this phone's own list. */
const numbered = (
  record: string,
  code: string,
  more: Record<string, unknown>,
) =>
  work(record, code, {
    location_id: id(41),
    work_type: "corrective",
    urgency: "normal",
    priority: 3,
    target_from: at,
    finish_by: at,
    status_since: at,
    created_by: alex,
    lead_id: null,
    assignee_ids: [],
    ...more,
  });
const decided = "checklist_finding_decided";
const jobsFor = (store: DeviceStore, item: NotApplied) => {
  assert.ok(item.move?.choose, item.refusal.change.table);
  return jobsToChoose(
    store,
    workOrdersOf(
      store,
      site,
      { id: alex, name: "Alex", role: "Technician" },
      [],
    ).orders,
    item.move.choose,
  ).map((w) => w.code);
};
const applied = (change_id: string): Receipt => ({
  change_id,
  outcome: "applied",
  record_version: 1,
  field_versions: {},
  conflicts: [],
});

it("lets the person choose a job when a reason answered the step, on the follow-up and on each entry", () => {
  const { store } = refusedFollowUp(undefined, decided);
  assert.equal(
    notAppliedReason(job(store).refusal),
    "This step was marked as needing no action first.",
  );
  assert.deepEqual(notAppliedChoices(job(store).refusal), { correct: false });
  const [pump, motor] = [id(50), id(51)];
  const place = id(42);
  pull(
    store,
    numbered(inspection, "WO-1056", {
      asset_id: pump,
      location_id: place,
      version: 2,
    }),
    numbered(id(60), "WO-1060", { created_at: "2026-12-07T10:00:00.000Z" }),
    numbered(id(61), "WO-1061", { created_at: "2026-12-08T10:00:00.000Z" }),
    numbered(id(62), "WO-1062", { location_id: place, status: "complete" }),
    numbered(id(63), "WO-1063", { asset_id: pump }),
    numbered(id(64), "WO-1064", { asset_id: pump, status: "closed" }),
    numbered(id(65), "WO-1065", { asset_id: pump, status: "cancelled" }),
    numbered(id(66), "WO-1066", { asset_id: pump, deleted_at: at }),
  );
  store.create("work_order", site, { title: "Mine", location_id: place });
  const near = ["WO-1063", "WO-1062", "WO-1061", "WO-1060"];
  assert.equal(itemsOf(store).length, 4);
  for (const item of itemsOf(store)) {
    assert.deepEqual(item.move?.destinations, []);
    assert.deepEqual(jobsFor(store, item), near);
  }
  // On a route, the step is about its checkpoint's asset.
  pull(
    store,
    {
      table: "checklist_step",
      row: { id: step, site_id: site, checkpoint_id: id(70), version: 1 },
    } as unknown as SyncedRow,
    {
      table: "work_order_checkpoint",
      row: { id: id(70), site_id: site, asset_id: motor, version: 1 },
    } as unknown as SyncedRow,
    numbered(id(67), "WO-1067", { asset_id: motor }),
  );
  assert.equal(jobsFor(store, job(store))[0], "WO-1067");
  // One that ends, or leaves this phone, goes from the list.
  pull(store, numbered(id(67), "WO-1067", { status: "closed", version: 2 }));
  assert.ok(!jobsFor(store, job(store)).includes("WO-1067"));
});

it("offers no job a reason came after, nor one Hum refused to link, as the job it kept", () => {
  const { store } = refusedFollowUp(undefined, decided);
  pull(
    store,
    numbered(kept, "WO-1060", { follow_up_step_id: step, status: "cancelled" }),
  );
  assert.deepEqual(job(store).move?.destinations, []);
  assert.deepEqual(jobsFor(store, job(store)), []);
  const other = refusedFollowUp().store;
  pull(other, numbered(kept, "WO-1060", {}));
  const link = other.create("checklist_finding_response", site, {
    step_id: step,
    result_id: id(80),
    kind: "link",
    linked_work_order_id: kept,
  });
  other.applyReceipts([
    {
      change_id: link.change_id,
      outcome: "refused",
      reason: "invalid",
      detail: "checklist_finding_linked",
    },
  ]);
  assert.deepEqual(job(other).move?.destinations, []);
});

it("still offers the choice after Discard, a restart, lost access and an older build", () => {
  const dir = mkdtempSync(join(tmpdir(), "hum-recovery-"));
  const file = join(dir, "phone.sqlite");
  let db = nodeSqliteDriver(file);
  let { store } = refusedFollowUp(undefined, decided, db);
  const restart = () => {
    store.close();
    db = nodeSqliteDriver(file);
    store = DeviceStore.open(db, () => true);
  };
  const offered = (when: string, count: number) => {
    const items = itemsOf(store).filter((i) => i.move);
    assert.equal(items.length, count, when);
    for (const item of items)
      assert.deepEqual(jobsFor(store, item), ["WO-1061"], when);
  };
  const jobs = [
    numbered(inspection, "WO-1056", { version: 2 }),
    numbered(id(61), "WO-1061", {}),
  ];
  try {
    pull(store, ...jobs);
    offered("refused", 4);
    const order_id = job(store).refusal.change.record_id;
    // As 9aa1b92 wrote it.
    const own = {
      order_id,
      site_id: site,
      source_id: inspection,
      step_id: step,
      answer: "decided",
      accepted_id: null,
      moved: [],
    };
    db.run("UPDATE sync_meta SET value = ? WHERE key = ?", [
      JSON.stringify(own),
      `follow-up:${order_id}`,
    ]);
    restart();
    offered("kept by 9aa1b92", 4);
    // 7fae632 kept nothing for a reason: only the refusal, in the queue.
    db.run("DELETE FROM sync_meta WHERE key = ?", [`follow-up:${order_id}`]);
    restart();
    offered("refused under 7fae632", 4);
    store.applyPull({ sites: [], pages: [] });
    restart();
    assert.equal(store.recoveries()[0]?.entries.length, 4, "access lost");
    pull(store, ...jobs);
    offered("access back", 4);
    const discarded = job(store);
    assert.deepEqual(discardedWith(discarded), [discarded.id]);
    store.discard(discarded.id);
    hears(store, unanswered(store));
    restart();
    offered("discarded", 3);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("sends one entry to one job and the refused one to another, each once, and never says one has it all", () => {
  const { store } = refusedFollowUp(undefined, decided);
  pull(store, numbered(id(61), "WO-1061", {}), numbered(id(62), "WO-1062", {}));
  const hour = itemFor(store, "work_order_time");
  const ids = job(store).move?.entries.map((e) => e.change.change_id) ?? [];
  const press = (to: string, changes = ids) => store.moveEntries(changes, to);
  assert.equal(press(id(61)).length, 4);
  assert.deepEqual(press(id(61)), [], "pressed twice");
  assert.deepEqual(press(id(62)), [], "nor to another while on its way");
  const sent = unanswered(store);
  assert.deepEqual(
    sent.map((c) => c.record_id).sort(),
    [...new Set(sent.map((c) => c.record_id))].sort(),
  );
  const time = sent.find((c) => c.table === "work_order_time");
  assert.ok(time);
  assert.equal(time.made_at, hour.refusal.change.made_at);
  assert.equal(time.made_offline, true);
  assert.equal(time.fields.person_id, alex);
  store.applyReceipts(
    sent.map(({ change_id }) =>
      change_id === time.change_id
        ? {
            change_id,
            outcome: "refused",
            reason: "invalid",
            detail: "work_order_not_assigned",
          }
        : applied(change_id),
    ),
  );
  bytesIn(store, id(61));
  const left = job(store).move;
  assert.deepEqual(
    left?.entries.map((e) => e.change.record_id),
    [time.record_id],
  );
  assert.ok(left?.choose, "it can go to a different job");
  assert.equal(job(store).movedTo, undefined);
  press(id(62), [
    ...ids,
    ...(left?.entries.map((e) => e.change.change_id) ?? []),
  ]);
  const again = unanswered(store);
  assert.deepEqual(
    again.map((c) => [c.record_id, c.fields.work_order_id]),
    [[time.record_id, id(62)]],
    "what landed is not sent again",
  );
  hears(store, again);
  assert.equal(job(store).move, undefined);
  assert.equal(job(store).movedTo, undefined, "two jobs have it");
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

const job = (store: DeviceStore) => itemFor(store, "work_order");
const entriesOf = (store: DeviceStore) =>
  store.recoveries()[0]?.entries.map((e) => e.change) ?? [];
const unanswered = (store: DeviceStore) =>
  store.outbox().flatMap((e) => (e.receipt ? [] : [e.change]));
type Said = "applied" | "late" | "refused";
/** Hum answers these changes. */
const hears = (
  store: DeviceStore,
  changes: readonly { change_id: string }[],
  outcome: Said = "applied",
) =>
  store.applyReceipts(
    changes.map(
      ({ change_id }): Receipt =>
        outcome === "applied"
          ? {
              change_id,
              outcome,
              record_version: 1,
              field_versions: {},
              conflicts: [],
            }
          : outcome === "late"
            ? {
                change_id,
                outcome,
                review_id: id(90),
                record_version: 0,
                field_versions: {},
                conflicts: [],
              }
            : { change_id, outcome, reason: "not_a_member" },
    ),
  );
/** Hum holds every photo's bytes. */
const bytesIn = (store: DeviceStore, order = kept) => {
  for (const { data } of [
    ...store.mediaOn("work_order", order),
    ...store.records("comment").flatMap((c) => store.mediaOn("comment", c.id)),
  ])
    store.mediaAnswered(String(data.id), { received: 1, verified: true });
};
/** A refused follow-up whose kept job, and another, this phone holds. */
function movable() {
  const made = refusedFollowUp(kept);
  pull(
    made.store,
    work(kept, "WO-1060", { follow_up_step_id: step }),
    work(raisedAgain, "WO-1071", { follow_up_step_id: step }),
  );
  const move = (changes = entriesOf(made.store), to = kept) =>
    made.store.moveEntries(
      changes.map((c) => c.change_id),
      to,
    );
  return { ...made, move };
}

it("says where what was recorded went only once Hum has it all, and keeps Discard to the person", () => {
  const { store, order, move } = movable();
  const said = () => [job(store).movedTo, job(store).move?.entries.length];
  assert.deepEqual(said(), [undefined, 4]);
  move();
  assert.deepEqual(said(), [undefined, undefined], "only queued");
  for (const { change_id } of unanswered(store))
    store.markUploading([change_id]);
  assert.deepEqual(said(), [undefined, undefined], "sent, no reply");
  const sent = unanswered(store);
  hears(store, sent.slice(0, 2));
  assert.deepEqual(said(), [undefined, undefined], "some of it");
  hears(store, sent.slice(2));
  assert.deepEqual(said(), [undefined, undefined], "a photo still to send");
  bytesIn(store);
  assert.deepEqual(
    itemsOf(store).map((i) => [i.refusal.change.record_id, i.movedTo, i.move]),
    [[order, "WO-1060", undefined]],
  );
  assert.equal(
    inboxCopy.movedTo("WO-1060"),
    "What you recorded on it moved to WO-1060.",
  );
  assert.deepEqual(notAppliedChoices(job(store).refusal), { correct: false });
  // The person lost that job: it isn't named.
  pull(store, work(kept, "WO-1060", { deleted_at: at, version: 2 }));
  assert.equal(job(store).movedTo, undefined);
});

it("says nothing moved while an entry is refused, discarded or held for review", () => {
  for (const [name, outcome] of [
    ["refused", "refused"],
    ["held for review", "late"],
  ] as const) {
    const { store, move } = movable();
    move();
    const [first, ...rest] = unanswered(store);
    assert.ok(first);
    hears(store, rest);
    bytesIn(store);
    hears(store, [first], outcome);
    assert.equal(job(store).movedTo, undefined, name);
    if (outcome === "late") continue;
    // Refused there, it is offered again.
    assert.equal(job(store).move?.entries.length, 1);
    store.discard(first.change_id);
    assert.equal(job(store).movedTo, undefined, "discarded, not sent yet");
    hears(store, unanswered(store));
    assert.equal(job(store).move, undefined);
    assert.equal(job(store).movedTo, undefined, "then discarded");
  }
  // One thing moved and the rest was discarded without ever moving.
  const { store, move } = movable();
  const [time, ...others] = entriesOf(store);
  assert.ok(time);
  move([time]);
  hears(store, unanswered(store));
  for (const { change_id } of others) store.discard(change_id);
  hears(store, unanswered(store));
  assert.equal(job(store).move, undefined);
  assert.equal(job(store).movedTo, undefined, "not all of it moved");
});

it("counts an entry moved again after a refusal once Hum has it, and names no job for two", () => {
  const again = movable();
  again.move();
  const [first, ...rest] = unanswered(again.store);
  assert.ok(first);
  hears(again.store, rest);
  hears(again.store, [first], "refused");
  again.move();
  assert.equal(job(again.store).movedTo, undefined);
  hears(again.store, unanswered(again.store));
  bytesIn(again.store);
  assert.equal(job(again.store).movedTo, "WO-1060");

  const { store, move } = movable();
  const [time, ...others] = entriesOf(store);
  assert.ok(time);
  move([time], raisedAgain);
  hears(store, unanswered(store));
  move(others);
  hears(store, unanswered(store));
  bytesIn(store);
  assert.equal(job(store).move, undefined);
  assert.equal(job(store).movedTo, undefined);
});

it("reads what a build before this one kept as refused for other work, and guides by it", () => {
  const db = nodeSqliteDriver(":memory:");
  const { store, order } = refusedFollowUp(undefined, undefined, db);
  // As that build wrote it: no answer, and only what it moved.
  const old = {
    order_id: order,
    site_id: site,
    source_id: inspection,
    step_id: step,
    accepted_id: null,
    moved: [],
  };
  db.run("UPDATE sync_meta SET value = ? WHERE key = ?", [
    JSON.stringify(old),
    `follow-up:${order}`,
  ]);
  assert.equal(store.recoveries()[0]?.answer, "linked");
  for (const { move } of itemsOf(store)) {
    assert.ok(move);
    assert.deepEqual(move.destinations, []);
    assert.equal(move.choose, null);
  }
  // It didn't keep what Hum answered, so nothing says where that went.
  db.run("UPDATE sync_meta SET value = ? WHERE key = ?", [
    JSON.stringify({ ...old, moved: [id(80)] }),
    `follow-up:${order}`,
  ]);
  pull(store, work(kept, "WO-1060", { follow_up_step_id: step }));
  store.moveEntries(
    entriesOf(store).map((c) => c.change_id),
    kept,
  );
  hears(store, unanswered(store));
  bytesIn(store);
  assert.equal(job(store).movedTo, undefined);
});

// Moving what was recorded (#1701) and correcting a failed component (#1725)
// are two ways out of a refusal. Which one a row has goes by its table, so no
// row has both and neither needs to win.
it("gives a row one way out: what was recorded moves, a close-out's component is corrected", () => {
  const { store, order } = refusedFollowUp(kept);
  pull(
    store,
    numbered(kept, "WO-1060", { follow_up_step_id: step }),
    numbered(id(90), "WO-1090", {}),
  );
  const component = { kind: "asset", asset_id: id(91), text: "Seal jaw" };
  // Typed offline on the refused follow-up, and on a job Hum has.
  const closeOuts = [order, id(90)].map((job) =>
    store.create(
      "work_order_closeout",
      site,
      { component, note: "Split" },
      undefined,
      job,
    ),
  );
  const complete = store.command("work_order", order, {
    kind: "complete",
    from: "in_progress",
  });
  store.applyReceipts(
    [...closeOuts.map((c) => c.change_id), complete].map((change_id, i) => ({
      change_id,
      outcome: "refused",
      ...(i === 1
        ? { reason: "invalid", detail: "work_order_closeout_entry_invalid" }
        : { reason: "unknown_record" }),
    })),
  );
  const items = itemsOf(store);
  assert.deepEqual(
    items.map((i) => [
      i.refusal.change.table,
      i.move !== undefined,
      notAppliedChoices(i.refusal).correct,
      i.lines !== undefined && enteredRows(i.refusal) !== null,
    ]),
    [
      ["work_order", true, false, false],
      ["work_order_time", true, false, false],
      ["media", true, false, false],
      ["comment", true, false, false],
      // On a job Hum never had there is nothing to correct it on.
      ["work_order_closeout", false, false, false],
      ["work_order_closeout", false, true, false],
      ["work_order", false, false, false],
    ],
  );
  const reasonOf = (i: number) =>
    notAppliedReason((items[i] as NotApplied).refusal);
  assert.equal(reasonOf(0), "Another work order answered this step first.");
  assert.match(reasonOf(5), /Seal jaw/);
  // Each job's page opens its own row.
  const inbox = inboxOf(store, site, ["Technician"], new Map(), alex);
  assert.equal(
    reviewOf(store, inbox, "work_order", id(90))?.itemId,
    closeOuts[1]?.change_id,
  );
  assert.equal(
    reviewOf(store, inbox, "work_order", order)?.itemId,
    items[0]?.id,
  );
  // Moving the entries leaves both close-outs where they are.
  const move = items[0]?.move?.entries.map((e) => e.change.change_id) ?? [];
  assert.equal(store.moveEntries(move, kept).length, 4);
  assert.deepEqual(
    itemsOf(store).map((i) => i.refusal.change.table),
    ["work_order", "work_order_closeout", "work_order_closeout", "work_order"],
  );
});

it("keeps a comment and its photo here while the job isn't available, and moves the rest", () => {
  const { store, comment, move } = movable();
  store.refuseRecord(site, "work_order", kept);
  const asked = entriesOf(store);
  const sent = move(asked);
  const left = store
    .notApplied()
    .filter(({ change }) =>
      [change.record_id, change.fields.comment_id].includes(comment),
    );
  assert.equal(left.length, 2);
  assert.equal(sent.length, asked.length - 2);
  store.confirmRecord(site, "work_order", kept);
  assert.equal(move(left.map((r) => r.change)).length, 2);
});
