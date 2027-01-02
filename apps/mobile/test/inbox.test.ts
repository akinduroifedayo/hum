import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  conflictFieldLabel,
  movementMoney,
  UNDO_MS,
  wasNowOf,
} from "@hum/session";
import type { Receipt, RefusalReason, ServerRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { comparisonOf as webComparisonOf } from "../../web/src/review-model.ts";
import { formLook } from "../src/auth/look.ts";
import {
  deviceLabel,
  enteredRows,
  inboxCopy,
  notAppliedReason,
  notAppliedTitle,
  reviewTitle,
} from "../src/inbox/copy.ts";
import {
  acceptEffectOf,
  acceptsAsNote,
  clashesOf,
  comparisonOf,
  decisionEffect,
  decisionFields,
  discardedWith,
  inboxOf,
  lateOf,
  lateShownAt,
  madeAt,
  mayUndo,
  notAppliedChoices,
  type RecentChoices,
  recordedLines,
  rememberChoice,
  reviewOf,
  settleFields,
  shownAt,
} from "../src/inbox/model.ts";
import { mount } from "./render-bar.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const PUMP = "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
const CONFLICT = "c0ffee00-1111-4222-8333-444455556666";
const ME = "11111111-2222-4333-8444-555555555555";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function openStore(): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-inbox-"));
  dirs.push(dir);
  return DeviceStore.open(nodeSqliteDriver(path.join(dir, "phone.sqlite")));
}

const location: ServerRow = {
  id: PUMP,
  site_id: SITE,
  code: "LOC-0001",
  name: "Pump Room East",
  parent_id: null,
  deleted_at: null,
  version: 3,
  field_versions: { name: 3 },
};

function conflict(detail: boolean, status = "open"): ServerRow {
  const marker = {
    id: CONFLICT,
    site_id: SITE,
    table_name: "location",
    record_id: PUMP,
    field: "name",
    status,
    version: 1,
    field_versions: {},
    detail,
  };
  return detail
    ? {
        ...marker,
        base_value: "Pump Room",
        server_value: "Pump Room East",
        client_value: "Pump Room West",
        base_field_version: 0,
        server_field_version: 3,
        client_person_id: ME,
        client_device_id: "phone-1",
        client_name: "Pia Planner",
        client_device: "phone",
        client_made_at: "2026-12-04T09:52:00.000Z",
        client_made_offline: true,
        client_received_at: "2026-12-04T10:20:00.000Z",
        created_at: "2026-12-04T10:20:00.000Z",
        server_steps: [],
        resolution: status === "resolved" ? "server" : null,
        resolved_value: status === "resolved" ? "Pump Room East" : null,
        resolved_name: status === "resolved" ? "Sam Supervisor" : null,
      }
    : marker;
}

function storeWith(rows: Array<[string, ServerRow]>): DeviceStore {
  const store = openStore();
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c1",
        rows: rows.map(([table, row]) => ({ table, row })),
        more: false,
      },
    ],
  });
  return store;
}

describe("the phone's Conflict Inbox (#76)", () => {
  it("names the work order a close-out's clash is on, settled or not, and lists none for one this phone doesn't hold (#1725)", () => {
    const job = {
      ...location,
      name: null,
      code: "WO-0022",
      title: "Seal leaking",
    };
    const closeOut = {
      id: PUMP,
      site_id: SITE,
      deleted_at: null,
      version: 4,
      cause: { key: "wear", text: "Wear" },
      field_versions: { cause: 2 },
    };
    const clash = {
      ...conflict(true),
      table_name: "work_order_closeout",
      field: "cause",
    };
    const store = storeWith([
      ["work_order", job],
      ["work_order_closeout", closeOut],
      ["sync_conflict", clash],
    ]);
    const owner = {
      table: "work_order",
      id: PUMP,
      code: "WO-0022",
      name: "Seal leaking",
    };
    const inbox = inboxOf(store, SITE, ["Technician"]);
    const [item] = inbox.items;
    assert.ok(item?.kind === "clash");
    assert.deepEqual(item.record, owner);
    // What it settles is still the close-out's own value.
    assert.deepEqual(item.now, { value: closeOut.cause, version: 2 });
    assert.equal(reviewOf(store, inbox, "work_order", PUMP)?.itemId, CONFLICT);
    for (const reason of ["settled_first", "not_allowed"] as const) {
      const at = storeWith([
        ["work_order", job],
        ["work_order_closeout", closeOut],
        ["sync_conflict", clash],
      ]);
      const id = at.command(
        "sync_conflict",
        CONFLICT,
        settleFields(item, "device"),
      );
      at.applyReceipts([{ change_id: id, outcome: "refused", reason }]);
      const refused = inboxOf(at, SITE, ["Technician"]).items.find(
        (i) => i.kind !== "clash",
      );
      assert.deepEqual(refused?.record, owner, reason);
    }

    const without = storeWith([
      ["work_order_closeout", closeOut],
      ["sync_conflict", clash],
    ]);
    const none = inboxOf(without, SITE, ["Technician"]);
    assert.deepEqual(none.items, []);
    assert.equal(none.needsReview, 0);
  });

  it("lists a clash the person may see, and nothing for a Viewer", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(true)],
    ]);
    const inbox = inboxOf(store, SITE, ["Planner"]);
    assert.equal(inbox.needsReview, 1);
    const [item] = inbox.items;
    assert.equal(item?.kind, "clash");
    assert.ok(item?.kind === "clash");
    assert.deepEqual(item.now, { value: "Pump Room East", version: 3 });
    assert.deepEqual(settleFields(item, "device"), {
      kind: "settle",
      keep: "device",
      seen: 3,
    });
    assert.deepEqual(inboxOf(store, SITE, ["Viewer"]).items, []);
    assert.equal(deviceLabel(item.conflict, "phone-1"), "On this phone");
    assert.equal(
      deviceLabel(item.conflict, "phone-2"),
      "On Pia Planner’s phone",
    );
  });

  it("shows a marker it can't see the values of on the record, with no Inbox item", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(false)],
    ]);
    const inbox = inboxOf(store, SITE, ["Storekeeper"]);
    assert.deepEqual(inbox.items, []);
    assert.deepEqual(reviewOf(store, inbox, "location", PUMP), {
      fields: ["name"],
      itemId: null,
    });
    assert.equal(reviewTitle("location", ["name"]), "Name needs review");
  });

  it("marks a choice saved on the phone as chosen, with Undo until it sends", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(true)],
    ]);
    const id = store.command("sync_conflict", CONFLICT, {
      kind: "settle",
      keep: "device",
      seen: 3,
    });
    const inbox = inboxOf(store, SITE, ["Planner"]);
    const [item] = inbox.items;
    assert.ok(item?.kind === "clash" && item.choice);
    assert.equal(item.choice.change_id, id);
    assert.equal(inbox.needsReview, 0);
    assert.equal(
      mayUndo(item.choice, Date.now() + 60_000),
      true,
      "offline: until it sends",
    );
    assert.equal(store.recordSyncState("location", PUMP), "synced");
    assert.equal(store.withdraw(id), true);
    assert.equal(inboxOf(store, SITE, ["Planner"]).needsReview, 1);
    assert.equal(store.recordSyncState("location", PUMP), "needs_review");
  });

  it("keeps Undo on this phone's choice after Hum settles it, for the Undo time only", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(true)],
    ]);
    const id = store.command("sync_conflict", CONFLICT, {
      kind: "settle",
      keep: "device",
      seen: 3,
    });
    const madeAt = Date.now();
    const recent: RecentChoices = new Map();
    rememberChoice(recent, id, madeAt);
    store.queueSaved();
    store.markUploading([id]);
    store.applyReceipts([
      {
        change_id: id,
        outcome: "applied",
        record_version: 2,
        field_versions: {},
        conflicts: [],
      },
    ]);
    const settledBy = (changeId: string): ServerRow => ({
      ...conflict(true, "resolved"),
      version: 2,
      resolution: "device",
      resolved_value: "Pump Room West",
      resolved_at: new Date(madeAt).toISOString(),
      resolved_change_id: changeId,
    });
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c2",
          rows: [{ table: "sync_conflict", row: settledBy(id) }],
          more: false,
        },
      ],
    });
    assert.deepEqual(store.outbox(), [], "the pull drops the accepted choice");

    const inbox = inboxOf(store, SITE, ["Planner"], recent);
    const [item] = inbox.items;
    assert.ok(item?.kind === "clash" && item.choice);
    assert.equal(item.choice.change_id, id);
    assert.equal(item.choice.keep, "device");
    assert.equal(inbox.needsReview, 0);
    assert.equal(mayUndo(item.choice, madeAt + UNDO_MS - 1), true);
    assert.equal(shownAt(item, madeAt + UNDO_MS - 1), true);
    assert.equal(shownAt(item, madeAt + UNDO_MS), false, "gone when Undo ends");

    assert.deepEqual(
      inboxOf(store, SITE, ["Planner"]).items,
      [],
      "another phone, or one that never made the choice, shows nothing",
    );
    assert.deepEqual(inboxOf(store, SITE, ["Viewer"], recent).items, []);
    const elsewhere = storeWith([
      ["location", location],
      ["sync_conflict", settledBy("a-choice-made-elsewhere")],
    ]);
    assert.deepEqual(
      inboxOf(elsewhere, SITE, ["Planner"], recent).items,
      [],
      "someone else's choice has no Undo here",
    );

    store.command("sync_conflict", CONFLICT, { kind: "undo", change_id: id });
    const reopened = inboxOf(store, SITE, ["Planner"], recent);
    assert.equal(reopened.needsReview, 1, "Undo opens it again at once");
    assert.ok(reopened.items[0]?.kind === "clash");
    assert.equal(reopened.items[0].choice, null);

    rememberChoice(recent, "a-later-choice", madeAt + UNDO_MS);
    assert.deepEqual([...recent.keys()], ["a-later-choice"]);
  });

  it("shows a choice Hum sent to review as late as not chosen, and the late entry naming the value picked (#240)", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(true)],
    ]);
    const id = store.command("sync_conflict", CONFLICT, {
      kind: "settle",
      keep: "device",
      seen: 3,
    });
    store.queueSaved();
    store.markUploading([id]);
    const REVIEW = "facade00-1111-4222-8333-444455556666";
    store.applyReceipts([
      {
        change_id: id,
        outcome: "late",
        review_id: REVIEW,
        record_version: 1,
        field_versions: {},
        conflicts: [],
      },
    ]);
    const waiting = inboxOf(store, SITE, ["Planner"], new Map(), ME);
    assert.equal(waiting.needsReview, 1, "the clash still needs review");
    assert.ok(waiting.items[0]?.kind === "clash");
    assert.equal(waiting.items[0].choice, null, "never shown as settled");

    const late: ServerRow = {
      id: REVIEW,
      site_id: SITE,
      table_name: "location",
      record_id: PUMP,
      field: null,
      route: "review_queue",
      status: "open",
      version: 1,
      field_versions: {},
      detail: true,
      late_reason: "access_ended",
      late_at: "2026-12-04T09:30:00.000Z",
      late_was: { name: "Pump Room East" },
      late_choice: { field: "name", keep: "device", value: "Pump Room West" },
      entry_op: "command",
      entry_fields: { kind: "settle", keep: "device", seen: 3 },
      change_id: id,
      client_person_id: ME,
      client_name: "Pia Planner",
      client_made_at: "2026-12-04T09:00:00.000Z",
      client_made_offline: true,
      client_received_at: "2026-12-04T10:00:00.000Z",
      resolution: null,
    };
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c2",
          rows: [{ table: "sync_conflict", row: late }],
          more: false,
        },
      ],
    });
    assert.deepEqual(store.outbox(), [], "the pulled entry drops the choice");
    const own = inboxOf(store, SITE, ["Planner"], new Map(), ME);
    assert.equal(own.sent[0]?.entry.op, "choice");
    assert.deepEqual(own.sent[0]?.entry.fields, { name: "Pump Room West" });
    const reviewer = inboxOf(store, SITE, ["Supervisor"], new Map(), "someone");
    assert.equal(reviewer.review.length, 1);
    assert.deepEqual(reviewer.review[0]?.entry.choice, {
      field: "name",
      keep: "device",
    });
    assert.equal(reviewer.review[0]?.now?.fields?.name, "Pump Room East");
    assert.equal(
      reviewer.items.filter((i) => i.kind === "clash").length,
      1,
      "the clash and the late entry stay separate",
    );
  });

  it("keeps a choice someone settled first as a neutral item until OK", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(true, "resolved")],
    ]);
    const id = store.command("sync_conflict", CONFLICT, {
      kind: "settle",
      keep: "device",
      seen: 3,
    });
    store.queueSaved();
    store.markUploading([id]);
    const refused: Receipt = {
      change_id: id,
      outcome: "refused",
      reason: "settled_first",
    };
    store.applyReceipts([refused]);
    const inbox = inboxOf(store, SITE, ["Planner"]);
    assert.equal(inbox.items[0]?.kind, "settled_first");
    assert.equal(inbox.needsReview, 0, "nothing left to choose");
    store.discard(id);
    assert.deepEqual(inboxOf(store, SITE, ["Planner"]).items, []);
  });

  it("tells a reviewer that the record a late entry was for is gone", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(true)],
    ]);
    const id = store.command("sync_conflict", CONFLICT, {
      kind: "accept",
      seen: 3,
    });
    store.queueSaved();
    store.markUploading([id]);
    store.applyReceipts([
      { change_id: id, outcome: "refused", reason: "unknown_record" },
    ]);
    const [refusal] = store.notApplied();
    assert.ok(refusal);
    assert.equal(
      notAppliedReason(refusal),
      "This record is no longer available at this site.",
    );
  });

  it("says the asset is gone when a state change reached Hum too late", () => {
    const store = storeWith([["asset", { ...location, state: "in_service" }]]);
    const id = store.command("asset", PUMP, {
      kind: "state",
      from: "in_service",
      to: "out_of_service",
      reason: null,
    });
    store.queueSaved();
    store.markUploading([id]);
    store.applyReceipts([
      { change_id: id, outcome: "refused", reason: "unknown_record" },
    ]);
    const [refusal] = store.notApplied();
    assert.ok(refusal);
    assert.equal(
      notAppliedReason(refusal),
      "This asset is no longer available at this site.",
    );
  });

  it("renders the unavailable queued move with Discard and no resend", () => {
    const store = storeWith([["asset", { ...location, state: "in_service" }]]);
    const id = store.command("asset", PUMP, {
      kind: "move",
      from: { location_id: SITE, parent_id: null },
      to: { location_id: CONFLICT, parent_id: null },
    });
    store.queueSaved();
    store.beginSession("old-install");
    store.beginSession("restored-install");
    store.applyPull({
      sites: [SITE],
      pages: [{ site_id: SITE, cursor: "restored", rows: [], more: false }],
    });
    store.markUploading([id]);
    store.applyReceipts([
      { change_id: id, outcome: "refused", reason: "unknown_record" },
    ]);
    const item = inboxOf(store, SITE, ["Planner"]).items[0];
    assert.equal(item?.kind, "not_applied");
    const sheet = mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 375,
        sync: { kind: "synced", ago: "just-now" },
      },
      "inbox/InboxTab.tsx",
      "NotAppliedSheet",
      {
        copy: inboxCopy,
        conflictFieldLabel,
        enteredRows,
        discardedWith,
        recordedLines,
        formLook,
        notAppliedChoices,
        notAppliedReason,
        notAppliedTitle,
        useSentDraft: () => ({ changed: false }),
        useFormChanged: () => {},
      },
      [
        "asset-types/ui.tsx",
        "auth/ui.tsx",
        "work-orders/blocks.tsx",
        "inbox/ItemButton.tsx",
        "locations/LocationRow.tsx",
      ],
    );
    const discarded: string[] = [];
    const drawn = sheet
      .show(() => ({
        item,
        discardOnly: false,
        show: JSON.stringify,
        actions: { discard: (change: string) => discarded.push(change) },
        onDone: () => {},
      }))
      .at(-1);
    assert.ok(drawn);
    assert.ok(
      drawn.parts.some(
        ({ props }) =>
          props.children === "This asset is no longer available at this site.",
      ),
    );
    const buttons = drawn.parts.filter(
      ({ type }) => typeof type === "function" && type.name === "ItemButton",
    );
    assert.deepEqual(
      buttons.map(({ props }) => props.label),
      [inboxCopy.discard],
    );
    const discard = buttons[0]?.props.onPress;
    assert.equal(typeof discard, "function");
    (discard as () => void)();
    assert.deepEqual(discarded, [id]);

    // The person sees the job Hum kept and chooses it (#1701).
    const moved: unknown[] = [];
    const withMove = sheet
      .show(() => ({
        item: {
          ...item,
          move: {
            entries: [item.refusal],
            destinations: [
              {
                id: "kept",
                name: "Refit guard",
                code: "WO-1060",
                locked: null,
              },
            ],
          },
        },
        discardOnly: false,
        show: String,
        actions: { move: (...to: unknown[]) => moved.push(to) },
        onDone: () => {},
      }))
      .at(-1);
    const [move, last] = (withMove?.parts ?? []).filter(
      ({ type }) => typeof type === "function" && type.name === "ItemButton",
    );
    assert.deepEqual(
      [move?.props.label, last?.props.label],
      ["Move to WO-1060", inboxCopy.discard],
    );
    assert.ok(move);
    (move.props.onPress as () => void)();
    assert.deepEqual(moved, [[[id], "kept"]]);
    sheet.unmount();
  });

  it("offers Correct and resend only for a value that wasn't valid", () => {
    const store = storeWith([["location", location]]);
    const id = store.update("location", PUMP, { name: "x".repeat(201) });
    store.queueSaved();
    store.markUploading([id]);
    store.applyReceipts([
      { change_id: id, outcome: "refused", reason: "invalid" },
    ]);
    const [item] = inboxOf(store, SITE, ["Planner"]).items;
    assert.ok(item?.kind === "not_applied");
    assert.deepEqual(notAppliedChoices(item.refusal), {
      correct: true,
      fields: ["name"],
    });
    assert.equal(
      notAppliedTitle(item.refusal),
      "Your change to name wasn’t applied",
    );
    assert.equal(
      notAppliedReason(item.refusal),
      "Hum couldn’t save this change as it was entered.",
    );
    assert.deepEqual(
      notAppliedChoices({ ...item.refusal, reason: "not_allowed" }),
      { correct: false },
    );
  });

  it("shows an offline time honestly, never later than Hum received it", () => {
    assert.deepEqual(madeAt("2026-12-04T09:52:00Z", "2026-12-04T10:20:00Z"), {
      at: "2026-12-04T09:52:00Z",
      clockAhead: false,
    });
    assert.deepEqual(madeAt("2026-12-04T11:00:00Z", "2026-12-04T10:20:00Z"), {
      at: "2026-12-04T10:20:00Z",
      clockAhead: true,
    });
  });
});

describe("a Viewer's own not applied changes on the phone (#259)", () => {
  function refuse(store: DeviceStore, id: string, reason: RefusalReason) {
    store.queueSaved();
    store.markUploading([id]);
    store.applyReceipts([{ change_id: id, outcome: "refused", reason }]);
  }

  it("lists only their own not applied changes, each with Discard only", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(false)],
    ]);
    const rename = store.update("location", PUMP, { name: "Pump Room West" });
    refuse(store, rename, "not_allowed");
    const tooLong = store.update("location", PUMP, { name: "x".repeat(201) });
    refuse(store, tooLong, "invalid");
    const choice = store.command("sync_conflict", CONFLICT, {
      kind: "settle",
      keep: "device",
      seen: 3,
    });
    refuse(store, choice, "settled_first");

    const inbox = inboxOf(store, SITE, ["Viewer"], new Map(), ME);
    assert.equal(inbox.discardOnly, true);
    assert.deepEqual(
      inbox.items.map((i) => [i.kind, i.id]),
      [
        ["not_applied", rename],
        ["not_applied", tooLong],
      ],
    );
    assert.equal(inbox.needsReview, 2);
    assert.deepEqual(inbox.review, []);
    assert.deepEqual(inbox.sent, []);
    const invalid = inbox.items[1];
    assert.ok(invalid?.kind === "not_applied");
    assert.deepEqual(notAppliedChoices(invalid.refusal, false), {
      correct: false,
    });
    assert.deepEqual(reviewOf(store, inbox, "location", PUMP), {
      fields: ["name"],
      itemId: rename,
    });
    assert.equal(inboxOf(store, SITE, ["Planner"]).discardOnly, false);
  });

  it("opens no item on someone else's clash, and empties once discarded", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(false)],
    ]);
    assert.deepEqual(
      reviewOf(store, inboxOf(store, SITE, ["Viewer"]), "location", PUMP),
      { fields: ["name"], itemId: null },
    );
    const rename = store.update("location", PUMP, { name: "Pump Room West" });
    refuse(store, rename, "not_allowed");
    assert.equal(inboxOf(store, SITE, ["Viewer"]).items.length, 1);
    store.discard(rename);
    const after = inboxOf(store, SITE, ["Viewer"]);
    assert.deepEqual(after.items, []);
    assert.equal(after.needsReview, 0);
  });

  it("gives a Requester no Inbox and no count, even with refused changes (Settings rule 14)", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(false)],
    ]);
    const rename = store.update("location", PUMP, { name: "Pump Room West" });
    refuse(store, rename, "not_allowed");
    const tooLong = store.update("location", PUMP, { name: "x".repeat(201) });
    refuse(store, tooLong, "invalid");

    const requester = inboxOf(store, SITE, ["Requester"], new Map(), ME);
    assert.deepEqual(requester, {
      items: [],
      needsReview: 0,
      review: [],
      sent: [],
      discardOnly: false,
    });
    assert.equal(
      reviewOf(store, requester, "location", PUMP)?.itemId ?? null,
      null,
    );
    // The changes stay held on the phone for the request page to show.
    assert.equal(store.notApplied().length, 2);
    // A Viewer in the same state keeps the discard-only Inbox (#259).
    const viewer = inboxOf(store, SITE, ["Viewer"], new Map(), ME);
    assert.equal(viewer.discardOnly, true);
    assert.equal(viewer.needsReview, 2);
    // Holding Viewer as well keeps it.
    assert.equal(
      inboxOf(store, SITE, ["Requester", "Viewer"], new Map(), ME).needsReview,
      2,
    );
  });
});

describe("a record's field marks on the phone (#235)", () => {
  const OTHER = "c0ffee00-9999-4222-8333-444455556666";
  const SHED = "0d1e2f3a-4b5c-4d6e-8f70-000000000001";

  it("marks each open clash on its own record and links only what the person may choose on", () => {
    const store = storeWith([
      ["location", location],
      ["location", { ...location, id: SHED, code: "LOC-0002", name: "Shed" }],
      ["sync_conflict", conflict(true)],
      [
        "sync_conflict",
        { ...conflict(false), id: OTHER, record_id: SHED, field: "parent_id" },
      ],
    ]);
    const inbox = inboxOf(store, SITE, ["Planner"]);
    assert.deepEqual(clashesOf(store, inbox, "location", PUMP), [
      {
        conflictId: CONFLICT,
        field: "name",
        createdAt: "2026-12-04T10:20:00.000Z",
        inboxItemId: CONFLICT,
      },
    ]);
    assert.deepEqual(clashesOf(store, inbox, "location", SHED), [
      {
        conflictId: OTHER,
        field: "parent_id",
        createdAt: null,
        inboxItemId: null,
      },
    ]);
    const viewer = inboxOf(store, SITE, ["Viewer"]);
    assert.equal(
      clashesOf(store, viewer, "location", PUMP)[0]?.inboxItemId,
      null,
    );
  });

  it("gives a settled clash no mark", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(true, "resolved")],
    ]);
    const inbox = inboxOf(store, SITE, ["Planner"]);
    assert.deepEqual(clashesOf(store, inbox, "location", PUMP), []);
  });

  it("drops the Inbox link once this phone has a choice waiting", () => {
    const store = storeWith([
      ["location", location],
      ["sync_conflict", conflict(true)],
    ]);
    store.command("sync_conflict", CONFLICT, {
      kind: "settle",
      keep: "device",
      seen: 3,
    });
    const inbox = inboxOf(store, SITE, ["Planner"]);
    assert.equal(
      clashesOf(store, inbox, "location", PUMP)[0]?.inboxItemId,
      null,
    );
  });
});

describe("late entries on the phone (#77)", () => {
  const LATE = "d00dfeed-2222-4333-8444-555566667777";
  const asset: ServerRow = {
    id: PUMP,
    site_id: SITE,
    code: "AST-0001",
    name: "Brine pump",
    state: "retired",
    deleted_at: null,
    version: 5,
    field_versions: { name: 1 },
  };
  function entry(
    detail: boolean,
    over: Record<string, unknown> = {},
  ): ServerRow {
    const marker = {
      id: LATE,
      site_id: SITE,
      table_name: "asset",
      record_id: PUMP,
      field: null,
      route: "review_queue",
      status: "open",
      version: 1,
      field_versions: {},
      detail,
    };
    return (
      detail
        ? {
            ...marker,
            late_reason: "retired",
            late_at: "2026-12-04T09:30:00.000Z",
            late_was: { make: null },
            entry_op: "update",
            entry_fields: { make: "Pia make" },
            change_id: "late-change",
            client_person_id: ME,
            client_name: "Pia Planner",
            client_made_at: "2026-12-04T09:00:00.000Z",
            client_made_offline: true,
            client_received_at: "2026-12-04T10:00:00.000Z",
            resolution: null,
            ...over,
          }
        : marker
    ) as ServerRow;
  }

  it("puts an open late entry in a reviewer's review queue, never among the clashes, and decides it over the version held", () => {
    const store = storeWith([
      ["asset", asset],
      ["sync_conflict", entry(true)],
    ]);
    const inbox = inboxOf(store, SITE, ["Supervisor"], new Map(), "someone");
    assert.deepEqual(inbox.items, [], "not a clash");
    assert.equal(inbox.review.length, 1);
    assert.equal(inbox.sent.length, 0);
    assert.equal(inbox.needsReview, 1);
    const [item] = inbox.review;
    assert.ok(item);
    assert.deepEqual(item.now, { state: "retired", version: 5, fields: asset });
    assert.equal(acceptsAsNote(item), true);
    assert.deepEqual(decisionFields(item, { kind: "accept" }), {
      kind: "accept",
      seen: 5,
    });
    assert.deepEqual(reviewOf(store, inbox, "asset", PUMP), null);
    assert.deepEqual(lateOf(store, inbox, "asset", PUMP), {
      open: 1,
      itemId: LATE,
      rejected: null,
      cards: [
        {
          id: LATE,
          why: "retired",
          name: "Pia Planner",
          made: { at: "2026-12-04T09:00:00.000Z", clockAhead: false },
          received: "2026-12-04T10:00:00.000Z",
          rows: [{ field: "Make", was: null, now: "Pia make" }],
        },
      ],
      held: 0,
    });
    store.command(
      "sync_conflict",
      LATE,
      decisionFields(item, { kind: "reject", reason: " Scrapped " }),
    );
    const decided = inboxOf(store, SITE, ["Supervisor"], new Map(), "someone");
    assert.equal(decided.review[0]?.decision?.kind, "reject");
    assert.equal(decided.needsReview, 0);
    assert.equal(lateOf(store, decided, "asset", PUMP)?.itemId, null);
  });

  it("shows a held count's cost variance only when Hum sent it (#1121)", () => {
    const rowsOf = (over: Record<string, unknown>) => {
      const store = storeWith([
        [
          "sync_conflict",
          entry(true, {
            table_name: "part_bin_count",
            late_reason: "count_discrepancy",
            late_was: { expected_quantity: "10.000" },
            entry_op: "create",
            entry_fields: {
              quantity: "8.000",
              proposed_adjustment: "-2.000",
              reason: "Two seals missing",
            },
            ...over,
          }),
        ],
      ]);
      const item = inboxOf(store, SITE, ["Supervisor"], new Map(), "someone")
        .review[0];
      assert.ok(item);
      return wasNowOf(item.entry).filter(
        ({ field }) => field === "Cost variance",
      );
    };
    assert.deepEqual(
      rowsOf({ cost_variance: { amount: "16.0000", currency: "USD" } }),
      [{ field: "Cost variance", was: null, now: movementMoney("USD", 16) }],
    );
    assert.deepEqual(rowsOf({}), []);
  });

  it("shows its author the entry in Sent for review with the rejection's reason, and others only the record's marker", () => {
    const rejected = storeWith([
      ["asset", asset],
      [
        "sync_conflict",
        entry(true, {
          status: "resolved",
          resolution: "rejected",
          reject_reason: "That pump was scrapped",
          resolved_name: "Sam Supervisor",
          resolved_at: "2026-12-04T11:00:00.000Z",
        }),
      ],
    ]);
    const now = Date.parse("2026-12-05T11:00:00.000Z");
    const own = inboxOf(rejected, SITE, ["Planner"], new Map(), ME, now);
    assert.equal(own.review.length, 0);
    assert.equal(own.sent[0]?.entry.reject_reason, "That pump was scrapped");
    assert.deepEqual(lateOf(rejected, own, "asset", PUMP), {
      open: 0,
      itemId: null,
      rejected: "That pump was scrapped",
      cards: [],
      held: 0,
    });
    assert.equal(
      inboxOf(rejected, SITE, ["Planner"], new Map(), ME, now + 8 * 864e5).sent
        .length,
      0,
      "a decided entry leaves Sent for review after a week",
    );
    const marker = storeWith([
      ["asset", asset],
      ["sync_conflict", entry(false)],
    ]);
    const other = inboxOf(marker, SITE, ["Technician"], new Map(), "someone");
    assert.deepEqual([other.review, other.sent, other.items], [[], [], []]);
    assert.equal(lateOf(marker, other, "asset", PUMP)?.open, 1);
  });

  it("#1109 links a late return's marker and review detail to its work order", () => {
    const movement = { ...location, id: CONFLICT, work_order_id: PUMP };
    for (const detail of [false, true]) {
      const late = {
        ...entry(detail, {
          entry_op: "create",
          late_reason: "closed",
          entry_fields: {
            issue_id: LATE,
            quantity: 1,
            part_bin_id: CONFLICT,
            work_order_id: PUMP,
          },
        }),
        table_name: "part_movement",
        record_id: movement.id,
      };
      const store = storeWith([
        ["part_movement", movement],
        ["sync_conflict", late],
      ]);
      const reviewer = inboxOf(
        store,
        SITE,
        ["Supervisor"],
        new Map(),
        "someone",
      );
      const shown = lateOf(store, reviewer, "work_order", PUMP);
      assert.equal(shown?.open, 1);
      assert.equal(shown.itemId, detail ? LATE : null);
      assert.deepEqual(
        shown.cards.flatMap((card) => card.rows),
        detail ? [{ field: "Returned", was: null, now: 1 }] : [],
      );
      const item = reviewer.review[0];
      if (detail) {
        assert.ok(item);
        assert.equal(
          acceptEffectOf({ ...item, now: { ...item.now, state: "closed" } }),
          "reopen_then_apply",
        );
        assert.equal(
          acceptEffectOf({
            ...item,
            now: { ...item.now, state: "closed", assetRetired: true },
          }),
          "attach",
        );
        assert.equal(
          acceptEffectOf({ ...item, now: { ...item.now, state: "cancelled" } }),
          "attach",
        );
        assert.equal(
          acceptEffectOf({ ...item, now: { ...item.now, state: "complete" } }),
          "apply",
        );
      }
    }
  });

  it("shows a work order its late time with the reason, and Retired wins over Closed (#177, #153)", () => {
    const ORDER = "7e2f4a1c-3d4e-4f5a-8b9c-0d1e2f3a4b5c";
    const time = entry(true, {
      table_name: "work_order_time",
      record_id: "8e2f4a1c-3d4e-4f5a-8b9c-0d1e2f3a4b5c",
      entry_op: "create",
      late_was: null,
      entry_fields: {
        work_order_id: ORDER,
        person_id: ME,
        kind: "manual",
        started_at: "2026-12-04T08:00:00.000Z",
        ended_at: "2026-12-04T08:30:00.000Z",
      },
      // The phone's clock ran ahead of Hum's.
      client_made_at: "2026-12-04T10:20:00.000Z",
    });
    const store = storeWith([["sync_conflict", time]]);
    const own = inboxOf(store, SITE, ["Technician"], new Map(), ME);
    const late = lateOf(store, own, "work_order", ORDER);
    assert.equal(late?.open, 1);
    assert.deepEqual(late?.cards, [
      {
        id: LATE,
        why: "retired",
        name: "Pia Planner",
        made: { at: "2026-12-04T10:00:00.000Z", clockAhead: true },
        received: "2026-12-04T10:00:00.000Z",
        rows: [{ field: "Time worked", was: null, now: "30 min added" }],
      },
    ]);
    assert.equal(lateOf(store, own, "work_order", PUMP), null);
    const reviewer = inboxOf(store, SITE, ["Supervisor"], new Map(), "someone");
    const [item] = reviewer.review;
    assert.ok(item);
    assert.equal(
      acceptEffectOf({ ...item, now: { ...item.now, state: "closed" } }),
      "attach",
    );
  });

  it("collapses a decision with its Undo: withdrawn while it waits to send, then 10 seconds once sent, and opens the entry again on undo (#77)", () => {
    const store = storeWith([
      ["asset", asset],
      ["sync_conflict", entry(true)],
    ]);
    const [open] = inboxOf(store, SITE, ["Supervisor"]).review;
    assert.ok(open);
    const changeId = store.command(
      "sync_conflict",
      LATE,
      decisionFields(open, { kind: "reject", reason: "Scrapped" }),
    );
    const queued = inboxOf(store, SITE, ["Supervisor"]);
    const decided = queued.review[0];
    assert.ok(decided?.decision);
    assert.equal(decided.decision.state, "saved_on_device");
    assert.deepEqual(decisionEffect(decided, decided.decision), {
      kind: "reject",
      reason: "Scrapped",
    });
    assert.equal(
      mayUndo(decided.decision, Date.now() + 60_000),
      true,
      "a decision waiting to send can be undone until it does",
    );
    assert.equal(queued.needsReview, 0);
    assert.equal(store.withdraw(changeId), true);
    const withdrawn = inboxOf(store, SITE, ["Supervisor"]);
    assert.equal(withdrawn.review[0]?.decision, null);
    assert.equal(withdrawn.needsReview, 1);

    const sentAt = Date.parse("2026-12-04T12:00:00.000Z");
    const recent: RecentChoices = new Map();
    rememberChoice(recent, "decision-1", sentAt);
    const pending = storeWith([
      ["asset", { ...asset, state: "in_storage" }],
      [
        "sync_conflict",
        entry(true, {
          status: "resolved",
          resolution: "accepted",
          resolved_by: "sam",
          resolved_change_id: "decision-1",
          undo_until: "2026-12-04T12:00:30.000Z",
        }),
      ],
    ]);
    const held = inboxOf(pending, SITE, ["Supervisor"], recent, "sam", sentAt);
    const shown = held.review[0];
    assert.ok(shown?.decision, "Hum's pending decision keeps its Undo here");
    assert.equal(shown.decision.state, "sent");
    assert.deepEqual(decisionEffect(shown, shown.decision), { kind: "accept" });
    assert.equal(lateShownAt(shown, sentAt + UNDO_MS - 1), true);
    assert.equal(
      lateShownAt(shown, sentAt + UNDO_MS),
      false,
      "it leaves once the Undo time is over",
    );
    assert.equal(
      inboxOf(pending, SITE, ["Supervisor"], new Map(), "sam", sentAt).review
        .length,
      0,
      "someone else's pending decision isn't in this phone's queue",
    );
    pending.command("sync_conflict", LATE, {
      kind: "undo",
      change_id: "decision-1",
    });
    const undone = inboxOf(
      pending,
      SITE,
      ["Supervisor"],
      recent,
      "sam",
      sentAt,
    );
    assert.equal(undone.review[0]?.decision, null, "the undo opens it again");
    assert.equal(undone.needsReview, 1);
  });

  it("doesn't tell the author a decision Hum may still undo", () => {
    const decided = (undo_until: string | null) =>
      storeWith([
        ["asset", asset],
        [
          "sync_conflict",
          entry(true, {
            status: "resolved",
            resolution: "rejected",
            reject_reason: "Scrapped",
            resolved_name: "Sam Supervisor",
            resolved_at: "2026-12-04T11:00:00.000Z",
            resolved_change_id: "decision-2",
            undo_until,
          }),
        ],
      ]);
    const now = Date.parse("2026-12-04T11:00:05.000Z");
    const pending = decided("2026-12-04T11:00:30.000Z");
    const own = inboxOf(pending, SITE, ["Planner"], new Map(), ME, now);
    assert.equal(own.sent[0]?.entry.pending, true);
    assert.equal(lateOf(pending, own, "asset", PUMP), null);
    const final = decided(null);
    assert.equal(
      lateOf(
        final,
        inboxOf(final, SITE, ["Planner"], new Map(), ME, now),
        "asset",
        PUMP,
      )?.rejected,
      "Scrapped",
    );
  });
});

describe("late evidence about a temporary fix on a phone (#1726)", () => {
  const id = (n: number) =>
    `0000000a-000b-4000-8000-${String(n).padStart(12, "0")}`;
  const [FIX, REPAIR, OLD, NEW] = [id(10), id(20), id(31), id(32)];
  const job = (
    jobId: string,
    code: string,
    status: string,
    asset_id: string,
    over: object = {},
  ): [string, ServerRow] => [
    "work_order",
    {
      id: jobId,
      site_id: SITE,
      code,
      title: `Job ${code}`,
      status,
      asset_id,
      deleted_at: null,
      version: 2,
      field_versions: {},
      ...over,
    } as ServerRow,
  ];
  const asset = (assetId: string, state: string): [string, ServerRow] => [
    "asset",
    {
      id: assetId,
      site_id: SITE,
      code: "A-1",
      name: "Pump",
      state,
      deleted_at: null,
      version: 1,
      field_versions: {},
    } as ServerRow,
  ];
  const fixJob = job(FIX, "WO-101", "in_progress", OLD);
  const repairJob = job(REPAIR, "WO-202", "closed", NEW);
  const late = (
    kind: "mark" | "link" | "answer" | "resolve",
    held: [string, ServerRow][] = [fixJob, repairJob],
    fields: object = {},
  ) => {
    const store = storeWith([
      asset(OLD, "retired"),
      asset(NEW, "in_service"),
      ...held,
      [
        "sync_conflict",
        {
          id: id(40),
          site_id: SITE,
          table_name: "temporary_fix_record",
          record_id: id(41),
          field: null,
          route: "review_queue",
          status: "open",
          version: 1,
          field_versions: {},
          detail: true,
          late_reason: "closed",
          late_at: "2026-12-04T09:30:00.000Z",
          late_was: null,
          late_choice: null,
          entry_op: "create",
          entry_fields: {
            kind,
            work_order_id: FIX,
            round: 0,
            ...((kind === "link" || kind === "answer") && {
              repair_id: REPAIR,
            }),
            ...(kind === "answer" && { repair_round: 0, answer: "yes" }),
            ...(kind === "resolve" && { reason: "Line replaced" }),
            ...fields,
          },
          change_id: "late-fix",
          client_person_id: ME,
          client_name: "Luis",
          client_made_at: "2026-12-04T09:00:00.000Z",
          client_made_offline: true,
          client_received_at: "2026-12-04T10:00:00.000Z",
          resolution: null,
        },
      ],
    ]);
    const item = inboxOf(store, SITE, ["Supervisor"], new Map(), "someone")
      .review[0];
    assert.ok(item);
    return { store, item };
  };
  const rows = (...given: Parameters<typeof late>) =>
    comparisonOf(late(...given).item).map(
      ({ field, now }) => `${field}: ${now}`,
    );

  it("shows and opens the job Hum judged it by, with that job's status and asset", () => {
    for (const [kind, jobId, code, state, retired] of [
      ["mark", FIX, "WO-101", "in_progress", true],
      ["link", REPAIR, "WO-202", "closed", undefined],
      ["answer", REPAIR, "WO-202", "closed", undefined],
      ["resolve", FIX, "WO-101", "in_progress", true],
    ] as const) {
      const { item, store } = late(kind);
      assert.deepEqual(
        [item.record?.table, item.record?.id, item.record?.code],
        ["work_order", jobId, code],
        kind,
      );
      assert.deepEqual(
        [item.now.state, item.now.assetRetired],
        [state, retired],
        kind,
      );
      assert.equal(acceptEffectOf(item), "attach");
      const on = (order: string) =>
        lateOf(
          store,
          inboxOf(store, SITE, ["Supervisor"], new Map(), "someone"),
          "work_order",
          order,
        );
      const other = jobId === FIX ? REPAIR : FIX;
      assert.equal(on(jobId)?.open, 1, kind);
      assert.equal(on(other), null, kind);
    }
  });

  it("names no job when the phone doesn't hold the one it is about, or it was removed", () => {
    for (const held of [
      [fixJob],
      [
        fixJob,
        job(REPAIR, "WO-202", "closed", NEW, {
          deleted_at: "2026-12-04T09:00:00.000Z",
        }),
      ],
    ]) {
      const { item } = late("answer", held);
      assert.equal(item.record, null);
      assert.equal(item.now.state, null);
    }
  });

  it("tells two fixes on one repair, and two rounds of one fix, apart", () => {
    const yes = "Temporary fix: This work resolved it";
    const other = job(id(11), "WO-102", "closed", OLD);
    const jobs = [fixJob, other, repairJob];
    assert.deepEqual(rows("answer", jobs), [yes, "Repair job: WO-101"]);
    assert.deepEqual(rows("answer", jobs, { work_order_id: id(11) }), [
      yes,
      "Repair job: WO-102",
    ]);
    assert.deepEqual(rows("answer", jobs, { round: 1 }), [
      yes,
      "Repair job: WO-101, after it was reopened",
    ]);
    for (const [repair_round, more] of [
      [0, []],
      [1, ["Times reopened: WO-202 · 1"]],
      [2, ["Times reopened: WO-202 · 2"]],
    ] as const)
      assert.deepEqual(rows("answer", jobs, { repair_round }), [
        yes,
        "Repair job: WO-101",
        ...more,
      ]);
    for (const held of [
      [repairJob],
      [
        job(FIX, "WO-101", "closed", OLD, {
          deleted_at: "2026-12-04T09:00:00.000Z",
        }),
        repairJob,
      ],
    ])
      assert.deepEqual(rows("answer", held), [
        yes,
        "Repair job: A work order that isn’t available here",
      ]);
  });

  const removed = { deleted_at: "2026-12-04T09:00:00.000Z" };
  const unknown = "Times reopened: A work order that isn’t available here · 2";

  it("counts the answering job's reopenings beside its own code, or alone for the same job", () => {
    const times = (held: [string, ServerRow][], fields: object = {}) =>
      rows("answer", held, { repair_round: 2, ...fields })[2];
    for (const repair_id of [FIX, FIX.toUpperCase()]) {
      assert.equal(times([fixJob], { repair_id }), "Times reopened: 2");
      assert.equal(times([fixJob], { repair_id, repair_round: 0 }), undefined);
    }
    assert.equal(
      times([fixJob, job(REPAIR, "WO-101", "closed", NEW)]),
      "Times reopened: WO-101 · 2",
    );
    for (const held of [
      [fixJob],
      [fixJob, job(REPAIR, "WO-202", "closed", NEW, removed)],
      [fixJob, job(REPAIR, "WO-202", "closed", NEW, { code: null })],
    ]) {
      assert.equal(times(held), unknown);
      assert.equal(times(held, { repair_round: 0 }), undefined);
    }
  });

  it("says it in the queue, in Sent for review and on the job's own page", () => {
    const { store, item } = late("answer", [fixJob, repairJob], {
      repair_round: 2,
    });
    const inbox = inboxOf(store, SITE, ["Technician"], new Map(), ME);
    const sent = inbox.sent[0];
    assert.ok(sent);
    const card = lateOf(store, inbox, "work_order", REPAIR)?.cards[0];
    for (const shown of [comparisonOf(item), comparisonOf(sent), card?.rows])
      assert.equal(shown?.[2]?.now, "WO-202 · 2");
  });

  it("reads the same on the web", () => {
    for (const [held, record] of [
      [[fixJob, repairJob], { code: "WO-202", fix: "WO-101" }],
      [[fixJob], null],
      [[repairJob], { code: "WO-202", fix: null }],
    ] as const)
      for (const repair_round of [0, 1, 2]) {
        const { item } = late("answer", [...held], { repair_round });
        const web = webComparisonOf({
          entry: item.entry,
          record: record && {
            code: record.code,
            name: "Replace pipe",
            state: "closed",
            version: 0,
            current_fields: { temporary_fix_code: record.fix },
          },
        });
        const phone = comparisonOf(item);
        // Without its record the web has no code for the other job either.
        assert.deepEqual(
          record ? phone : phone.filter((_, at) => at !== 1),
          record ? web : web.filter((_, at) => at !== 1),
        );
      }
  });

  it("reads, opens and shows the same whichever case its ids were sent in, as the web does", () => {
    // The codes the web gets: its server finds the jobs in any case.
    const shown = (held: [string, ServerRow][], fields: object) => {
      const { store, item } = late("answer", held, {
        repair_round: 2,
        ...fields,
      });
      const inbox = inboxOf(store, SITE, ["Supervisor"], new Map(), "someone");
      const on = lateOf(store, inbox, "work_order", REPAIR);
      const web = webComparisonOf({
        entry: item.entry,
        record: {
          code: "WO-202",
          name: "Job WO-202",
          state: "closed",
          version: 0,
          current_fields: { temporary_fix_code: "WO-101" },
        },
      });
      return {
        rows: comparisonOf(item),
        record: item.record,
        now: item.now,
        open: on?.open,
        card: on?.cards[0]?.rows,
        web,
      };
    };
    const cases = [
      (given: string) => given.toUpperCase(),
      (given: string) => given.replace("a", "A"),
    ];
    const gone = (row: [string, ServerRow]): [string, ServerRow] => [
      row[0],
      { ...row[1], ...removed } as ServerRow,
    ];
    const held = [
      [fixJob, repairJob],
      [repairJob],
      [fixJob],
      [gone(fixJob), repairJob],
      [fixJob, gone(repairJob)],
    ];
    const missing = "A work order that isn’t available here";
    for (const [at, jobs] of held.entries()) {
      const sent = { work_order_id: FIX, repair_id: REPAIR };
      const lower = shown(jobs, sent);
      assert.deepEqual(
        lower.rows.slice(1).map(({ now }) => now),
        [
          at === 1 || at === 3 ? missing : "WO-101",
          `${at === 2 || at === 4 ? missing : "WO-202"} · 2`,
        ],
      );
      assert.deepEqual(lower.card, lower.rows);
      if (at === 0) assert.deepEqual(lower.rows, lower.web);
      for (const as of cases)
        for (const over of [
          { work_order_id: as(FIX) },
          { repair_id: as(REPAIR) },
          { work_order_id: as(FIX), repair_id: as(REPAIR) },
        ]) {
          assert.notDeepEqual({ ...sent, ...over }, sent);
          assert.deepEqual(shown(jobs, { ...sent, ...over }), lower);
        }
    }
  });
});
