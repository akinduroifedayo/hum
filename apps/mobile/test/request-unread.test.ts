import assert from "node:assert/strict";
import test from "node:test";
import type { LocalRecord } from "@hum/sync/device";
import { requestUpdates } from "../src/requests/unread.ts";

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
