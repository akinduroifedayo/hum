import assert from "node:assert/strict";
import test from "node:test";
import type { LocalRecord } from "@hum/sync/device";
import { requestReadMarks, requestUpdates } from "../src/requests/unread.ts";

test("only the sender's decision and current visible message count as updates", () => {
  const row = (
    table: string,
    id: string,
    data: LocalRecord["data"],
    site_id = "site",
  ): LocalRecord => ({
    table,
    id,
    data,
    site_id,
    version: 1,
    field_versions: {},
  });
  const rows = [
    row("request", "mine", {
      created_by: "me",
      requester_update_id: "decision",
    }),
    row("request", "theirs", {
      created_by: "them",
      requester_update_id: "private",
    }),
    row(
      "request",
      "elsewhere",
      { created_by: "me", requester_update_id: "elsewhere" },
      "other-site",
    ),
    row("comment", "visible", { request_id: "mine", to_requester: true }),
    row("comment", "internal", { request_id: "mine", to_requester: false }),
    row("comment_version", "post", {
      comment_id: "visible",
      kind: "post",
      requester_update_id: "old",
    }),
    row("comment_version", "edit", {
      comment_id: "visible",
      kind: "edit",
      comment_current: true,
      requester_update_id: "message",
    }),
    row("comment_version", "staff", {
      comment_id: "internal",
      kind: "post",
      comment_current: true,
      requester_update_id: "staff-only",
    }),
  ];
  const updates = requestUpdates(
    {
      confirmedRecords: (table) =>
        rows.filter((entry) => entry.table === table),
    },
    "site",
    "me",
  );
  assert.deepEqual([...updates], [["mine", ["decision", "message"]]]);
});

test("opening a request clears the seen updates for this account, and a new update is unread", () => {
  const saved = new Map<string, string>();
  const storage = {
    get: (key: string) => saved.get(key) ?? null,
    set: (key: string, value: string) => {
      saved.set(key, value);
    },
  };
  const marks = requestReadMarks(storage, "server", "person");
  assert.equal(marks.unread("request", []), false);
  assert.equal(marks.unread("request", ["decision"]), true);
  marks.markRead("request", ["decision"]);
  assert.equal(
    requestReadMarks(storage, "server", "person").unread("request", [
      "decision",
    ]),
    false,
  );
  assert.equal(marks.unread("request", ["decision", "message"]), true);
  assert.equal(
    requestReadMarks(storage, "other-server", "person").unread("request", [
      "decision",
    ]),
    true,
  );
  assert.equal(
    requestReadMarks(storage, "server", "other-person").unread("request", [
      "decision",
    ]),
    true,
  );
});
