import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  keepPictures,
  keptSlots,
  type PictureShelf,
  pictureFileName,
  picturesToKeep,
} from "../src/assets/pictures.ts";

// Main photos kept on the phone for the person's assigned work (#298).
// Sample: Dallas Plant 02, Dana Reyes on Crew A.

const SITE = "5a1e0000-0000-4000-8000-000000000001";
const LINE = "5a1e0000-0000-4000-8000-000000000002";
const CREW_A = "c4e00000-0000-4000-8000-00000000000a";
const DANA = "da0a0000-0000-4000-8000-000000000001";
const MARCO = "aa0c0000-0000-4000-8000-000000000002";
const SERVER = "https://hum.example.test";

const PUMP = "a5500000-0000-4000-8000-000000000001";
const CONVEYOR = "a5500000-0000-4000-8000-000000000002";
const PRESS = "a5500000-0000-4000-8000-000000000003";
const FILLER = "a5500000-0000-4000-8000-000000000004";
const PUMP_PHOTO = "f0700000-0000-4000-8000-000000000001";
const PUMP_PLATE = "f0700000-0000-4000-8000-000000000002";
const CONVEYOR_PHOTO = "f0700000-0000-4000-8000-000000000003";
const PRESS_PHOTO = "f0700000-0000-4000-8000-000000000004";
const FILLER_PHOTO = "f0700000-0000-4000-8000-000000000005";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const row = (
  table: string,
  version: number,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: { version, field_versions: {}, deleted_at: null, ...data },
});

const asset = (id: string, mainPhoto: Json, version = 1) =>
  row("asset", version, {
    id,
    site_id: SITE,
    location_id: LINE,
    parent_id: null,
    name: `Asset ${id.slice(-1)}`,
    code: `AST-000${id.slice(-1)}`,
    state: "in_service",
    asset_type_id: null,
    main_photo: mainPhoto,
  });

const order = (id: string, assetId: string, over: Record<string, Json>) =>
  row("work_order", 1, {
    id,
    site_id: SITE,
    asset_id: assetId,
    location_id: LINE,
    status: "scheduled",
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
    ...over,
  });

const photo = (id: string) => ({ kind: "media" as const, id });
type Photo = { kind: "media" | "document_version"; id: string };

/** Every file the phone keeps of one picture: its slots' squares and the photo. */
const keptFiles = (assetId: string, p: Photo) =>
  keptSlots.map((slot) => pictureFileName(assetId, p, slot));

function phone(): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-pictures-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c1",
        more: false,
        rows: [
          row("site_crew", 1, {
            id: CREW_A,
            site_id: SITE,
            name: "Crew A",
            shift_id: null,
            member_ids: [DANA, MARCO],
            archived_at: null,
          }),
          asset(PUMP, photo(PUMP_PHOTO)),
          asset(CONVEYOR, photo(CONVEYOR_PHOTO)),
          asset(PRESS, photo(PRESS_PHOTO)),
          asset(FILLER, photo(FILLER_PHOTO)),
          // Dana leads the pump job; Crew A holds the conveyor job.
          order("0d000000-0000-4000-8000-000000000001", PUMP, {
            lead_id: DANA,
          }),
          order("0d000000-0000-4000-8000-000000000002", CONVEYOR, {
            status: "in_progress",
            crew_id: CREW_A,
          }),
          // Someone else's work, and Dana's closed work, keep nothing.
          order("0d000000-0000-4000-8000-000000000003", PRESS, {
            lead_id: MARCO,
          }),
          order("0d000000-0000-4000-8000-000000000004", FILLER, {
            status: "closed",
            lead_id: DANA,
          }),
        ],
      },
    ],
  });
  return store;
}

/** A shelf in memory, and a Hum that serves each photo id's bytes. */
function harness(served: Map<string, Uint8Array> = new Map()) {
  const files = new Map<string, Uint8Array>();
  const asked: string[] = [];
  const shelf: PictureShelf = {
    names: () => [...files.keys()],
    write: async (name, bytes) => {
      files.set(name, bytes);
    },
    remove: (name) => {
      files.delete(name);
    },
  };
  const send = async (url: string, init: RequestInit) => {
    asked.push(url);
    assert.deepEqual(init.headers, { authorization: "Bearer phone-token" });
    const id = new URL(url).pathname.split("/").at(-1) ?? "";
    const bytes = served.get(id);
    return bytes
      ? new Response(new Uint8Array(bytes), { status: 200 })
      : new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
  };
  const run = (store: DeviceStore) =>
    keepPictures({
      store,
      personId: DANA,
      server: SERVER,
      token: "phone-token",
      send,
      shelf,
    });
  return { files, asked, run };
}

const bytes = (n: number) => new Uint8Array([n, n + 1, n + 2]);

describe("main photos kept for assigned work (#298)", () => {
  it("keeps one square per edge the phone's slots load, and the photo for the viewer (#349)", () => {
    const p = photo(PUMP_PHOTO);
    assert.equal(
      pictureFileName(PUMP, p, "header"),
      pictureFileName(PUMP, p, "card"),
    );
    assert.equal(
      pictureFileName(PUMP, p, "work"),
      pictureFileName(PUMP, p, "row"),
    );
    assert.equal(new Set(keptFiles(PUMP, p)).size, 4);
    assert.ok(keptFiles(PUMP, p).includes(pictureFileName(PUMP, p)));
  });

  it("keeps the main photos of open work the person leads or their crew holds, and no other", () => {
    assert.deepEqual(picturesToKeep(phone(), DANA), [
      { assetId: PUMP, photo: photo(PUMP_PHOTO) },
      { assetId: CONVEYOR, photo: photo(CONVEYOR_PHOTO) },
    ]);
  });

  it("downloads each one once, and keeps it across a restart with no signal", async () => {
    const store = phone();
    const hum = harness(
      new Map([
        [PUMP_PHOTO, bytes(1)],
        [CONVEYOR_PHOTO, bytes(2)],
        [PRESS_PHOTO, bytes(3)],
      ]),
    );
    await hum.run(store);
    assert.deepEqual(
      [...hum.files.keys()].sort(),
      [
        ...keptFiles(PUMP, photo(PUMP_PHOTO)),
        ...keptFiles(CONVEYOR, photo(CONVEYOR_PHOTO)),
      ].sort(),
    );
    const pump = `${SERVER}/api/assets/${PUMP}/main-photo/${PUMP_PHOTO}`;
    assert.deepEqual(
      hum.asked.filter((url) => url.startsWith(pump)),
      [`${pump}?size=144`, `${pump}?size=128`, `${pump}?size=96`, pump],
    );
    assert.equal(hum.asked.length, 8);

    hum.asked.length = 0;
    await hum.run(store);
    assert.deepEqual(hum.asked, []);
    assert.equal(hum.files.size, 8);
  });

  it("swaps a changed main photo and drops a cleared one on the next sync", async () => {
    const store = phone();
    const hum = harness(
      new Map([
        [PUMP_PHOTO, bytes(1)],
        [PUMP_PLATE, bytes(9)],
        [CONVEYOR_PHOTO, bytes(2)],
      ]),
    );
    await hum.run(store);
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c2",
          more: false,
          rows: [
            asset(PUMP, { kind: "document_version", id: PUMP_PLATE }, 2),
            asset(CONVEYOR, null, 2),
          ],
        },
      ],
    });
    await hum.run(store);
    assert.deepEqual(
      [...hum.files.keys()],
      keptFiles(PUMP, { kind: "document_version", id: PUMP_PLATE }),
    );
    for (const kept of hum.files.values()) assert.deepEqual(kept, bytes(9));
  });

  it("drops every kept photo of a site the phone no longer holds", async () => {
    const store = phone();
    const hum = harness(
      new Map([
        [PUMP_PHOTO, bytes(1)],
        [CONVEYOR_PHOTO, bytes(2)],
      ]),
    );
    await hum.run(store);
    assert.equal(hum.files.size, 8);
    store.applyPull({ sites: [], pages: [] });
    await hum.run(store);
    assert.equal(hum.files.size, 0);
  });

  it("keeps nothing Hum no longer serves under that id, and tries again after a lost connection", async () => {
    const store = phone();
    const hum = harness(new Map([[CONVEYOR_PHOTO, bytes(2)]]));
    await hum.run(store);
    assert.deepEqual(
      [...hum.files.keys()],
      keptFiles(CONVEYOR, photo(CONVEYOR_PHOTO)),
    );

    const files = new Map<string, Uint8Array>();
    await keepPictures({
      store: phone(),
      personId: DANA,
      server: SERVER,
      token: "phone-token",
      send: async () => {
        throw new TypeError("Network request failed");
      },
      shelf: {
        names: () => [...files.keys()],
        write: async (name, b) => {
          files.set(name, b);
        },
        remove: (name) => {
          files.delete(name);
        },
      },
    });
    assert.equal(files.size, 0);
  });
});
