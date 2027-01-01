import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import type { ActorTx } from "@hum/db";
import { CHECKLIST_TABLES, WORK_ORDER_ENTRY_TABLES } from "@hum/session";
import { type Change, SYNC_REGISTRY } from "@hum/sync";
import { NO_DRAFTING } from "../src/close-out.ts";
import {
  adapterFor,
  INBOX_ADAPTERS,
  TABLE_ADAPTERS,
} from "../src/sync/index.ts";

/** A transaction no closed rule may touch. */
const NO_TX = {
  actor: "nobody",
  client: {
    query: () => {
      throw new Error("a closed rule read the database");
    },
  },
} as unknown as ActorTx;

function change(table: string, op: Change["op"], fields = {}): Change {
  return {
    change_id: randomUUID(),
    table,
    record_id: randomUUID(),
    site_id: randomUUID(),
    op,
    fields,
    base: {},
    made_at: new Date().toISOString(),
  };
}

describe("sync table adapters", () => {
  it("gives every synced table its own adapter, and no other table one", () => {
    assert.deepEqual(
      Object.keys(TABLE_ADAPTERS).sort(),
      SYNC_REGISTRY.map((t) => t.table).sort(),
    );
    for (const { table } of SYNC_REGISTRY)
      assert.equal(TABLE_ADAPTERS[table].table, table);
  });

  it("closes every rule for a table outside the registry", async () => {
    for (const table of ["sync_probe", "constructor", "__proto__"]) {
      const { pull, access, push, review, inbox } = adapterFor(table);
      const sent = change(table, "create", { work_order_id: randomUUID() });
      assert.equal(pull.guest, undefined);
      assert.equal(pull.requester, undefined);
      assert.equal(pull.raisedBy, undefined);
      assert.equal(await access.guestWorkOrder(NO_TX, sent, "p"), null);
      assert.equal(
        push.command(
          { kind: "complete" },
          {
            drafting: NO_DRAFTING,
            changeId: sent.change_id,
            seen: { deviceId: "d", versions: sent.base },
          },
        ),
        null,
      );
      assert.equal(push.exactReplay(sent), false);
      assert.equal(review.late, false);
      assert.equal(review.entryWorkOrder(sent), null);
      assert.equal(inbox.recordSql, undefined);
    }
  });

  it("shows a late entry on its work order for each shared entry table (#177)", () => {
    const onWorkOrder = INBOX_ADAPTERS.filter(
      ({ table, inbox }) =>
        inbox.workOrderOf &&
        table !== "part_movement" &&
        table !== "checklist_finding_response" &&
        table !== "checklist_finding_recheck",
    ).map(({ table }) => table);
    assert.deepEqual(onWorkOrder.sort(), [...WORK_ORDER_ENTRY_TABLES].sort());
    for (const table of WORK_ORDER_ENTRY_TABLES)
      assert.ok(adapterFor(table).review.late, table);
    // A part movement shows on the work order it was issued to.
    const movement = adapterFor("part_movement").inbox;
    assert.equal(movement.workOrderOf?.({ work_order_id: "w" }), "w");
    assert.equal(movement.workOrderOf?.({ id: "m" }), null);
    // An answer to a finding, and a recheck of its reading (#1703), show on
    // their inspection, which can be closed (#1701).
    for (const table of [
      "checklist_finding_response",
      "checklist_finding_recheck",
    ] as const)
      assert.equal(adapterFor(table).inbox.workOrderOf?.({ id: "w" }), "w");
  });

  it("judges checklist entries late by their work order (#171)", () => {
    const order = randomUUID();
    for (const table of CHECKLIST_TABLES) {
      const { review } = adapterFor(table);
      assert.ok(review.late, table);
      const sent = change(table, "create", { work_order_id: order });
      assert.equal(review.entryWorkOrder(sent), order);
    }
  });

  it("keeps a comment's photo off its work order", () => {
    const order = randomUUID();
    const { review, push } = adapterFor("media");
    const file = change("media", "create", { work_order_id: order });
    const photo = change("media", "create", {
      work_order_id: order,
      comment_id: randomUUID(),
    });
    assert.equal(review.entryWorkOrder(file), order);
    assert.equal(review.entryWorkOrder(photo), null);
    assert.equal(push.needs(file), undefined);
    assert.equal(push.needs(photo), "commentOnRecords");
  });
});
