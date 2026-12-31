import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inLocale, pseudo } from "@hum/i18n";
import {
  citesHeldPage,
  type DocumentFile,
  MEDIA_PART_BYTES,
  type PhoneDocuments,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import {
  type DocumentShelf,
  localFileFor,
  offlineWorkOrderDocuments,
  type PhoneCopy,
  phoneCopies,
  phoneCopyOf,
  retryPhoneCopies,
  showPhoneCopies,
} from "../src/documents/phone-copies.ts";
import { summaryShelf } from "../src/work-orders/similar-summary.ts";

// Copies of a work order's instructions and its asset's documents kept on
// the phone (#173, Doc rule 7). Sample: Dallas Plant 02, the pump job.

const SERVER = "https://hum.example.test";
const WORK_ORDER = "0d000000-0000-4000-8000-000000000001";
const LOTO = "d0c00000-0000-4000-8000-000000000001";
const LOTO_V1 = "5e000000-0000-4000-8000-000000000001";
const LOTO_V2 = "5e000000-0000-4000-8000-000000000002";
const MANUAL = "d0c00000-0000-4000-8000-000000000002";
const MANUAL_V3 = "5e000000-0000-4000-8000-000000000003";

const bytesOf = (size: number, seed: number) =>
  Uint8Array.from({ length: size }, (_, i) => (i * 7 + seed) % 251);

/** The digest Hum keeps: SHA-256 over each part's SHA-256. */
function digestOf(bytes: Uint8Array, partSize = MEDIA_PART_BYTES): string {
  const hashes: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += partSize)
    hashes.push(sha256(bytes.subarray(at, at + partSize)));
  return mediaDigest(hashes);
}

const fileOf = (
  id: string,
  number: number,
  bytes: Uint8Array,
  partSize = MEDIA_PART_BYTES,
) =>
  ({
    id,
    number,
    file_name: `file-${number}.pdf`,
    mime_type: "application/pdf",
    byte_size: bytes.length,
    verified_at: "2026-12-01T08:00:00.000Z",
    created_by_name: "Priya Shah",
    digest: digestOf(bytes, partSize),
    part_size: partSize,
  }) satisfies DocumentFile;

const kept = (documentId: string, file: DocumentFile) => ({
  version_id: file.id,
  document_id: documentId,
  file_name: file.file_name,
  mime_type: file.mime_type,
  byte_size: file.byte_size,
  digest: file.digest,
  part_size: file.part_size,
});

/** Hum's answer: the instruction issued with `issued`, and the pump manual kept on phones. */
function manifest(
  issued: DocumentFile,
  manual: DocumentFile,
  keep = [kept(LOTO, issued), kept(MANUAL, manual)],
): PhoneDocuments {
  return {
    work_orders: [
      {
        work_order_id: WORK_ORDER,
        site_id: "5a1e0000-0000-4000-8000-000000000001",
        view: {
          instructions: [
            {
              id: LOTO,
              title: "Lockout the pump",
              safety: false,
              archived_at: null,
              state: {
                kind: "issued",
                issued: { ...issued, approval: null },
                waiting: null,
              },
              open: { ...issued, approval: null },
              use_newest: null,
              status: ["Issued with work order"],
            },
          ],
          groups: [
            {
              source: "asset",
              documents: [
                {
                  id: MANUAL,
                  title: "Pump manual",
                  owner: {
                    kind: "asset",
                    id: "a5500000-0000-4000-8000-000000000001",
                    name: "Pump 4",
                  },
                  newest: manual,
                  open_notes: null,
                  archived_at: null,
                  keep_on_phones: true,
                },
              ],
            },
          ],
        },
      },
    ],
    keep,
  };
}

/** A folder in memory; `full` makes the next appends fail as a full phone does. */
function memoryShelf() {
  const files = new Map<string, Uint8Array>();
  const state = { full: false };
  const shelf: DocumentShelf = {
    names: () => [...files.keys()],
    text: (name) => {
      const bytes = files.get(name);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    write: async (name, bytes) => {
      files.set(name, bytes);
    },
    open(name) {
      const part = `${name}.part`;
      files.set(part, new Uint8Array());
      return {
        append: async (bytes) => {
          if (state.full)
            throw Object.assign(new Error("ENOSPC: no space left on device"), {
              code: "ENOSPC",
            });
          const had = files.get(part) ?? new Uint8Array();
          const joined = new Uint8Array(had.length + bytes.length);
          joined.set(had);
          joined.set(bytes, had.length);
          files.set(part, joined);
        },
        keep() {
          const whole = files.get(part);
          files.delete(part);
          if (whole) files.set(name, whole);
        },
        discard() {
          files.delete(part);
        },
      };
    },
    remove: (name) => {
      files.delete(name);
    },
    uri: (name) => (files.has(name) ? `file:///copies/${name}` : null),
  };
  return { files, shelf, state };
}

/**
 * A Hum that answers the manifest and serves each version's bytes by range.
 * `cut` drops the connection on that version's part; `down` drops every call.
 */
function hum(answer: () => PhoneDocuments) {
  const served = new Map<string, Uint8Array>();
  const asked: string[] = [];
  const net = {
    down: false,
    cut: null as null | { id: string; part: number },
    status: 200,
  };
  const send = async (url: string, init: RequestInit) => {
    asked.push(url);
    assert.equal(
      new Headers(init.headers).get("authorization"),
      "Bearer phone-token",
    );
    if (net.down) throw new TypeError("Network request failed");
    const path = new URL(url).pathname;
    if (path === "/api/phone-documents")
      return net.status === 200
        ? Response.json(answer())
        : Response.json({ error: "unavailable" }, { status: net.status });
    const id = decodeURIComponent(path.split("/").at(-2) ?? "");
    const bytes = served.get(id);
    if (!bytes) return Response.json({ error: "not_found" }, { status: 404 });
    const [, from, to] =
      /bytes=(\d+)-(\d+)/.exec(new Headers(init.headers).get("range") ?? "") ??
      [];
    const start = Number(from);
    if (net.cut?.id === id && net.cut.part === start / MEDIA_PART_BYTES)
      throw new TypeError("Network request failed");
    return new Response(bytes.slice(start, Number(to) + 1), { status: 206 });
  };
  const server = {
    served,
    asked,
    net,
    send,
    keep: (copies: ReturnType<typeof phoneCopies>) =>
      copies.keep({ server: SERVER, token: "phone-token", send: server.send }),
  };
  return server;
}

const loto1 = bytesOf(1000, 1);
const loto2 = bytesOf(1200, 2);
const manual3 = bytesOf(MEDIA_PART_BYTES * 2 + MEDIA_PART_BYTES / 2, 3);
const LOTO_1 = fileOf(LOTO_V1, 1, loto1);
const LOTO_2 = fileOf(LOTO_V2, 2, loto2);
const MANUAL_3 = fileOf(MANUAL_V3, 3, manual3);

function served(server: ReturnType<typeof hum>) {
  server.served.set(LOTO_V1, loto1);
  server.served.set(LOTO_V2, loto2);
  server.served.set(MANUAL_V3, manual3);
  return server;
}

const contentAsks = (asked: string[]) =>
  asked.filter((url) => url.includes("/content"));

describe("document copies on the phone (#173)", () => {
  it("downloads each kept version once, by version id, and deletes what Hum no longer keeps", async () => {
    const { files, shelf } = memoryShelf();
    files.set("5e000000-0000-4000-8000-0000000000ff", new Uint8Array([1]));
    files.set(`${LOTO_V2}.part`, new Uint8Array([2]));
    const server = served(hum(() => manifest(LOTO_1, MANUAL_3)));
    const copies = phoneCopies(shelf);

    await server.keep(copies);

    assert.deepEqual(
      [...files.keys()].sort(),
      [LOTO_V1, MANUAL_V3, "manifest.json"].sort(),
    );
    assert.deepEqual(files.get(LOTO_V1), loto1);
    assert.deepEqual(files.get(MANUAL_V3), manual3);
    assert.deepEqual(copies.copyOf(LOTO_V1), { kind: "on_phone" });
    assert.equal(copies.fileFor(MANUAL_V3), `file:///copies/${MANUAL_V3}`);

    server.asked.length = 0;
    await server.keep(copies);
    assert.deepEqual(contentAsks(server.asked), []);
  });

  it("keeps no file whose bytes don't match its digest", async () => {
    const { files, shelf } = memoryShelf();
    const server = served(hum(() => manifest(LOTO_1, MANUAL_3)));
    server.served.set(LOTO_V1, bytesOf(1000, 9));
    const copies = phoneCopies(shelf);

    await server.keep(copies);

    assert.deepEqual(copies.copyOf(LOTO_V1), { kind: "failed" });
    assert.equal(copies.fileFor(LOTO_V1), null);
    assert.ok(![...files.keys()].some((name) => name.startsWith(LOTO_V1)));
    assert.deepEqual(copies.copyOf(MANUAL_V3), { kind: "on_phone" });
  });

  it("checks a file in the parts it was uploaded in, whatever their size", async () => {
    const small = bytesOf(65536 * 3 + 10, 4);
    const smallParts = fileOf(MANUAL_V3, 3, small, 65536);
    const { files, shelf } = memoryShelf();
    const server = served(hum(() => manifest(LOTO_1, smallParts)));
    server.served.set(MANUAL_V3, small);
    const copies = phoneCopies(shelf);

    await server.keep(copies);

    assert.deepEqual(copies.copyOf(MANUAL_V3), { kind: "on_phone" });
    assert.deepEqual(files.get(MANUAL_V3), small);
  });

  it("keeps nothing of a download cut off part way, and finishes it on the next run", async () => {
    const { files, shelf } = memoryShelf();
    const server = served(hum(() => manifest(LOTO_1, MANUAL_3)));
    server.net.cut = { id: MANUAL_V3, part: 1 };
    const copies = phoneCopies(shelf);

    await server.keep(copies);

    assert.deepEqual(copies.copyOf(MANUAL_V3), { kind: "connection_needed" });
    assert.ok(![...files.keys()].some((name) => name.startsWith(MANUAL_V3)));

    server.net.cut = null;
    await server.keep(copies);
    assert.deepEqual(copies.copyOf(MANUAL_V3), { kind: "on_phone" });
    assert.deepEqual(files.get(MANUAL_V3), manual3);
  });

  it("reads Saving with its percent until the exact version is whole, then On this phone", async () => {
    const { shelf } = memoryShelf();
    const server = served(
      hum(() => manifest(LOTO_1, MANUAL_3, [kept(MANUAL, MANUAL_3)])),
    );
    const copies = phoneCopies(shelf);
    assert.deepEqual(copies.copyOf(MANUAL_V3), { kind: "connection_needed" });
    const seen: PhoneCopy[] = [];
    copies.subscribe(() => {
      const copy = copies.copyOf(MANUAL_V3);
      if (JSON.stringify(seen.at(-1)) !== JSON.stringify(copy)) seen.push(copy);
    });

    await server.keep(copies);

    assert.deepEqual(seen, [
      { kind: "saving", percent: 0 },
      { kind: "saving", percent: 40 },
      { kind: "saving", percent: 80 },
      { kind: "saving", percent: 100 },
      { kind: "on_phone" },
    ]);
  });

  it("says the phone is full when a write runs out of space, and saves it once there is room", async () => {
    const { files, shelf, state } = memoryShelf();
    const server = served(hum(() => manifest(LOTO_1, MANUAL_3)));
    const copies = phoneCopies(shelf);
    state.full = true;

    await server.keep(copies);

    assert.deepEqual(copies.copyOf(LOTO_V1), { kind: "device_full" });
    assert.deepEqual(copies.copyOf(MANUAL_V3), { kind: "device_full" });
    assert.deepEqual([...files.keys()], ["manifest.json"]);

    state.full = false;
    await server.keep(copies);
    assert.deepEqual(copies.copyOf(LOTO_V1), { kind: "on_phone" });
  });

  it("skips a file Hum no longer serves and tries it again next run", async () => {
    const { shelf } = memoryShelf();
    const server = served(hum(() => manifest(LOTO_1, MANUAL_3)));
    server.served.delete(LOTO_V1);
    const copies = phoneCopies(shelf);

    await server.keep(copies);
    assert.deepEqual(copies.copyOf(LOTO_V1), { kind: "connection_needed" });
    assert.deepEqual(copies.copyOf(MANUAL_V3), { kind: "on_phone" });

    server.served.set(LOTO_V1, loto1);
    await server.keep(copies);
    assert.deepEqual(copies.copyOf(LOTO_V1), { kind: "on_phone" });
  });

  it("reads a keyed nameplate title from the offline manifest in the current language", async () => {
    const { shelf } = memoryShelf();
    const answer = manifest(LOTO_1, MANUAL_3);
    const doc = answer.work_orders[0]?.view.groups[0]?.documents[0];
    assert.ok(doc);
    doc.title = "Nameplate photo";
    doc.title_message_key = "session.records.nameplatePhoto";
    await served(hum(() => answer)).keep(phoneCopies(shelf));
    const saved = () =>
      phoneCopies(shelf).workOrder(WORK_ORDER)?.groups[0]?.documents[0]?.title;
    assert.equal(inLocale("pseudo", saved), pseudo("Nameplate photo"));
    assert.equal(inLocale("en", saved), "Nameplate photo");
  });

  it("keeps the old manifest and files when Hum can't answer, and reads them after a restart", async () => {
    const { files, shelf } = memoryShelf();
    let answer = manifest(LOTO_1, MANUAL_3);
    const server = served(hum(() => answer));
    await server.keep(phoneCopies(shelf));

    answer = manifest(LOTO_2, MANUAL_3, [kept(LOTO, LOTO_2)]);
    server.net.status = 503;
    await server.keep(phoneCopies(shelf));
    server.net.status = 200;
    server.net.down = true;
    const restarted = phoneCopies(shelf);
    await server.keep(restarted);

    assert.ok(files.has(LOTO_V1) && files.has(MANUAL_V3));
    const offline = restarted.workOrder(WORK_ORDER);
    assert.equal(offline?.instructions[0]?.open.id, LOTO_V1);
    assert.deepEqual(offline?.instructions[0]?.copy, { kind: "on_phone" });
    assert.deepEqual(offline?.groups[0]?.documents[0]?.copy, {
      kind: "on_phone",
    });
    assert.equal(
      restarted.workOrder("0d000000-0000-4000-8000-000000000099"),
      null,
    );
  });

  it("never lets a newer saved version stand in for the issued one", async () => {
    const { shelf } = memoryShelf();
    let answer = manifest(LOTO_2, MANUAL_3, [kept(LOTO, LOTO_2)]);
    const server = served(hum(() => answer));
    const copies = phoneCopies(shelf);
    await server.keep(copies);
    assert.deepEqual(copies.copyOf(LOTO_V2), { kind: "on_phone" });

    // The Planner moved the work order back to v1; the phone hasn't fetched it.
    answer = manifest(LOTO_1, MANUAL_3, [
      kept(LOTO, LOTO_1),
      kept(LOTO, LOTO_2),
    ]);
    server.net.cut = { id: LOTO_V1, part: 0 };
    await server.keep(copies);

    const row = copies.workOrder(WORK_ORDER)?.instructions[0];
    assert.equal(row?.open.id, LOTO_V1);
    assert.deepEqual(row?.copy, { kind: "connection_needed" });
    assert.equal(copies.fileFor(LOTO_V1), null);
  });

  it("reads a file another run finished as On this phone, without downloading it again", async () => {
    const { files, shelf } = memoryShelf();
    const server = served(hum(() => manifest(LOTO_1, MANUAL_3)));
    const copies = phoneCopies(shelf);
    files.set(LOTO_V1, loto1);

    await server.keep(copies);

    assert.deepEqual(copies.copyOf(LOTO_V1), { kind: "on_phone" });
    assert.equal(copies.fileFor(LOTO_V1), `file:///copies/${LOTO_V1}`);
    assert.ok(!contentAsks(server.asked).some((url) => url.includes(LOTO_V1)));
  });

  it("stops a download at sign-out and keeps nothing of it", async () => {
    const { files, shelf } = memoryShelf();
    const server = served(hum(() => manifest(LOTO_1, MANUAL_3)));
    const copies = phoneCopies(shelf);
    const send = server.send;
    let parts = 0;
    server.send = async (url, init) => {
      if (url.includes(`${MANUAL_V3}/content`) && ++parts === 2) copies.stop();
      return send(url, init);
    };

    await server.keep(copies);

    assert.ok(![...files.keys()].some((name) => name.startsWith(MANUAL_V3)));
    server.asked.length = 0;
    await server.keep(copies);
    assert.deepEqual(server.asked, [], "a stopped keeper asks Hum nothing");
  });

  it("shows only the signed-in person's copies, and none after sign-out", async () => {
    const dana = memoryShelf();
    const server = served(hum(() => manifest(LOTO_1, MANUAL_3)));
    const copies = phoneCopies(dana.shelf);
    await server.keep(copies);
    let retried = 0;

    const stop = showPhoneCopies(copies, () => retried++);
    assert.deepEqual(phoneCopyOf(LOTO_V1), { kind: "on_phone" });
    assert.equal(localFileFor(LOTO_V1), `file:///copies/${LOTO_V1}`);
    assert.equal(offlineWorkOrderDocuments(WORK_ORDER)?.instructions.length, 1);
    retryPhoneCopies();
    assert.equal(retried, 1);

    stop();
    assert.deepEqual(phoneCopyOf(LOTO_V1), { kind: "connection_needed" });
    assert.equal(localFileFor(LOTO_V1), null);
    assert.equal(offlineWorkOrderDocuments(WORK_ORDER), null);
    retryPhoneCopies();
    assert.equal(retried, 1);

    const stopMarco = showPhoneCopies(
      phoneCopies(memoryShelf().shelf),
      () => {},
    );
    assert.equal(offlineWorkOrderDocuments(WORK_ORDER), null);
    assert.equal(localFileFor(LOTO_V1), null);
    stopMarco();
  });
});

describe("a manual page cited with no signal (#1695)", () => {
  const cited = { document_id: MANUAL, version_id: MANUAL_V3 };
  const MANUAL_V4 = "5e000000-0000-4000-8000-000000000004";
  const manual4 = bytesOf(900, 4);
  const MANUAL_4 = fileOf(MANUAL_V4, 4, manual4);
  function phone() {
    const { shelf } = memoryShelf();
    const copies = phoneCopies(shelf);
    const may = (page = cited) =>
      citesHeldPage(
        page,
        copies.workOrder(WORK_ORDER)?.groups ?? [],
        (version) => copies.fileFor(version) !== null,
      );
    return { copies, may };
  }

  it("needs the exact version, whole on the phone, never an older or newer one", async () => {
    let answer = manifest(LOTO_1, MANUAL_3, [kept(LOTO, LOTO_1)]);
    const server = served(hum(() => answer));
    server.served.set(MANUAL_V4, manual4);
    const { copies, may } = phone();
    assert.equal(may(), false, "nothing synced");
    await server.keep(copies);
    assert.equal(may(), false, "listed, and not kept on phones");
    answer = manifest(LOTO_1, MANUAL_3);
    await server.keep(copies);
    assert.equal(may(), true);
    assert.equal(may({ ...cited, version_id: MANUAL_V4 }), false);
    assert.equal(may({ ...cited, document_id: LOTO }), false);
    answer = manifest(LOTO_1, MANUAL_4);
    await server.keep(copies);
    assert.equal(may(), false, "the newer version doesn't stand in");
    assert.equal(may({ ...cited, version_id: MANUAL_V4 }), true);
  });

  it("goes with the access Hum last synced, and stays while Hum can't be asked", async () => {
    let answer = manifest(LOTO_1, MANUAL_3);
    const server = served(hum(() => answer));
    const { copies, may } = phone();
    await server.keep(copies);
    server.net.down = true;
    await server.keep(copies);
    assert.equal(may(), true);
    server.net.down = false;
    answer = { work_orders: [], keep: [] };
    await server.keep(copies);
    assert.equal(may(), false);
  });

  it("is refused on a held file the synced documents no longer open", () => {
    const [group] =
      manifest(LOTO_1, MANUAL_3).work_orders[0]?.view.groups ?? [];
    assert.ok(group);
    const holds = () => true;
    const archived = group.documents.map((document) => ({
      ...document,
      archived_at: "2026-12-02T08:00:00.000Z",
    }));
    assert.equal(citesHeldPage(cited, [group], holds), true);
    assert.equal(citesHeldPage(cited, [{ documents: archived }], holds), false);
    assert.equal(citesHeldPage(cited, [], holds), false);
  });

  it("is decided apart from the AI lines, each way", async () => {
    const stored = new Map<string, string>();
    const lines = summaryShelf(() => ({
      getItemSync: (key) => stored.get(key) ?? null,
      setItemSync: (key, value) => void stored.set(key, value),
      clearSync: () => stored.clear(),
    })).open({ server: SERVER, personId: "p", siteId: "s", access: "a" });
    const at = "2026-12-01T08:00:00.000Z";
    const text = "The same part was used on 2 of 2 work orders.";
    lines.save({
      id: WORK_ORDER,
      text,
      written_at: at,
      fetched_at: at,
      copy: "the jobs",
    });
    let answer = manifest(LOTO_1, MANUAL_3);
    const server = served(hum(() => answer));
    const { copies, may } = phone();
    await server.keep(copies);
    assert.equal(may(), true);
    assert.equal(lines.read(WORK_ORDER, "other jobs"), null);
    assert.equal(lines.read(WORK_ORDER, null), null);
    answer = { work_orders: [], keep: [] };
    await server.keep(copies);
    assert.equal(may(), false);
    assert.equal(lines.read(WORK_ORDER, "the jobs")?.text, text);
  });
});
