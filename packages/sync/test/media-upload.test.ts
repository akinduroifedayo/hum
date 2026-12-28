import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  DeviceStore,
  type MediaParts,
  type MediaTransport,
  pruneVerifiedFiles,
  SyncEngine,
  type Transport,
  TransportError,
  uploadMedia,
} from "../src/device/index.ts";
import { nodeSqliteDriver } from "../src/device/node-sqlite.ts";
import type {
  Change,
  PullResponse,
  Receipt,
  ServerRow,
} from "../src/protocol.ts";
import { mediaDigest, sha256 } from "../src/sha256.ts";

const SITE = "11111111-1111-4111-8111-111111111111";
const ORDER = "22222222-2222-4222-8222-222222222222";
const PART = 64 * 1024;

/** Hum as far as a phone's media sees it: details by sync, bytes by part, verified by digest. */
class FakeHum implements Transport, MediaTransport {
  readonly media = new Map<string, Change>();
  readonly parts = new Map<string, Map<number, string>>();
  readonly verified = new Map<string, string>();
  readonly gone = new Set<string>();
  /** WO rule 20: files a Supervisor marked Missing, cleared when they verify. */
  readonly missing = new Set<string>();
  readonly sent: Array<[string, number]> = [];
  refuseCreates = false;
  offline = false;
  loseNextPartReply = false;

  async push({ changes }: { changes: Change[] }) {
    if (this.offline) throw new TransportError("offline");
    const receipts: Receipt[] = changes.map((c) => {
      if (this.refuseCreates)
        return {
          change_id: c.change_id,
          outcome: "refused",
          reason: "invalid",
          detail: "file_too_large",
        };
      this.media.set(c.record_id, c);
      return {
        change_id: c.change_id,
        outcome: "applied",
        record_version: 1,
        field_versions: {},
        conflicts: [],
      };
    });
    return { receipts };
  }

  async pull(): Promise<PullResponse> {
    if (this.offline) throw new TransportError("offline");
    const rows = [...this.media.values()].map((c) => ({
      table: "media",
      row: {
        ...c.fields,
        id: c.record_id,
        site_id: c.site_id,
        version: this.verified.has(c.record_id) ? 2 : 1,
        field_versions: {},
        verified_at: this.verified.get(c.record_id) ?? null,
        purged_at: null,
        deleted_at: this.gone.has(c.record_id) ? "2026-12-04T00:00:00Z" : null,
        ...(this.missing.has(c.record_id) && {
          missing_at: "2026-12-05T09:00:00Z",
          missing_by: "sam",
          missing_by_name: "Sam Kim",
          missing_by_role: "Supervisor",
          missing_reason: "Phone lost on the line",
        }),
      } as ServerRow,
    }));
    return {
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c",
          rows: [...orderRow(), ...rows],
          more: false,
        },
      ],
    };
  }

  private answer(id: string): MediaParts {
    return {
      received: [...(this.parts.get(id)?.keys() ?? [])].sort((a, b) => a - b),
      verified_at: this.verified.get(id) ?? null,
    };
  }

  async mediaParts(id: string): Promise<MediaParts> {
    if (this.offline) throw new TransportError("offline");
    if (this.gone.has(id)) throw new TransportError("gone", 410, "media_gone");
    if (!this.media.has(id))
      throw new TransportError("unknown", 409, "media_unknown");
    return this.answer(id);
  }

  async putMediaPart(
    id: string,
    index: number,
    bytes: Uint8Array,
    hash: string,
  ) {
    if (this.offline) throw new TransportError("offline");
    const change = this.media.get(id);
    if (!change) throw new TransportError("unknown", 409, "media_unknown");
    assert.equal(createHash("sha256").update(bytes).digest("hex"), hash);
    this.sent.push([id, index]);
    const held = this.parts.get(id) ?? new Map<number, string>();
    this.parts.set(id, held);
    held.set(index, hash);
    if (held.size === change.fields.part_count && !this.verified.has(id)) {
      const digest = mediaDigest(
        [...held.entries()]
          .sort(([a], [b]) => a - b)
          .map(([, h]) => Buffer.from(h, "hex")),
      );
      if (digest !== change.fields.digest)
        throw new TransportError("digest", 422, "media_digest_mismatch");
      this.verified.set(id, "2026-12-03T11:30:00.000Z");
      this.missing.delete(id);
    }
    if (this.loseNextPartReply) {
      this.loseNextPartReply = false;
      throw new TransportError("reply lost");
    }
    return this.answer(id);
  }
}

function orderRow() {
  return [
    {
      table: "work_order",
      row: {
        id: ORDER,
        site_id: SITE,
        version: 1,
        field_versions: {},
        title: "Air leak at manifold",
        status: "in_progress",
      } as ServerRow,
    },
  ];
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    fs.rmSync(dir, { recursive: true, force: true });
});

function phone(hum: FakeHum) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-media-"));
  dirs.push(dir);
  const dbPath = path.join(dir, "phone.sqlite");
  const readPart = async (file: string, offset: number, length: number) => {
    const handle = await fs.promises.open(file, "r");
    try {
      const out = new Uint8Array(length);
      const { bytesRead } = await handle.read(out, 0, length, offset);
      return out.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  };
  const deleted: string[] = [];
  const deleteFile = async (file: string) => {
    deleted.push(file);
    await fs.promises.rm(file, { force: true });
  };
  const open = () => {
    const store = DeviceStore.open(nodeSqliteDriver(dbPath));
    return {
      store,
      engine: new SyncEngine(store, hum, 50, {
        transport: hum,
        readPart,
        deleteFile,
      }),
    };
  };
  const device = { ...open(), dir, deleted, deleteFile };
  return {
    device,
    restart() {
      device.store.close();
      Object.assign(device, open());
    },
    /** Takes a file of `size` bytes and attaches it to the work order. */
    take(size: number, digest?: string, peaks?: number[]) {
      const bytes = randomBytes(size);
      const extension = peaks ? "m4a" : "jpg";
      const file = path.join(
        dir,
        `${randomBytes(6).toString("hex")}.${extension}`,
      );
      fs.writeFileSync(file, bytes);
      const parts: Uint8Array[] = [];
      for (let at = 0; at < size; at += PART)
        parts.push(bytes.subarray(at, at + PART));
      const { media_id } = device.store.attachMedia({
        siteId: SITE,
        recordTable: "work_order",
        recordId: ORDER,
        path: file,
        fields: {
          kind: peaks ? "recording" : "photo",
          mime_type: peaks ? "audio/mp4" : "image/jpeg",
          byte_size: size,
          part_size: PART,
          part_count: parts.length,
          duration_ms: peaks ? 4_000 : null,
          digest: digest ?? mediaDigest(parts.map((p) => sha256(p))),
          ...(peaks ? { peaks } : {}),
        },
      });
      return { id: media_id, file };
    },
  };
}

const orderView = (store: DeviceStore) =>
  store.recordsWithSync("work_order").find((v) => v.record.id === ORDER);

describe("a phone's photos and recordings (#160, WO rule 20)", () => {
  for (const outcome of ["merged", "late"] as const) {
    it(`keeps an unverified recording after a ${outcome} receipt across restore (#1487)`, async () => {
      const hum = new FakeHum();
      const p = phone(hum);
      const { store } = p.device;
      store.beginSession("original");
      const peaks = Array.from({ length: 48 }, () => 0.25);
      const { id } = p.take(PART + 9, undefined, peaks);
      const change = store.unansweredChanges(1)[0];
      assert.ok(change);
      store.applyReceipts([
        {
          change_id: change.change_id,
          outcome,
          review_id: "held",
          record_version: 1,
          field_versions: {},
          conflicts: [],
        },
      ]);
      store.beginSession("restored");
      p.restart();
      assert.deepEqual(p.device.store.unansweredChanges(1), [
        { ...change, before_restore: true },
      ]);
      assert.equal(p.device.store.mediaInFlight(), 1);
      assert.equal(p.device.store.mediaOn("work_order", ORDER)[0]?.id, id);
      await p.device.engine.syncUntilDrained();
      assert.ok(hum.verified.has(id));
      assert.deepEqual(hum.media.get(id)?.fields.peaks, peaks);
    });
  }

  it("shows the work order Uploading with its counts until Hum verifies every file, even with its fields synced", async () => {
    const hum = new FakeHum();
    const { device, take } = phone(hum);
    await device.engine.pull();
    assert.equal(orderView(device.store)?.sync, "synced");

    take(PART * 2 + 7);
    take(1000);
    assert.equal(orderView(device.store)?.sync, "saved_on_device");
    assert.deepEqual(orderView(device.store)?.media, { verified: 0, total: 2 });
    assert.equal(device.store.mediaInFlight(), 2);

    await device.engine.push();
    assert.equal(
      device.store.recordSyncState("work_order", ORDER),
      "uploading",
    );
    await device.engine.pull();
    assert.equal(orderView(device.store)?.sync, "uploading");

    await device.engine.uploadMedia();
    assert.equal(device.store.mediaInFlight(), 0);
    assert.deepEqual(orderView(device.store)?.media, { verified: 2, total: 2 });
    assert.equal(orderView(device.store)?.sync, "synced");
    await device.engine.pull();
    assert.equal(orderView(device.store)?.sync, "synced");
    assert.equal(hum.verified.size, 2);
  });

  it("stops holding the work order for a file marked Missing, except on the phone still sending it (WO rule 20)", async () => {
    const hum = new FakeHum();
    const uploader = phone(hum);
    const other = phone(hum);
    uploader.take(1000);
    await uploader.device.engine.push();
    await uploader.device.engine.uploadMedia();
    // The second file's details reach Hum; its bytes don't, yet.
    const lost = uploader.take(PART + 10).id;
    await uploader.device.engine.push();
    hum.missing.add(lost);
    await uploader.device.engine.pull();
    await other.device.engine.pull();

    const seen = other.device.store.mediaOn("work_order", ORDER);
    const marked = seen.find((m) => m.id === lost);
    assert.deepEqual(marked?.missing, {
      at: "2026-12-05T09:00:00.000Z",
      by: "sam",
      name: "Sam Kim",
      role: "Supervisor",
      reason: "Phone lost on the line",
    });
    assert.equal(marked?.sync, "synced");
    assert.equal(orderView(other.device.store)?.sync, "synced");
    assert.deepEqual(orderView(other.device.store)?.media, {
      verified: 1,
      total: 1,
    });

    // The phone that took it keeps sending it, and shows it on its way.
    const mine = uploader.device.store
      .mediaOn("work_order", ORDER)
      .find((m) => m.id === lost);
    assert.equal(mine?.missing?.name, "Sam Kim");
    assert.equal(mine?.sync, "uploading");
    assert.equal(orderView(uploader.device.store)?.sync, "uploading");
    assert.deepEqual(orderView(uploader.device.store)?.media, {
      verified: 1,
      total: 2,
    });
    assert.deepEqual(
      uploader.device.store.mediaToUpload().map((f) => f.media_id),
      [lost],
    );

    // It arrives: verified, the mark gone, on both phones.
    await uploader.device.engine.uploadMedia();
    await uploader.device.engine.pull();
    await other.device.engine.pull();
    for (const store of [uploader.device.store, other.device.store]) {
      const arrived = store
        .mediaOn("work_order", ORDER)
        .find((m) => m.id === lost);
      assert.equal(arrived?.verified, true);
      assert.equal(arrived?.missing, null);
      assert.deepEqual(orderView(store)?.media, { verified: 2, total: 2 });
      assert.equal(orderView(store)?.sync, "synced");
    }
  });

  it("resumes after a restart from the parts Hum holds, sending each part once more at most", async () => {
    const hum = new FakeHum();
    const p = phone(hum);
    const id = p.take(PART * 4).id;
    await p.device.engine.push();
    hum.loseNextPartReply = true;
    const realPut = hum.putMediaPart.bind(hum);
    let puts = 0;
    hum.putMediaPart = async (...args) => {
      if (++puts === 3) {
        hum.offline = true;
        throw new TransportError("app killed mid-part");
      }
      return realPut(...args);
    };
    assert.equal(await p.device.engine.uploadMedia(), false);
    p.restart();
    hum.offline = false;
    hum.putMediaPart = realPut;
    await p.device.engine.syncUntilDrained();
    assert.equal(hum.verified.has(id), true);
    assert.deepEqual(
      hum.sent.map(([, i]) => i),
      [0, 1, 2, 3],
      "the lost reply's part isn't sent again, and the cut one is",
    );
  });

  it("asks Hum to check a file again when every part is in but the reply that verified it was lost", async () => {
    const hum = new FakeHum();
    const p = phone(hum);
    const id = p.take(1000).id;
    await p.device.engine.push();
    hum.loseNextPartReply = true;
    assert.equal(await p.device.engine.uploadMedia(), false);
    assert.equal(p.device.store.mediaInFlight(), 1);
    await p.device.engine.uploadMedia();
    assert.equal(p.device.store.mediaInFlight(), 0);
    assert.equal(hum.sent.length, 1);
    assert.ok(hum.verified.has(id));
  });

  it("shows Needs review when the parts don't make the file it described, or Hum refused its details", async () => {
    const hum = new FakeHum();
    const p = phone(hum);
    await p.device.engine.pull();
    p.take(1000, "0".repeat(64));
    await p.device.engine.push();
    await p.device.engine.uploadMedia();
    const [item] = p.device.store.mediaOn("work_order", ORDER);
    assert.equal(item?.sync, "needs_review");
    assert.equal(item?.failure, "media_digest_mismatch");
    assert.equal(orderView(p.device.store)?.sync, "needs_review");
    assert.equal(p.device.store.mediaInFlight(), 0);

    const refused = phone(new FakeHum());
    refused.device.engine = new SyncEngine(
      refused.device.store,
      Object.assign(new FakeHum(), { refuseCreates: true }),
    );
    await refused.device.engine.pull().catch(() => {});
    refused.take(10);
    await refused.device.engine.push();
    const [held] = refused.device.store.mediaOn("work_order", ORDER);
    assert.equal(held?.sync, "needs_review");
    assert.equal(held?.refusal?.detail, "file_too_large");
    assert.equal(refused.device.store.mediaToUpload().length, 0);
    assert.equal(refused.device.store.mediaInFlight(), 0);
  });

  it("stops counting a file Hum no longer keeps", async () => {
    const hum = new FakeHum();
    const p = phone(hum);
    await p.device.engine.pull();
    const id = p.take(1000).id;
    await p.device.engine.push();
    hum.gone.add(id);
    assert.equal(await p.device.engine.uploadMedia(), true);
    assert.equal(p.device.store.mediaInFlight(), 0);
    assert.equal(p.device.store.mediaOn("work_order", ORDER).length, 0);
    assert.equal(orderView(p.device.store)?.media, null);
  });

  it("waits with no connection, keeping the file for the next round", async () => {
    const hum = new FakeHum();
    const p = phone(hum);
    p.take(1000);
    await p.device.engine.push();
    hum.offline = true;
    assert.equal(await p.device.engine.uploadMedia(), false);
    assert.equal(p.device.store.mediaInFlight(), 1);
    hum.offline = false;
    await p.device.engine.syncUntilDrained();
    assert.equal(p.device.store.mediaInFlight(), 0);
  });
});

describe("a phone's copy of a file Hum verified (#282)", () => {
  const item = (store: DeviceStore, id: string) =>
    store.mediaOn("work_order", ORDER).find((m) => m.id === id);

  it("deletes the copy once Hum verifies the whole file, and reads it from Hum after", async () => {
    const hum = new FakeHum();
    const p = phone(hum);
    const sent = p.take(PART + 10);
    await p.device.engine.push();
    // Its details haven't reached Hum yet.
    const waiting = p.take(1000);
    assert.equal(await p.device.engine.uploadMedia(), true);

    assert.ok(hum.verified.has(sent.id));
    assert.equal(fs.existsSync(sent.file), false);
    assert.equal(item(p.device.store, sent.id)?.path, null);
    assert.equal(item(p.device.store, sent.id)?.verified, true);
    assert.equal(fs.existsSync(waiting.file), true);
    assert.equal(item(p.device.store, waiting.id)?.path, waiting.file);
  });

  it("keeps the copy of a file Hum hasn't verified", async () => {
    const hum = new FakeHum();
    const p = phone(hum);
    const bad = p.take(1000, "0".repeat(64));
    const cut = p.take(PART * 2);
    await p.device.engine.push();
    let puts = 0;
    const realPut = hum.putMediaPart.bind(hum);
    hum.putMediaPart = async (...args) => {
      if (args[0] === cut.id && ++puts === 2) {
        hum.offline = true;
        throw new TransportError("offline");
      }
      return realPut(...args);
    };
    assert.equal(await p.device.engine.uploadMedia(), false);

    assert.deepEqual(p.device.deleted, []);
    for (const { id, file } of [bad, cut]) {
      assert.equal(fs.existsSync(file), true);
      assert.equal(item(p.device.store, id)?.path, file);
      assert.equal(item(p.device.store, id)?.verified, false);
    }
  });

  it("finishes after a crash between deleting the copy and forgetting it, and does nothing more on a rerun", async () => {
    const hum = new FakeHum();
    const p = phone(hum);
    const { id, file } = p.take(1000);
    await p.device.engine.push();
    // Verified, then the copy deleted and the app stopped before it forgot the path.
    await uploadOnly(p.device.store, hum, file);
    assert.equal(item(p.device.store, id)?.verified, true);
    fs.rmSync(file);

    await pruneVerifiedFiles(p.device.store, p.device.deleteFile);
    assert.equal(item(p.device.store, id)?.path, null);
    await pruneVerifiedFiles(p.device.store, p.device.deleteFile);
    assert.deepEqual(p.device.deleted, [file]);
  });

  it("keeps the copy for the next round when it can't be deleted", async () => {
    const hum = new FakeHum();
    const p = phone(hum);
    const { id, file } = p.take(1000);
    await p.device.engine.push();
    await uploadOnly(p.device.store, hum, file);

    await pruneVerifiedFiles(p.device.store, () =>
      Promise.reject(new Error("busy")),
    );
    assert.equal(item(p.device.store, id)?.path, file);
    await pruneVerifiedFiles(p.device.store, p.device.deleteFile);
    assert.equal(item(p.device.store, id)?.path, null);
    assert.equal(fs.existsSync(file), false);
  });

  it("forgets the verified copy's waveform even when the follow-up pull cannot run", async () => {
    const hum = new FakeHum();
    const p = phone(hum);
    const peaks = Array.from({ length: 48 }, () => 0.5);
    const { id, file } = p.take(1000, undefined, peaks);
    await p.device.engine.push();
    const storedFields = () =>
      p.device.store.outbox().find(({ change }) => change.record_id === id)
        ?.change.fields;
    assert.deepEqual(storedFields()?.peaks, peaks);
    await uploadOnly(p.device.store, hum, file);
    hum.offline = true;

    await pruneVerifiedFiles(p.device.store, p.device.deleteFile);

    assert.equal(storedFields()?.kind, "recording");
    assert.equal(storedFields()?.peaks, undefined);
    assert.equal(fs.existsSync(file), false);
  });
});

/** Uploads with no prune step, as a phone that stopped right after Hum verified. */
async function uploadOnly(store: DeviceStore, hum: FakeHum, file: string) {
  await uploadMedia(
    store,
    hum,
    async (_, offset, length) =>
      new Uint8Array(fs.readFileSync(file).subarray(offset, offset + length)),
  );
}
