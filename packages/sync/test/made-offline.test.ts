import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, it, mock } from "node:test";
import {
  DeviceStore,
  SyncEngine,
  type Transport,
  TransportError,
} from "../src/device/index.ts";
import { nodeSqliteDriver } from "../src/device/node-sqlite.ts";
import type { Change, PushRequest, Receipt } from "../src/protocol.ts";

// When a queued change counts as made offline (#396). The rule, from the
// product lead: the phone heard nothing from Hum between making the change
// and its first upload try failing for lack of connection; when unclear, it
// errs toward offline. Any HTTP reply from Hum counts as heard; a timeout or
// a connection error doesn't. A store whose build never heard Hum keeps the
// rule from before #396. Case ids match the matrix in the PR.

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function phone(isOffline: () => boolean = () => false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-made-offline-"));
  dirs.push(dir);
  const file = path.join(dir, "device.sqlite");
  const store = DeviceStore.open(nodeSqliteDriver(file), isOffline);
  // A signed-in phone has pulled its sites before it holds any work.
  store.applyPull({ sites: [SITE], pages: [] });
  return {
    file,
    store,
    reopen(): DeviceStore {
      return DeviceStore.open(nodeSqliteDriver(file), isOffline);
    },
  };
}

const make = (store: DeviceStore, label: string) =>
  store.create("sync_probe", SITE, { label }).record_id;
const note = (store: DeviceStore, id: string, label: string) =>
  store.command("sync_probe", id, { kind: "note", label });

const applied = (c: Change): Receipt => ({
  change_id: c.change_id,
  outcome: "applied",
  record_version: 1,
  field_versions: {},
  conflicts: [],
});
const offline = () => Promise.reject(new TransportError("no connection"));
const emptyPull = async () => ({
  sites: [SITE],
  pages: [{ site_id: SITE, cursor: "c", more: false, rows: [] }],
});

/** Each push call takes the next step: answer, a TransportError, or hang. */
function hum(
  ...steps: Array<"answer" | "offline" | number | ((b: Change[]) => Receipt[])>
): Transport {
  return {
    async push({ changes }: PushRequest) {
      const step = steps.shift() ?? "offline";
      if (step === "offline") throw new TransportError("no connection");
      if (typeof step === "number")
        throw new TransportError(`answered ${step}`, step);
      return {
        receipts: step === "answer" ? changes.map(applied) : step(changes),
      };
    },
    pull: emptyPull,
  };
}

/** Uploads everything and returns each change's label and made_offline. */
async function sent(store: DeviceStore): Promise<Record<string, boolean>> {
  const seen: Record<string, boolean> = {};
  const answer: Transport = {
    async push({ changes }) {
      for (const c of changes)
        seen[String((c.fields as { label?: string }).label)] =
          c.made_offline === true;
      return { receipts: changes.map(applied) };
    },
    pull: emptyPull,
  };
  assert.equal(await new SyncEngine(store, answer).push(), true);
  return seen;
}

/** A save, a command held behind it, and a change on another record. */
function closeOutShape(store: DeviceStore) {
  const a = make(store, "save");
  note(store, a, "confirm");
  make(store, "complete");
}

describe("made offline (#396)", () => {
  it("C1: the phone knows it's offline when the change is made", async () => {
    const { store } = phone(() => true);
    closeOutShape(store);
    assert.deepEqual(await sent(store), {
      save: true,
      confirm: true,
      complete: true,
    });
  });

  it("C2, C14: no connection on the first try marks the try and everything held behind it", async () => {
    const { store } = phone();
    closeOutShape(store);
    assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
    assert.deepEqual(await sent(store), {
      save: true,
      confirm: true,
      complete: true,
    });
  });

  it("C3: the first try reaches Hum", async () => {
    const { store } = phone();
    closeOutShape(store);
    assert.deepEqual(await sent(store), {
      save: false,
      confirm: false,
      complete: false,
    });
  });

  it("C4, C18: a reply lost with nothing heard marks work made during the try", async () => {
    const { store } = phone();
    make(store, "first");
    let lose = () => {};
    const t: Transport = {
      push: () =>
        new Promise((_, reject) => {
          lose = () => reject(new TransportError("reply lost"));
        }),
      pull: emptyPull,
    };
    const pushing = new SyncEngine(store, t).push();
    make(store, "during");
    lose();
    assert.equal(await pushing, false);
    assert.equal((await sent(store)).during, true);
  });

  it("C5a: a pull applied before a lost reply ends keeps work made during the try online", async () => {
    const { store } = phone();
    make(store, "first");
    let lose = () => {};
    const t: Transport = {
      push: () =>
        new Promise((_, reject) => {
          lose = () => reject(new TransportError("reply lost"));
        }),
      pull: emptyPull,
    };
    const engine = new SyncEngine(store, t);
    const pushing = engine.push();
    make(store, "during");
    assert.equal(await engine.pull(), true);
    lose();
    assert.equal(await pushing, false);
    assert.equal((await sent(store)).during, false);
  });

  it("C5b: work held behind a try whose reply was lost is offline, even when a pull follows", async () => {
    const { store } = phone();
    closeOutShape(store);
    // The try times out with nothing heard: the save and the work held
    // behind it had no word from Hum before their first try failed.
    assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
    assert.equal(await new SyncEngine(store, hum()).pull(), true);
    assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
    assert.deepEqual(await sent(store), {
      save: true,
      confirm: true,
      complete: true,
    });
  });

  it("C6: a pull applied before the first try keeps every change online, the tried one too", async () => {
    const { store } = phone();
    closeOutShape(store);
    assert.equal(await new SyncEngine(store, hum()).pull(), true);
    assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
    assert.deepEqual(await sent(store), {
      save: false,
      confirm: false,
      complete: false,
    });
  });

  it("C7: Hum's answer survives a restart", async () => {
    const p = phone();
    closeOutShape(p.store);
    assert.equal(await new SyncEngine(p.store, hum()).pull(), true);
    p.store.close();
    const store = p.reopen();
    assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
    assert.deepEqual(await sent(store), {
      save: false,
      confirm: false,
      complete: false,
    });
  });

  for (const [id, step] of [
    ["C8", -60_000],
    ["C9", 3_600_000],
  ] as const) {
    it(`${id}: the clock stepping ${step < 0 ? "back" : "forward"} changes nothing`, async () => {
      const start = Date.now();
      mock.timers.enable({ apis: ["Date"], now: start });
      try {
        const { store } = phone();
        closeOutShape(store);
        mock.timers.setTime(start + step);
        assert.equal(await new SyncEngine(store, hum()).pull(), true);
        assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
        assert.deepEqual(await sent(store), {
          save: false,
          confirm: false,
          complete: false,
        });
      } finally {
        mock.timers.reset();
      }
    });
  }

  for (const status of [503, 401]) {
    it(`C10: an HTTP ${status} on a try counts as heard`, async () => {
      const { store } = phone();
      closeOutShape(store);
      const engine = new SyncEngine(store, hum(status, "offline"));
      assert.equal(await engine.push(), false);
      assert.equal(await engine.push(), false);
      assert.deepEqual(await sent(store), {
        save: false,
        confirm: false,
        complete: false,
      });
    });
  }

  it("C11: a pull answered with an HTTP error counts as heard", async () => {
    const { store } = phone();
    closeOutShape(store);
    const t: Transport = {
      push: offline,
      pull: () => Promise.reject(new TransportError("answered 500", 500)),
    };
    assert.equal(await new SyncEngine(store, t).pull(), false);
    assert.equal(await new SyncEngine(store, t).push(), false);
    assert.deepEqual(await sent(store), {
      save: false,
      confirm: false,
      complete: false,
    });
  });

  it("C12: a partly answered try keeps the unanswered changes online", async () => {
    const { store } = phone();
    make(store, "a");
    make(store, "b");
    const firstOnly = (b: Change[]) => b.slice(0, 1).map(applied);
    assert.equal(
      await new SyncEngine(store, hum(firstOnly, "offline")).push(),
      false,
    );
    assert.equal((await sent(store)).b, false);
  });

  it("C13: a later batch that finds no connection keeps changes made before the first answer online", async () => {
    const { store } = phone();
    make(store, "a");
    make(store, "b");
    assert.equal(
      await new SyncEngine(store, hum("answer", "offline"), 1).push(),
      false,
    );
    assert.equal((await sent(store)).b, false);
  });

  it("C15: an app killed mid-send with nothing heard counts as offline", async () => {
    const p = phone();
    make(p.store, "a");
    const [queued] = p.store.oldestQueuedPerRecord(50);
    assert.ok(queued);
    p.store.markUploading([queued.change_id]);
    p.store.close();
    const store = p.reopen();
    assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
    assert.equal((await sent(store)).a, true);
  });

  it("C17: work made during a try Hum answers stays online", async () => {
    const { store } = phone();
    make(store, "a");
    let answer = (_: Receipt[]) => {};
    let calls = 0;
    const t: Transport = {
      push: ({ changes }) => {
        if (calls++ > 0) return offline();
        return new Promise((resolve) => {
          answer = () => resolve({ receipts: changes.map(applied) });
        });
      },
      pull: emptyPull,
    };
    const pushing = new SyncEngine(store, t).push();
    make(store, "during");
    answer([]);
    assert.equal(await pushing, false);
    assert.equal((await sent(store)).during, false);
  });

  it("C19: a file part reply counts as heard", async () => {
    const { store } = phone();
    const { media_id } = store.attachMedia({
      siteId: SITE,
      recordTable: "work_order",
      recordId: "5a1e0000-0000-4000-8000-000000001039",
      path: "/nowhere.jpg",
      fields: {
        kind: "photo",
        mime_type: "image/jpeg",
        byte_size: 10,
        part_size: 65_536,
        part_count: 1,
        duration_ms: null,
        digest: "0".repeat(64),
      },
    });
    const media = {
      mediaParts: async () => ({
        received: [0],
        verified_at: "2026-12-07T15:00:00.000Z",
      }),
      putMediaPart: () => Promise.reject(new Error("not needed")),
    };
    const engine = new SyncEngine(store, hum("answer"), 50, {
      transport: media,
      readPart: () => Promise.reject(new Error("not needed")),
    });
    assert.equal(await engine.push(), true);
    make(store, "a");
    assert.equal(await engine.uploadMedia(), true);
    assert.equal(store.mediaInFlight(), 0, media_id);
    assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
    assert.equal((await sent(store)).a, false);
  });

  it("C20: a store whose build never heard Hum keeps the earlier rule", async () => {
    const p = phone();
    closeOutShape(p.store);
    assert.equal(await new SyncEngine(p.store, hum()).pull(), true);
    p.store.close();
    const raw = new DatabaseSync(p.file);
    raw.exec("DELETE FROM sync_meta WHERE key = 'answered_seq'");
    raw.close();
    const store = p.reopen();
    assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
    assert.deepEqual(await sent(store), {
      save: true,
      confirm: false,
      complete: false,
    });
  });

  it("C21: once this build hears Hum, the new rule applies to new work", async () => {
    const p = phone();
    make(p.store, "old");
    p.store.close();
    const raw = new DatabaseSync(p.file);
    raw.exec("DELETE FROM sync_meta WHERE key = 'answered_seq'");
    raw.close();
    const store = p.reopen();
    assert.equal(await new SyncEngine(store, hum()).pull(), true);
    closeOutShape(store);
    assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
    assert.deepEqual(await sent(store), {
      old: false,
      save: true,
      confirm: true,
      complete: true,
    });
  });

  it("C22: a try stopped by sign-out marks nothing", async () => {
    const p = phone();
    make(p.store, "a");
    const stop = new AbortController();
    const t: Transport = {
      push: () => {
        stop.abort();
        return offline();
      },
      pull: emptyPull,
    };
    assert.equal(await new SyncEngine(p.store, t).push(stop.signal), false);
    // Sign-out closes the store; the next one sends the change again.
    p.store.close();
    assert.equal((await sent(p.reopen())).a, false);
  });

  it("C23: a corrected resend is judged like any new change", async () => {
    const { store } = phone();
    make(store, "a");
    const refuse = (b: Change[]) =>
      b.map((c) => ({
        change_id: c.change_id,
        outcome: "refused" as const,
        reason: "invalid" as const,
      }));
    assert.equal(await new SyncEngine(store, hum(refuse)).push(), true);
    const [entry] = store.outbox();
    assert.ok(entry);
    store.resend(entry.change.change_id, { label: "resent" });
    assert.equal(await new SyncEngine(store, hum("offline")).push(), false);
    assert.equal((await sent(store)).resent, true);
  });
});
