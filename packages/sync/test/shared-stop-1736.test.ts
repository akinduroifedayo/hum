import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { DeviceStore } from "../src/device/index.ts";
import { nodeSqliteDriver } from "../src/device/node-sqlite.ts";
import type { Json, Receipt } from "../src/protocol.ts";

// A stop's answer sent under a report Hum filed with another stop (#1736).

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const MOTOR = "22222222-2222-4222-8222-222222222222";
const STOP = "aaaaaaaa-0000-4000-8000-000000000001";
const TABLE = "asset_downtime";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const facts = {
  asset_id: MOTOR,
  work_order_id: null,
  stopped_at: "2026-12-30T10:00:00.000Z",
  restarted_at: null,
  planned: "unknown",
  start_uncertain: false,
};

function phone() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-shared-stop-"));
  dirs.push(dir);
  const file = path.join(dir, "phone.sqlite");
  let store = DeviceStore.open(nodeSqliteDriver(file));
  let cursor = 0;
  const pull = (version: number, over: Record<string, Json> = {}, id = STOP) =>
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: `c${++cursor}`,
          more: false,
          rows: [
            {
              table: TABLE,
              row: {
                id,
                site_id: SITE,
                ...facts,
                failed: "unknown",
                deleted_at: null,
                version,
                field_versions: {},
                ...over,
              },
            },
          ],
        },
      ],
    });
  const applied = (
    change_id: string,
    record_version: number,
    downtime_id?: string,
  ): Receipt => ({
    change_id,
    outcome: "applied",
    record_version,
    field_versions: {},
    conflicts: [],
    ...(downtime_id && { downtime_id }),
  });
  pull(1);
  const report = store.create(TABLE, SITE, facts);
  return {
    file,
    get store() {
      return store;
    },
    mine: report.record_id,
    pull,
    applied,
    share: () => store.applyReceipts([applied(report.change_id, 1, STOP)]),
    send: (fields: Record<string, Json>, id = report.record_id) =>
      store.command(TABLE, id, fields, SITE),
    reopen: () => {
      store.close();
      store = DeviceStore.open(nodeSqliteDriver(file));
    },
    commands: () =>
      store
        .outbox()
        .filter((e) => e.change.op === "command")
        .map((e) => [e.change.fields.kind, e.change.record_id, e.awaitingCopy]),
  };
}
const answer = { kind: "downtime_classify", failed: "yes" };
const restart = {
  kind: "downtime_restart",
  restarted_at: "2026-12-30T10:20:00.000Z",
};

describe("an answer under a report filed with another stop", () => {
  it("moves to the stop its receipt names, and goes once that copy arrives", () => {
    const p = phone();
    p.share();
    const id = p.send(answer);
    p.store.applyReceipts([p.applied(id, 2, STOP)]);
    assert.deepEqual(p.commands(), [["downtime_classify", STOP, true]]);
    p.pull(3, { failed: "no" });
    assert.deepEqual(p.commands(), []);
    assert.deepEqual(p.store.commandsShown(TABLE), []);
    p.reopen();
    assert.deepEqual(p.store.commandsShown(TABLE), []);
    assert.equal(p.store.record(TABLE, STOP)?.data.failed, "no");
  });

  it("goes at once when it changed nothing the phone doesn't hold", () => {
    const p = phone();
    p.share();
    p.pull(2, { failed: "yes" });
    const id = p.send(answer);
    p.store.applyReceipts([p.applied(id, 2, STOP)]);
    assert.deepEqual(p.store.commandsShown(TABLE), []);
  });

  it("stays on the report when the receipt names it, whatever its create said", () => {
    const p = phone();
    p.share();
    const id = p.send(answer);
    // Another phone made the report a stop of its own, at version 4 by now.
    p.store.applyReceipts([p.applied(id, 4, p.mine)]);
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(p.commands(), [["downtime_classify", p.mine, true]]);
      assert.deepEqual([...p.store.sharedStops()], []);
      p.reopen();
    }
    p.pull(1, {}, STOP);
    p.pull(4, { failed: "yes" }, p.mine);
    assert.deepEqual(p.commands(), []);
  });

  it("finds the stop itself when the receipt doesn't name one", () => {
    const p = phone();
    p.share();
    const id = p.send(answer);
    p.store.applyReceipts([p.applied(id, 2)]);
    p.pull(3, { failed: "no" });
    assert.deepEqual(p.store.commandsShown(TABLE), []);
  });

  it("mends one an earlier version left waiting under the report", () => {
    const p = phone();
    p.share();
    const id = p.send(answer);
    p.store.applyReceipts([p.applied(id, 2)]);
    // As that version stored it.
    p.reopen();
    const db = nodeSqliteDriver(p.file);
    db.run(
      `UPDATE outbox SET record_id = ?, change = json_set(change, '$.record_id', ?)
       WHERE change_id = ?`,
      [p.mine, p.mine, id],
    );
    db.close();
    assert.deepEqual(p.commands(), [["downtime_classify", p.mine, true]]);
    p.reopen();
    p.pull(3, { failed: "no" });
    assert.deepEqual(p.store.commandsShown(TABLE), []);
  });

  it("stays with a report that became its own stop", () => {
    const p = phone();
    p.share();
    const ended = p.send(restart);
    const id = p.send(answer);
    p.store.applyReceipts([p.applied(ended, 1), p.applied(id, 2)]);
    assert.deepEqual(p.commands(), [
      ["downtime_restart", p.mine, true],
      ["downtime_classify", p.mine, true],
    ]);
    p.pull(1, { restarted_at: restart.restarted_at }, p.mine);
    const later = p.send({ ...answer, failed: "no" });
    p.store.applyReceipts([p.applied(later, 3)]);
    assert.equal(p.commands().at(-1)?.[1], p.mine);
  });

  it("keeps the report while an answer under it waits or was refused, so its machine can be named", () => {
    const p = phone();
    p.share();
    const id = p.send(answer);
    p.pull(2, { restarted_at: restart.restarted_at });
    assert.equal(p.store.record(TABLE, p.mine)?.data.asset_id, MOTOR);
    p.store.applyReceipts([
      {
        change_id: id,
        outcome: "refused",
        reason: "invalid",
        detail: "downtime_already_answered",
      },
    ]);
    p.pull(3, { restarted_at: restart.restarted_at, failed: "no" });
    p.reopen();
    assert.equal(p.store.notApplied()[0]?.change.record_id, p.mine);
    assert.equal(p.store.record(TABLE, p.mine)?.data.asset_id, MOTOR);
    p.store.discard(id);
    assert.deepEqual(p.store.notApplied(), []);
  });
});
