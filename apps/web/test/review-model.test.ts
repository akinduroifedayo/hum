import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ReviewRow, wasNowOf } from "@hum/session";
import type { ConflictsView } from "../src/conflicts-api.ts";
import {
  acceptLabel,
  decisionChange,
  decisionRefusalText,
  lateOf,
  reviewQueueOf,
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
      { open: 1, itemId: null, rejected: null },
    );
    assert.deepEqual(lateOf(queue, "x", "asset", PUMP), {
      open: 1,
      itemId: "r1",
      rejected: null,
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
    });
    assert.equal(lateOf(rejected, "someone-else", "asset", PUMP), null);
  });
});
