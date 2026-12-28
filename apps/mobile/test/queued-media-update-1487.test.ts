import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MEDIA_PART_BYTES } from "@hum/session";
import {
  type DeviceStore,
  type MediaTransport,
  pruneVerifiedFiles,
  uploadMedia,
} from "@hum/sync/device";
import { mediaFolderName } from "../src/sync/person-store.ts";
import { installAt, Paths } from "./ios-container.ts";

const hooks = registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "expo-file-system" || specifier === "expo-sqlite"
      ? {
          url: new URL("./ios-container.ts", import.meta.url).href,
          shortCircuit: true,
        }
      : next(specifier, context),
});
const [{ openPhoneStore }, files, { prepareReportPhotos }] = await Promise.all([
  import("../src/sync/index.ts"),
  import("../src/work-orders/media-files.ts"),
  import("../src/requests/report-media.ts"),
]).finally(() => hooks.deregister());

const SERVER = "https://hum.example.com";
const DANA = "0d9c8b7a-6f5e-4d3c-8b2a-1f0d7c3b9a01";
const SAM = "1e2d3c4b-5a69-4788-9a0b-1c2d3e4f5a6b";
const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const ORDER = "4e5f6071-8293-4a41-b5c6-d7e8f9012345";
const PURCHASE = "5e5f6071-8293-4a41-b5c6-d7e8f9012345";
const REPORT = "7e5f6071-8293-4a41-b5c6-d7e8f9012345";
const LIMIT = {
  name: "Dallas Plant 02",
  max_file_bytes: 100 * MEDIA_PART_BYTES,
  time_zone: "UTC",
};

let root: string;
let store: DeviceStore;
const update = () => {
  store.close();
  installAt(root, randomUUID().toUpperCase());
  store = openPhoneStore(SERVER, DANA);
};
const media = (person = DANA) =>
  `${Paths.document.uri}${mediaFolderName(SERVER, person)}`;

beforeEach(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-update-"));
  root = path.join(dir, "Containers/Data/Application");
  Paths.document.uri = "";
  installAt(root, randomUUID().toUpperCase());
  store = openPhoneStore(SERVER, DANA);
});
afterEach(() => {
  store.close();
  fs.rmSync(path.resolve(root, "../../.."), { recursive: true, force: true });
});

function captured(name: string) {
  const bytes = new Uint8Array(randomBytes(MEDIA_PART_BYTES + 5));
  const file = path.join(path.resolve(root, "../../.."), name);
  fs.writeFileSync(file, bytes);
  return { uri: pathToFileURL(file).href, bytes: sha(bytes) };
}

async function attach(kind: "photo" | "recording" = "photo") {
  const taken = captured(
    kind === "photo" ? `${randomUUID()}.jpg` : `recording-${randomUUID()}.m4a`,
  );
  const result = await files.attachFile(
    store,
    SERVER,
    DANA,
    {
      siteId: SITE,
      workOrderId: ORDER,
      kind,
      uri: taken.uri,
      durationMs: kind === "photo" ? null : 4200,
    },
    LIMIT,
  );
  assert.ok(result.ok);
  return { id: result.media_id, bytes: taken.bytes };
}

const item = (id: string, table = "work_order", record = ORDER) => {
  const found = store.mediaOn(table, record).find((m) => m.id === id);
  assert.ok(found);
  return found;
};
/** A digest, so a failure prints one line and not two megabytes. */
const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const shaAt = (uri: string | null | undefined) => {
  assert.ok(uri);
  const file = fileURLToPath(uri);
  return fs.existsSync(file) ? sha(fs.readFileSync(file)) : "no file";
};

/** Hum accepts every waiting change, and gives the media rows it now holds. */
function detailsAccepted(...held: string[]) {
  store.applyReceipts(
    store.unansweredChanges(50).map((change) => ({
      change_id: change.change_id,
      outcome: "applied" as const,
      record_version: 1,
      field_versions: {},
      conflicts: [],
    })),
  );
  if (held.length)
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c1",
          more: false,
          rows: held.map((id) => ({
            table: "media",
            row: { id, site_id: SITE, version: 1, field_versions: {} },
          })),
        },
      ],
    });
}

function hum() {
  const parts = new Map<string, Uint8Array[]>();
  const transport: MediaTransport = {
    async mediaParts(id) {
      return { received: [...(parts.get(id) ?? []).keys()], verified_at: null };
    },
    async putMediaPart(id, index, bytes) {
      const held = parts.get(id) ?? [];
      parts.set(id, held);
      held[index] = bytes;
      return {
        received: [...held.keys()],
        verified_at: held.length === 2 ? "2026-12-28T10:00:00.000Z" : null,
      };
    },
  };
  return {
    upload: () => uploadMedia(store, transport, files.readPart),
    received: (id: string) => sha(Buffer.concat(parts.get(id) ?? [])),
    asked: () => [...parts.keys()],
  };
}

describe("queued photos and recordings after an iOS update moves the app (#1487)", () => {
  for (const kind of ["photo", "recording"] as const)
    it(`shows, sends and then deletes a ${kind} saved before the update`, async () => {
      const { id, bytes } = await attach(kind);
      update();
      assert.equal(shaAt(item(id).path), bytes);
      detailsAccepted();
      await pruneVerifiedFiles(store, files.deleteFile);
      const kept = item(id).path;
      assert.equal(shaAt(kept), bytes);

      const server = hum();
      await server.upload();
      assert.equal(server.received(id), bytes);
      assert.equal(item(id).verified, true);
      await pruneVerifiedFiles(store, files.deleteFile);
      assert.equal(fs.existsSync(fileURLToPath(kept ?? "")), false);
      assert.equal(item(id).path, null);
    });

  for (const durationMs of [undefined, 4200])
    it(`sends a purchase comment's ${durationMs ? "recording" : "photo"}`, async () => {
      const taken = captured("purchase");
      assert.equal(
        await files.keepPurchaseCommentPhoto(
          store,
          SERVER,
          DANA,
          SITE,
          PURCHASE,
          "Box arrived open",
          taken.uri,
          LIMIT,
          () => true,
          undefined,
          durationMs,
        ),
        "",
      );
      const [comment] = store.unansweredChanges(1);
      assert.ok(comment);
      const [photo] = comment.fields.photos as { id: string }[];
      assert.ok(photo);
      update();
      detailsAccepted(photo.id);
      const server = hum();
      await server.upload();
      assert.equal(server.received(photo.id), taken.bytes);
    });

  it("shows a report's kept photos, and deletes them when it is discarded", async () => {
    const taken = captured("report.jpg");
    const prepared = await prepareReportPhotos(
      SERVER,
      DANA,
      [taken.uri],
      LIMIT,
    );
    assert.ok("photos" in prepared);
    store.keepRequestCopy(
      SITE,
      REPORT,
      { label_token: "HUM-A-1", description: "Leak" },
      prepared.photos,
    );
    update();
    const [shown] = store.requestCopies()[0]?.paths ?? [];
    assert.equal(shaAt(shown), taken.bytes);
    store.discardRequestCopy(REPORT);
    await pruneVerifiedFiles(store, files.deleteFile);
    assert.equal(fs.existsSync(fileURLToPath(shown ?? "")), false);
  });

  it("sends an offline report's photo", async () => {
    const taken = captured("report.jpg");
    const prepared = await prepareReportPhotos(
      SERVER,
      DANA,
      [taken.uri],
      LIMIT,
    );
    assert.ok("photos" in prepared);
    store.saveRequest(SITE, REPORT, prepared.photos, {
      label_token: "HUM-A-1",
      description: "Leak",
    });
    update();
    detailsAccepted();
    const server = hum();
    await server.upload();
    assert.equal(server.received(prepared.photos[0]?.id ?? ""), taken.bytes);
  });

  it("keeps a file through several updates before it is sent", async () => {
    const { id, bytes } = await attach();
    update();
    update();
    detailsAccepted();
    const server = hum();
    await server.upload();
    assert.equal(server.received(id), bytes);
  });

  it("sends a file an earlier version called missing after an update", async () => {
    const { id, bytes } = await attach();
    detailsAccepted();
    store.mediaEnded(id, "failed", "file_missing");
    update();
    assert.equal(item(id).failure, null);
    const server = hum();
    await server.upload();
    assert.equal(server.received(id), bytes);
  });

  it("leaves a file that changed in Needs review", async () => {
    const { id, bytes } = await attach();
    detailsAccepted();
    store.mediaEnded(id, "failed", "file_changed");
    update();
    assert.equal(item(id).failure, "file_changed");
    assert.equal(shaAt(item(id).path), bytes);
  });

  it("still says a deleted file is missing, and sends nothing for it", async () => {
    const { id } = await attach();
    const before = item(id).path;
    fs.unlinkSync(fileURLToPath(before ?? ""));
    // The same name in another person's folder is another person's file.
    const other = fileURLToPath(media(SAM));
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, path.basename(before ?? "")), "Sam's");
    update();
    assert.equal(item(id).path, before);
    detailsAccepted();
    const server = hum();
    await server.upload();
    assert.deepEqual(server.asked(), []);
    assert.equal(item(id).failure, "file_missing");
  });

  it("moves no path outside this person's own media folder", async () => {
    const before = media();
    const outside = [
      `${media(SAM)}/photo.jpg`,
      `${Paths.document.uri}${mediaFolderName("https://other.example.com", DANA)}/photo.jpg`,
      `${Paths.document.uri}photo.jpg`,
      `${before}/../photo.jpg`,
      `${before}/%2e%2e%2fphoto.jpg`,
      `${before}/%2E%2E`,
      `${before}/inner/photo.jpg`,
      `${before}/photo.jpg?x`,
      `${before}/%E0%A4%A`,
      `${before}/`,
      `${before.replace("/Documents/", "/Library/Caches/")}/photo.jpg`,
      `${before.replace("file://", "content://")}/photo.jpg`,
      "photo.jpg",
    ];
    const ids = outside.map(
      (uri) =>
        store.attachMedia({
          siteId: SITE,
          recordTable: "work_order",
          recordId: ORDER,
          path: uri,
          fields: {
            kind: "photo",
            mime_type: "image/jpeg",
            byte_size: 5,
            part_size: MEDIA_PART_BYTES,
            part_count: 1,
            duration_ms: null,
            digest: "ab".repeat(32),
          },
        }).media_id,
    );
    for (const folder of [media(), `${media()}/inner`, media(SAM)]) {
      fs.mkdirSync(fileURLToPath(folder), { recursive: true });
      fs.writeFileSync(path.join(fileURLToPath(folder), "photo.jpg"), "bytes");
    }
    fs.writeFileSync(fileURLToPath(`${Paths.document.uri}photo.jpg`), "bytes");
    update();
    assert.deepEqual(
      ids.map((id) => item(id).path),
      outside,
    );
  });

  it("changes no path where the app's folder never moves", async () => {
    store.close();
    const documents = path.join(path.resolve(root, "../../.."), "files");
    fs.mkdirSync(documents);
    Paths.document.uri = `${pathToFileURL(documents).href}/`;
    store = openPhoneStore(SERVER, DANA);
    const { id, bytes } = await attach();
    const before = item(id).path;
    store.close();
    store = openPhoneStore(SERVER, DANA);
    assert.equal(item(id).path, before);
    assert.equal(shaAt(before), bytes);
  });
});
