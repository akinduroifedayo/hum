import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { DeviceStore, SyncEngine } from "../src/device/index.ts";
import { nodeSqliteDriver } from "../src/device/node-sqlite.ts";
import type { PullResponse } from "../src/protocol.ts";

// A record Hum said isn't available, as the phone's own file keeps it (#1701).
// Invented ids.

const SITE = "site-1";
const TABLE = "work_order";
const file = () => join(mkdtempSync(join(tmpdir(), "hum-refused-")), "hum.db");
const opened = (at: string) => {
  const db = nodeSqliteDriver(at);
  const store = DeviceStore.open(db);
  return {
    store,
    marks: () =>
      db
        .all<{ key: string; value: string }>(
          "SELECT key, value FROM sync_meta WHERE key LIKE 'refused:%'",
        )
        .map((mark) => ({ ...mark })),
    db,
  };
};
const row = (id: string, version = 1, over: object = {}) => ({
  table: TABLE,
  row: {
    id,
    site_id: SITE,
    version,
    field_versions: {},
    deleted_at: null,
    title: "Example job",
    ...over,
  },
});
const pull = (
  rows: ReturnType<typeof row>[],
  over: Partial<PullResponse["pages"][number]> = {},
  sites = [SITE],
): PullResponse =>
  ({
    sites,
    pages: sites.map((site_id) => ({
      site_id,
      cursor: "c",
      more: false,
      rows,
      ...over,
    })),
  }) as PullResponse;
const isOut = (store: DeviceStore, id = "a") =>
  store.isRefusedRecord(SITE, TABLE, id);
/** A store that holds a and b, with a refused. */
function refused(at = file()) {
  const phone = opened(at);
  phone.store.applyPull(pull([row("a"), row("b")]));
  phone.store.refuseRecord(SITE, TABLE, "a");
  return { ...phone, at };
}

describe("a record Hum said isn't available", () => {
  it("is still held after the store closes and opens, with ids alone", () => {
    const { store, marks, at } = refused();
    assert.deepEqual(marks(), [
      { key: "refused:site-1:work_order:a", value: '["work_order","a"]' },
    ]);
    store.close();
    const again = opened(at);
    assert.equal(isOut(again.store), true);
    assert.equal(isOut(again.store, "b"), false);
    assert.equal(again.store.isRefusedRecord("site-2", TABLE, "a"), false);
    assert.equal(again.store.record(TABLE, "a")?.data.title, "Example job");
    again.store.confirmRecord(SITE, TABLE, "a");
    assert.deepEqual(again.marks(), []);
    again.store.close();
    assert.equal(isOut(opened(at).store), false);
  });

  it("is given back only by a pull asked for after, that brings it", async () => {
    for (const [when, brings, held] of [
      ["before", true, true],
      ["after", true, false],
      ["after", false, true],
    ] as const) {
      const { store, marks } = opened(file());
      store.applyPull(pull([row("a")]));
      const engine = new SyncEngine(store, {
        push: async () => ({ receipts: [] }),
        pull: async () => {
          // Said while the pull was out, or already.
          if (when === "before") store.refuseRecord(SITE, TABLE, "a");
          return pull(brings ? [row("a", 2)] : [row("b")]);
        },
      });
      if (when === "after") store.refuseRecord(SITE, TABLE, "a");
      assert.equal(await engine.pull(), true);
      assert.equal(isOut(store), held, `${when}, ${brings}`);
      assert.equal(marks().length, held ? 1 : 0);
    }
  });

  it("said again while a pull is out, stays out after that pull", async () => {
    const { store } = refused();
    const engine = new SyncEngine(store, {
      push: async () => ({ receipts: [] }),
      pull: async () => {
        store.refuseRecord(SITE, TABLE, "a");
        return pull([row("a", 2)]);
      },
    });
    await engine.pull();
    assert.equal(isOut(store), true);
  });

  it("comes back by a pull after a restart, as no older one is left", async () => {
    const { store, at } = refused();
    store.close();
    const again = opened(at);
    const engine = new SyncEngine(again.store, {
      push: async () => ({ receipts: [] }),
      pull: async () => pull([row("a", 2)]),
    });
    await engine.pull();
    assert.equal(isOut(again.store), false);
    assert.deepEqual(again.marks(), []);
  });

  it("leaves no mark once its record isn't here", () => {
    const gone: [string, (store: DeviceStore) => void][] = [
      ["the site left", (s) => s.applyPull(pull([], {}, []))],
      [
        "a new download lacks it",
        (s) => {
          s.startRedownload(SITE);
          s.applyPull(pull([row("b")]));
        },
      ],
      [
        "Hum was restored without it",
        (s) => {
          s.beginSession("copy-1");
          s.beginSession("copy-2");
          s.applyPull(pull([row("b")]));
        },
      ],
    ];
    for (const [why, happens] of gone) {
      const { store, marks } = refused();
      happens(store);
      assert.deepEqual(marks(), [], why);
      assert.equal(isOut(store), true, `${why}: held while the app runs`);
    }
  });

  it("holds while an undone import keeps it removed, and ends if it returns", () => {
    const { store, marks } = refused();
    const removed = row("a", 2, { deleted_at: "2026-12-02T00:00:00Z" });
    store.applyPull(pull([removed]), [], store.refusedRecordsNow());
    assert.equal(isOut(store), true);
    assert.equal(marks().length, 1);
    store.applyPull(pull([row("a", 3)]), [], store.refusedRecordsNow());
    assert.equal(isOut(store), false);
    assert.deepEqual(marks(), []);
  });

  it("holds through a restore until the new copy brings it", () => {
    const { store, marks } = refused();
    store.beginSession("copy-1");
    store.beginSession("copy-2");
    assert.equal(isOut(store), true);
    store.applyPull(pull([row("a")]), [], store.refusedRecordsNow());
    assert.equal(isOut(store), false);
    assert.deepEqual(marks(), []);
  });

  it("keeps no mark for a record this phone has no copy of, past the next pull", () => {
    const { store, marks } = refused();
    store.refuseRecord(SITE, TABLE, "elsewhere");
    assert.equal(isOut(store, "elsewhere"), true);
    assert.equal(marks().length, 2, "a page on its way could bring it");
    store.applyPull(pull([], { more: true }), [], store.refusedRecordsNow());
    assert.equal(marks().length, 2);
    store.applyPull(pull([]), [], store.refusedRecordsNow());
    assert.equal(marks().length, 1);
  });

  it("changes no row, queued change or file", () => {
    const { store, db } = opened(file());
    store.applyPull(pull([row("a")]));
    store.update(TABLE, "a", { title: "Edited here" });
    const held = () =>
      JSON.stringify([
        db.all("SELECT * FROM outbox"),
        db.all("SELECT * FROM server_record"),
        db.all("SELECT * FROM media_file"),
      ]);
    const before = held();
    store.refuseRecord(SITE, TABLE, "a");
    assert.equal(held(), before);
    store.confirmRecord(SITE, TABLE, "a");
    assert.equal(held(), before);
  });

  /** Hum's answer to the newest change: it can't take it. */
  const invalid = (store: DeviceStore, detail = "invalid") => {
    const change = store.outbox().at(-1)?.change;
    assert.ok(change);
    store.applyReceipts([
      {
        change_id: change.change_id,
        outcome: "refused",
        reason: "invalid",
        detail,
        version: null,
      },
    ] as never);
    return change;
  };

  it("holds a refused comment or edit from being sent again, and loses neither", () => {
    const { store } = opened(file());
    store.applyPull(pull([row("a")]));
    const comment = store.create("comment", SITE, {
      work_order_id: "a",
      body: "On my way",
      mentions: [],
      to_requester: false,
    });
    const posted = invalid(store);
    store.create("comment_version", SITE, {
      comment_id: comment.record_id,
      kind: "edit",
      body: "Nearly there",
      mentions: [],
    });
    const edited = invalid(store);
    store.refuseRecord(SITE, TABLE, "a");
    const before = JSON.stringify(store.outbox());
    for (const change of [posted, edited]) {
      assert.equal(store.holdsComment(change), true, change.table);
      assert.throws(() => store.resend(change.change_id, { body: "Again" }));
    }
    assert.equal(JSON.stringify(store.outbox()), before);
    store.confirmRecord(SITE, TABLE, "a");
    for (const change of [posted, edited])
      store.resend(change.change_id, { body: "Again" });
    assert.deepEqual(
      store
        .outbox()
        .filter((e) => e.change.resends)
        .map((e) => e.change.resends),
      [posted.change_id, edited.change_id],
    );
  });

  it("lets a held comment be discarded, and work that isn't a comment go again", () => {
    const { store } = opened(file());
    store.applyPull(pull([row("a")]));
    store.refuseRecord(SITE, TABLE, "a");
    store.update(TABLE, "a", { title: "Corrected job" });
    const order = invalid(store);
    assert.equal(store.holdsComment(order), false);
    store.resend(order.change_id, { title: "Corrected again" });
    store.create(
      "work_order_closeout",
      SITE,
      { problem: "Noise" },
      undefined,
      "a",
    );
    invalid(store);
    store.resendRefused("work_order_closeout", "a", { problem: "Belt noise" });
    store.command(TABLE, "a", { kind: "complete" });
    const complete = invalid(store);
    store.resendCommand(complete.change_id, { kind: "complete" });
    assert.equal(
      store.outbox().filter((e) => e.change.resends).length,
      3,
      "each of #1725's own ways",
    );
    store.confirmRecord(SITE, TABLE, "a");
    store.create("comment", SITE, { work_order_id: "a", body: "On my way" });
    const comment = invalid(store);
    store.refuseRecord(SITE, TABLE, "a");
    store.discard(comment.change_id);
    assert.ok(
      !store.notApplied().some((r) => r.change.change_id === comment.change_id),
    );
  });
});
