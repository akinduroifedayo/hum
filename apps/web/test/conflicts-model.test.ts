import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildTree } from "@hum/session";
import {
  type ConflictsView,
  createConflictsApi,
  parseConflictsView,
} from "../src/conflicts-api.ts";
import { conflictsCopy } from "../src/conflicts-copy.ts";
import {
  answerSettled,
  conflictTime,
  deviceLabel,
  fieldReviews,
  holdSettled,
  inboxKey,
  inboxKeyOn,
  inboxScreen,
  madeAt,
  okChange,
  parentChoices,
  parentOf,
  queueOf,
  reviewOf,
  settleChange,
  settledHeld,
  settledLeft,
  startSettled,
} from "../src/conflicts-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

it("dates entries on the other side of site midnight", () => {
  const now = new Date("2026-12-21T06:20:00Z");
  const zone = "America/Chicago";
  assert.equal(
    conflictTime("2026-12-21T05:59:00Z", zone, now),
    "20 Dec 2026 · 23:59",
  );
  assert.equal(conflictTime("2026-12-21T06:01:00Z", zone, now), "00:01");
  assert.equal(conflictTime(null, zone, now), conflictsCopy.timeUnavailable);
});

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const PUMP = "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
const ME = "11111111-2222-4333-8444-555555555555";
const SAM = "22222222-2222-4333-8444-555555555555";

function row(id: string, author: string, detail = true) {
  const marker = {
    id,
    site_id: SITE,
    table_name: "location",
    record_id: PUMP,
    field: "name",
    status: "open",
    version: 1,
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
        client_person_id: author,
        client_device_id: "browser-1",
        client_name: author === ME ? "Pia Planner" : "Sam Supervisor",
        client_device: "phone",
        client_made_at: "2026-12-04T09:52:00.000Z",
        client_made_offline: true,
        client_received_at: "2026-12-04T10:20:00.000Z",
        created_at: "2026-12-04T10:20:00.000Z",
        server_steps: [],
      }
    : marker;
}

const record = {
  code: "LOC-0001",
  name: "Pump Room",
  value: "Pump Room East",
  field_version: 3,
};

function view(seesAll: boolean): ConflictsView {
  return parseConflictsView({
    open: [
      { row: row("c1", ME), record },
      { row: row("c2", SAM, seesAll), record },
    ],
    settled_first: [],
    may_settle_own: true,
    sees_all: seesAll,
  });
}

describe("the web Conflict Inbox (#76)", () => {
  it("shows a Planner only their own clash, and a Supervisor everyone's or theirs", () => {
    const planner = queueOf(view(false), ME, "everyone");
    assert.deepEqual(
      planner.items.map((i) => i.id),
      ["c1"],
    );
    assert.equal(planner.needsReview, 1);
    const sam = queueOf(view(true), SAM, "everyone");
    assert.deepEqual(
      sam.items.map((i) => i.id),
      ["c1", "c2"],
    );
    assert.equal(sam.everyone, 2);
    assert.equal(sam.mine, 1);
    assert.deepEqual(
      queueOf(view(true), SAM, "mine").items.map((i) => i.id),
      ["c2"],
    );
  });

  it("marks a record for anyone, and offers to settle only what the person may see", () => {
    assert.deepEqual(reviewOf(view(false), ME, "location", PUMP), {
      title: "Name needs review",
      itemId: "c1",
    });
    assert.deepEqual(reviewOf(view(false), "someone-else", "location", PUMP), {
      title: "Name needs review",
      itemId: null,
    });
    assert.equal(reviewOf(view(false), ME, "asset", PUMP), null);
  });

  it("puts the author's refusal in Mine and links the record to it", () => {
    const parsed = parseConflictsView({
      open: [],
      refused: [
        {
          change_id: "refused-1",
          site_id: SITE,
          table_name: "location",
          record_id: PUMP,
          op: "update",
          fields: { name: " " },
          reason: "invalid",
          received_at: "2026-12-04T10:20:00.000Z",
          record: {
            code: record.code,
            name: record.name,
            field_versions: { name: 3 },
          },
        },
      ],
      sees_all: true,
    });
    assert.deepEqual(queueOf(parsed, ME, "everyone").items, []);
    const [item] = queueOf(parsed, ME, "mine").items;
    assert.ok(item?.kind === "not_applied");
    assert.equal(item.id, "refused-1");
    assert.equal(queueOf(parsed, ME, "everyone").needsReview, 1);
    assert.deepEqual(reviewOf(parsed, ME, "location", PUMP), {
      title: conflictsCopy.wasntChanged,
      itemId: "refused-1",
    });
  });

  it("shows a Viewer only their own refusals, never a clash's values (#259)", () => {
    const viewer = parseConflictsView({
      open: [{ row: row("c2", SAM, false), record: null }],
      refused: [
        {
          change_id: "refused-1",
          site_id: SITE,
          table_name: "location",
          record_id: PUMP,
          op: "update",
          fields: { name: "Pump Room West" },
          reason: "not_allowed",
          received_at: "2026-12-04T10:20:00.000Z",
          record: { code: record.code, name: record.name },
        },
      ],
      settled_first: [],
      may_settle_own: false,
      sees_all: false,
    });
    const queue = queueOf(viewer, ME, "everyone");
    assert.deepEqual(
      queue.items.map((i) => [i.kind, i.id]),
      [["not_applied", "refused-1"]],
    );
    assert.equal(queue.needsReview, 1);
    assert.deepEqual(
      fieldReviews(viewer, ME, false, "location", PUMP).map((f) => [
        f.field,
        f.inboxItemId,
      ]),
      [["name", null]],
    );
  });

  it("sends a choice with the version of Hum's value the person saw, and OK as an audited discard", () => {
    const [item] = queueOf(view(false), ME, "everyone").items;
    assert.ok(item?.kind === "clash");
    assert.deepEqual(settleChange(item, "device"), {
      table: "sync_conflict",
      record_id: "c1",
      site_id: SITE,
      op: "command",
      fields: { kind: "settle", keep: "device", seen: 3 },
      base: {},
    });
    assert.deepEqual(settleChange(item, "corrected", "Pump Room 2").fields, {
      kind: "settle",
      keep: "corrected",
      value: "Pump Room 2",
      seen: 3,
    });
    const late = queueOf(
      parseConflictsView({
        open: [],
        settled_first: [
          {
            row: { ...row("c1", ME), status: "resolved" },
            record,
            change_id: "x1",
            fields: { kind: "settle", keep: "server", seen: 3 },
            made_at: "2026-12-04T09:52:00.000Z",
          },
        ],
        sees_all: false,
      }),
      ME,
      "everyone",
    ).items[0];
    assert.ok(late?.kind === "settled_first");
    assert.equal(late.keep, "server");
    assert.deepEqual(okChange(late), {
      table: "sync_conflict",
      record_id: "c1",
      site_id: SITE,
      op: "discard",
      fields: { change_id: "x1" },
      base: {},
    });
  });

  it("names the device and keeps an offline time honest", () => {
    const [item] = queueOf(view(false), ME, "everyone").items;
    assert.ok(item?.kind === "clash");
    assert.equal(deviceLabel(item.conflict, "browser-1"), "In this browser");
    assert.equal(deviceLabel(item.conflict, "other"), "On Pia Planner’s phone");
    assert.deepEqual(madeAt("2026-12-04T11:00:00Z", "2026-12-04T10:20:00Z"), {
      at: "2026-12-04T10:20:00Z",
      clockAhead: true,
    });
  });

  it("runs Undo for 10 seconds and pauses it while the toast has hover or focus", () => {
    const [item] = queueOf(view(false), ME, "everyone").items;
    assert.ok(item?.kind === "clash");
    let s = startSettled("c1", "ch1", item.conflict, "Settled", 0);
    assert.equal(settledLeft(s, 4_000), 6_000);
    s = holdSettled(s, "hover", true, 4_000);
    assert.equal(settledLeft(s, 60_000), 6_000);
    s = holdSettled(s, "hover", false, 60_000);
    assert.equal(settledLeft(s, 66_000), 0);
  });

  it("keeps Undo paused while hover or focus remains, whichever ends first", () => {
    const [item] = queueOf(view(false), ME, "everyone").items;
    assert.ok(item?.kind === "clash");
    let s = startSettled("c1", "ch1", item.conflict, "Settled", 0);
    s = holdSettled(s, "focus", true, 2_000);
    s = holdSettled(s, "hover", true, 3_000);
    s = holdSettled(s, "hover", false, 20_000);
    assert.equal(settledHeld(s), true, "focus still holds it");
    assert.equal(settledLeft(s, 40_000), 8_000);
    s = holdSettled(s, "hover", true, 40_000);
    s = holdSettled(s, "focus", false, 45_000);
    assert.equal(settledLeft(s, 50_000), 8_000, "hover still holds it");
    s = holdSettled(s, "hover", false, 50_000);
    assert.equal(settledHeld(s), false);
    assert.equal(settledLeft(s, 55_000), 3_000);
    s = holdSettled(s, "hover", false, 55_000);
    assert.equal(
      settledLeft(s, 55_000),
      3_000,
      "a duplicate release does not consume time",
    );
  });

  it("takes Hum's Undo time over its own, and drops Undo once Hum refuses it", () => {
    const [item] = queueOf(view(false), ME, "everyone").items;
    assert.ok(item?.kind === "clash");
    const s = startSettled("c1", "ch1", item.conflict, "Settled", 0);
    const answered = answerSettled(s, { left_ms: 4_000, held: false }, 9_000);
    assert.ok(answered);
    assert.equal(settledLeft(answered, 11_000), 2_000);
    const held = holdSettled(s, "focus", true, 1_000);
    const heldAnswer = answerSettled(
      held,
      { left_ms: 7_000, held: true },
      2_000,
    );
    assert.ok(heldAnswer);
    assert.equal(settledLeft(heldAnswer, 90_000), 7_000);
    assert.equal(answerSettled(s, "no_answer", 1_000), s);
    assert.equal(answerSettled(held, "no_answer", 3_000), null);
    assert.equal(answerSettled(s, "unavailable", 1_000), null);
    assert.equal(
      answerSettled(s, { left_ms: 0, held: false }, 1_000),
      null,
      "no Undo once its time is up",
    );
  });

  it("offers a location's correct places: the site and every location but itself and those inside it", () => {
    const tree = buildTree([
      { id: "hall", parent_id: null, name: "Hall", code: "LOC-1" },
      { id: "bay", parent_id: "hall", name: "Bay", code: "LOC-2" },
      { id: "shelf", parent_id: "bay", name: "Shelf", code: "LOC-3" },
      { id: "yard", parent_id: null, name: "Yard", code: "LOC-4" },
    ]);
    const choices = parentChoices(tree, "bay", "Harbor Plant");
    assert.deepEqual(choices, [
      { value: "site", label: "Harbor Plant" },
      { value: "hall", label: "Hall" },
      { value: "yard", label: "Yard" },
    ]);
    assert.equal(parentOf("site"), null);
    assert.equal(parentOf("yard"), "yard");
    assert.deepEqual(parentChoices(tree, null, "Harbor Plant"), [
      { value: "site", label: "Harbor Plant" },
      { value: "hall", label: "Hall" },
      { value: "bay", label: "Hall › Bay" },
      { value: "shelf", label: "Hall › Bay › Shelf" },
      { value: "yard", label: "Yard" },
    ]);
  });

  it("reads the work sheet's keys, never while typing", () => {
    const at = (key: string, meta = false, tag = "body") =>
      inboxKey({
        key,
        metaKey: meta,
        ctrlKey: false,
        target: { tagName: tag, isContentEditable: false },
      });
    assert.equal(at("1"), "keep_device");
    assert.equal(at("2"), "keep_server");
    assert.equal(at("3"), "enter");
    assert.equal(at("j"), "next");
    assert.equal(at("k"), "previous");
    assert.equal(at("z", true), "undo");
    assert.equal(at("1", false, "input"), null);
  });

  it("pushes an item over the compact list, back to it when gone", () => {
    assert.equal(inboxScreen("wide", false, true), "split");
    assert.equal(inboxScreen("wide", true, true), "split");
    assert.equal(inboxScreen("compact", false, true), "list");
    assert.equal(inboxScreen("compact", true, true), "detail");
    // Settled the last one, or the list failed to load: back to the list.
    assert.equal(inboxScreen("compact", true, false), "list");
  });

  it("never settles from the compact list, where no values show", () => {
    for (const key of ["keep_device", "keep_server", "enter"] as const) {
      assert.equal(inboxKeyOn("list", key), null);
      assert.equal(inboxKeyOn("detail", key), key);
      assert.equal(inboxKeyOn("split", key), key);
    }
    for (const key of ["next", "previous", "undo"] as const)
      assert.equal(inboxKeyOn("list", key), key);
    assert.equal(inboxKeyOn("detail", null), null);
  });

  it("sends choices through the sync push route", async () => {
    const asked: Array<{ url: string; body: unknown }> = [];
    const api = createConflictsApi(
      async (url, init) => {
        asked.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return new Response(
          JSON.stringify({
            receipts: [
              { change_id: "n1", outcome: "refused", reason: "settled_first" },
            ],
          }),
          { status: 200 },
        );
      },
      () => "n1",
    );
    const result = await api.send({
      table: "sync_conflict",
      record_id: "c1",
      site_id: SITE,
      op: "command",
      fields: { kind: "settle", keep: "device", seen: 3 },
      base: {},
    });
    assert.deepEqual(result, {
      ok: true,
      value: { change_id: "n1", outcome: "refused", reason: "settled_first" },
    });
    assert.equal(asked[0]?.url, "/api/sync/push");
    const sent = asked[0]?.body as { changes: Array<{ change_id: string }> };
    assert.equal(sent.changes[0]?.change_id, "n1");
  });

  it("uses no word DESIGN.md bans", () => {
    const strings = Object.values(conflictsCopy).flatMap((v) =>
      typeof v === "function"
        ? [(v as (...a: unknown[]) => string)("Sample", "Sample", "Sample")]
        : [v],
    );
    assertNoBannedTerms(strings.map(String));
  });
});

describe("a record's field marks and pinned Activity rows (#235)", () => {
  const CHILLER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
  function clashes(seesAll: boolean): ConflictsView {
    const at = (
      id: string,
      author: string,
      over: Record<string, unknown>,
      detail = true,
    ) => ({ row: { ...row(id, author, detail), ...over }, record });
    return parseConflictsView({
      open: [
        at("c-name", ME, {}),
        at("c-inside", SAM, { field: "parent_id" }, seesAll),
        at("c-chiller", ME, {
          record_id: CHILLER,
          table_name: "asset",
          field: "serial_number",
        }),
        at("c-done", ME, { field: "code", status: "resolved" }),
      ],
      refused: [
        {
          change_id: "refused-1",
          site_id: SITE,
          table_name: "location",
          record_id: PUMP,
          op: "update",
          fields: { code: "X" },
          reason: "invalid",
          received_at: "2026-12-04T10:20:00.000Z",
          record: null,
        },
      ],
      settled_first: [],
      may_settle_own: true,
      sees_all: seesAll,
    });
  }

  it("marks each open clash on its own record and field, never a refusal or a settled one", () => {
    const pump = fieldReviews(clashes(true), SAM, true, "location", PUMP);
    assert.deepEqual(pump.map((r) => [r.conflictId, r.field]).sort(), [
      ["c-inside", "parent_id"],
      ["c-name", "name"],
    ]);
    assert.deepEqual(
      fieldReviews(clashes(true), SAM, true, "asset", CHILLER).map((r) => [
        r.conflictId,
        r.field,
      ]),
      [["c-chiller", "serial_number"]],
    );
    assert.deepEqual(fieldReviews(clashes(true), SAM, true, "asset", PUMP), []);
  });

  it("links to the Inbox only where this person may settle that same clash", () => {
    const planner = fieldReviews(clashes(false), ME, true, "location", PUMP);
    const linked = Object.fromEntries(
      planner.map((r) => [r.conflictId, r.inboxItemId]),
    );
    assert.deepEqual(linked, { "c-name": "c-name", "c-inside": null });
    assert.equal(
      planner.find((r) => r.conflictId === "c-inside")?.createdAt,
      null,
    );
    const supervisor = fieldReviews(clashes(true), SAM, true, "location", PUMP);
    assert.ok(supervisor.every((r) => r.inboxItemId === r.conflictId));
    assert.ok(
      fieldReviews(clashes(true), SAM, false, "location", PUMP).every(
        (r) => r.inboxItemId === null,
      ),
    );
  });
});
