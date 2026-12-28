import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_MEDIA_PART_BYTES, MEDIA_PART_BYTES } from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import {
  inspectAttachments,
  matchAttachments,
  type NamedFiles,
  sameContent,
} from "../src/import-attachments.ts";

const limits = {
  entries: 50,
  metadataBytes: 1024 ** 2,
  expandedBytes: 1000,
  maxFileBytes: 10,
};
async function planAttachments(
  rows: readonly NamedFiles[],
  source: Parameters<typeof inspectAttachments>[0],
  limits: Parameters<typeof inspectAttachments>[1],
  describe: Parameters<typeof inspectAttachments>[2],
) {
  const files = await inspectAttachments(source, limits, describe);
  return matchAttachments(rows, files, limits.maxFileBytes);
}
const id = "00000000-0000-4000-8000-000000000001";
function describe(name: string) {
  return name.endsWith(".jpg")
    ? { kind: "photo" as const, mime: "image/jpeg", id }
    : { kind: "document" as const, mime: "application/pdf", id };
}
function file(path: string, text = "sample") {
  return { path, blob: new Blob([text]) };
}
async function zip(files: readonly ReturnType<typeof file>[]) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
    useUnicodeFileNames: true,
  });
  for (const { path, blob } of files)
    await writer.add(path, new Uint8ArrayReader(await blob.bytes()));
  return new Blob([await writer.close()]);
}

test("one accounting for a folder and a ZIP, including every use of a shared file", async () => {
  const files = [
    file("a/pump.jpg", "front"),
    file("guide.pdf"),
    file("other.pdf"),
    file("a/motor.jpg"),
    file("b/motor.jpg"),
    file("big.pdf", "01234567890"),
    file("empty.pdf", ""),
  ];
  const rows = [
    {
      row: 1,
      names: [
        "pump.jpg",
        "guide.pdf",
        "lost.pdf",
        "HTTP://old.invalid/page",
        "motor.jpg",
        "big.pdf",
        "empty.pdf",
      ],
    },
    { row: 2, names: ["guide.pdf"] },
  ];
  const plan = await planAttachments(rows, files, limits, describe);
  assert.deepEqual(
    await planAttachments(rows, await zip(files), limits, describe),
    plan,
  );
  assert.equal(plan.maxFileBytes, 10);
  assert.deepEqual(
    plan.matched.map((m) => [m.row, m.file.path]),
    [
      [1, "a/pump.jpg"],
      [1, "guide.pdf"],
      [2, "guide.pdf"],
    ],
  );
  assert.deepEqual(plan.missing, [{ row: 1, name: "lost.pdf" }]);
  assert.deepEqual(plan.links, [{ row: 1, name: "HTTP://old.invalid/page" }]);
  assert.deepEqual(
    plan.extra.map((f) => f.path),
    ["other.pdf"],
  );
  assert.deepEqual(
    plan.ambiguous.map((g) => g.files.map((f) => f.path)),
    [["a/motor.jpg", "b/motor.jpg"]],
  );
  assert.deepEqual(
    plan.rejected.map((f) => f.reason),
    ["file_too_large", "empty"],
  );
});

test("unsafe paths, invalid metadata and unsupported kinds stay local to the entry", async () => {
  const names = [
    "bad.jpg",
    "bad.pdf",
    "nested.zip",
    "good.pdf",
    "../outside",
    "",
    " https://old.invalid/good.pdf",
  ];
  const files = [
    ...names.slice(0, 5).map((n) => file(n)),
    file("C:\\root.jpg"),
    file("/root.pdf"),
    file("a\0.pdf"),
  ];
  const plan = await planAttachments(
    [{ row: 1, names }],
    files,
    limits,
    (name) => {
      if (name === "nested.zip") return null;
      if (name.startsWith("bad"))
        return {
          ...describe(name),
          mime: name === "bad.jpg" ? "audio/mp4" : "not a mime",
        };
      return describe(name);
    },
  );
  assert.deepEqual(
    plan.matched.map((m) => m.name),
    ["good.pdf"],
  );
  assert.equal(plan.links.length, 1);
  assert.deepEqual(
    plan.invalid.map((r) => r.name),
    ["../outside", ""],
  );
  assert.deepEqual(plan.rejected.map((r) => r.reason).sort(), [
    ...Array(4).fill("invalid"),
    ...Array(3).fill("unsupported"),
  ]);
  assert.deepEqual(
    plan.rejected.find((r) => r.path === "bad.jpg")?.references,
    [{ row: 1, name: "bad.jpg" }],
  );
});

test("NFC basenames and literal ZIP duplicates are ambiguous, even with a different folder or size", async () => {
  const files = [
    file("a/café.pdf"),
    file("b/cafe\u0301.pdf"),
    file("x.pdf"),
    file("y.pdf", "too big for the site"),
    file("ok.pdf"),
  ];
  const bytes = Buffer.from(await (await zip(files)).arrayBuffer());
  for (
    let at = bytes.indexOf("y.pdf");
    at >= 0;
    at = bytes.indexOf("y.pdf", at + 1)
  )
    bytes[at] = 120;
  files[3] = file("x.pdf", "too big for the site");
  const rows = [{ row: 1, names: ["café.pdf", "x.pdf", "ok.pdf"] }];
  const plan = await planAttachments(rows, new Blob([bytes]), limits, describe);
  assert.deepEqual(plan, await planAttachments(rows, files, limits, describe));
  assert.deepEqual(
    plan.ambiguous.map((g) => [g.name, g.files.length, g.references.length]),
    [
      ["café.pdf", 2, 1],
      ["x.pdf", 2, 1],
    ],
  );
  assert.deepEqual(
    plan.matched.map((m) => m.name),
    ["ok.pdf"],
  );
});

test("a corrupt member and a traversal path do not hide the next match", async () => {
  const archive = await zip([
    file("aa/x.pdf"),
    file("broken.pdf"),
    file("yes.pdf"),
  ]);
  const bytes = Buffer.from(await archive.arrayBuffer());
  for (
    let at = bytes.indexOf("aa/x.pdf");
    at >= 0;
    at = bytes.indexOf("aa/x.pdf", at + 1)
  )
    bytes.write("..", at);
  const local = bytes.indexOf("broken.pdf") - 30;
  const start =
    local +
    30 +
    bytes.readUInt16LE(local + 26) +
    bytes.readUInt16LE(local + 28);
  bytes[start] = 255;
  const plan = await planAttachments(
    [{ row: 1, names: ["broken.pdf", "yes.pdf"] }],
    new Blob([bytes]),
    limits,
    describe,
  );
  assert.deepEqual(
    plan.matched.map((m) => m.name),
    ["yes.pdf"],
  );
  assert.deepEqual(
    plan.rejected.map((f) => f.reason),
    ["invalid", "unreadable"],
  );
});

test("empty inputs, malformed archives and server budgets", async () => {
  assert.deepEqual(
    await planAttachments([], [], limits, describe),
    await planAttachments([], await zip([]), limits, describe),
  );
  for (const blob of [new Blob([]), new Blob(["broken"])])
    await assert.rejects(planAttachments([], blob, limits, describe));
  const files = [file("a"), file("b")];
  for (const source of [files, await zip(files)]) {
    for (const patch of [
      { entries: 1 },
      { expandedBytes: 11 },
      { maxFileBytes: NaN },
      { metadataBytes: 1 },
    ])
      await assert.rejects(
        planAttachments([], source, { ...limits, ...patch }, describe),
      );
  }
});

test("bounded ZIP reads and Hum part hashes at the exact site limit", async () => {
  const files = [file("guide.pdf", "a".repeat(MEDIA_PART_BYTES + 1))] as const;
  const bytes = await files[0].blob.bytes();
  const expected = mediaDigest([
    sha256(bytes.subarray(0, MEDIA_PART_BYTES)),
    sha256(bytes.subarray(MEDIA_PART_BYTES)),
  ]);
  const budget = {
    ...limits,
    expandedBytes: bytes.length,
    maxFileBytes: bytes.length,
  };
  class Staged extends Blob {
    override async arrayBuffer(): Promise<ArrayBuffer> {
      throw new Error("whole archive read");
    }
    override async bytes(): Promise<Uint8Array<ArrayBuffer>> {
      throw new Error("whole archive read");
    }
  }
  for (const source of [files, new Staged([await zip(files)])]) {
    const plan = await planAttachments(
      [{ row: 1, names: ["guide.pdf"] }],
      source,
      budget,
      describe,
    );
    assert.equal(plan.matched[0]?.file.digest, expected);
  }
});

test("a folder stream cannot exceed its declared length or return a short file", async () => {
  const files = ["123456", "123"].map((s, i) => ({
    path: String(i),
    blob: Object.defineProperty(new Blob([s]), "size", { value: 5 }),
  }));
  const plan = await planAttachments([], files, limits, describe);
  assert.deepEqual(
    plan.rejected.map((f) => f.reason),
    ["unreadable", "unreadable"],
  );
});

test("ZIP external attributes refuse special files regardless of creator OS", async () => {
  const special = {
    fifo: 0o010644 << 16,
    character: 0o020600 << 16,
    directory: 0o040755 << 16,
    block: 0o060600 << 16,
    link: 0o120777 << 16,
    socket: 0o140600 << 16,
    volume: 0x08,
    dosDirectory: 0x10,
    device: 0x40,
    reparse: 0x400,
    contradictory: (0o100644 << 16) | 0x400,
  };
  const normal = {
    regular: 0o100644 << 16,
    permissions: 0o600 << 16,
    archive: 0x20,
    zero: 0,
  };
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
  });
  await writer.add("folder/", undefined, { directory: true });
  const valid = ["plain.pdf"];
  const rejected: string[] = [];
  for (const os of [0, 3, 10]) {
    for (const [kind, attributes] of Object.entries({
      ...special,
      ...normal,
    })) {
      const name = `${kind}${os}.pdf`;
      (Object.hasOwn(normal, kind) ? valid : rejected).push(name);
      await writer.add(name, new Uint8ArrayReader(Buffer.from("sample")), {
        versionMadeBy: (os << 8) | 20,
        externalFileAttributes: attributes >>> 0,
      });
    }
  }
  await writer.add(
    "folder/plain.pdf",
    new Uint8ArrayReader(Buffer.from("sample")),
  );
  const supplied: string[] = [];
  const plan = await planAttachments(
    [...rejected, ...valid].map((name, row) => ({ row, names: [name] })),
    new Blob([await writer.close()]),
    limits,
    (name) => {
      supplied.push(name);
      return describe(name);
    },
  );
  assert.deepEqual(supplied.sort(), valid.slice().sort());
  assert.deepEqual(
    plan.matched.map((m) => m.name),
    valid,
  );
  assert.deepEqual(
    plan.rejected.map((f) => [f.path, f.reason]),
    rejected.map((path) => [path, "invalid"]),
  );
});

test("folder, ZIP and row names reject absolute paths, traversal, drives and streams before matching", async () => {
  const unsafe = [
    "/root.pdf",
    "\\\\host\\share.pdf",
    "a/../bad.pdf",
    "a\\..\\bad.pdf",
    "a/./bad.pdf",
    "a//bad.pdf",
    "C:relative.pdf",
    "c:/drive.pdf",
    "a/D:drive.pdf",
    "safe.pdf:stream",
    "a/other:stream.pdf",
    "a:stream/ok.pdf",
    "bad\nname.pdf",
  ];
  const files = [...unsafe, "ok.pdf"].map((name) => file(name));
  // Replace equal-length names in both ZIP headers so the writer cannot sanitize the fixtures.
  const labels = unsafe.map((name, i) =>
    String.fromCharCode(65 + i).repeat(name.length),
  );
  const bytes = Buffer.from(
    await (
      await zip([...labels, "ok.pdf"].map((name) => file(name)))
    ).arrayBuffer(),
  );
  for (const [i, label] of labels.entries()) {
    const name = unsafe[i];
    assert.ok(name);
    const local = bytes.indexOf(label),
      central = bytes.lastIndexOf(label);
    assert.ok(local >= 0 && central > local);
    bytes.write(name, local);
    bytes.write(name, central);
  }
  for (const source of [files, new Blob([bytes])]) {
    const plan = await planAttachments(
      [{ row: 1, names: [...unsafe, "ok.pdf"] }],
      source,
      limits,
      describe,
    );
    assert.deepEqual(
      plan.invalid.map((r) => r.name),
      unsafe,
    );
    assert.deepEqual(
      plan.rejected.map((f) => f.path),
      unsafe,
    );
    assert.deepEqual(
      plan.matched.map((m) => m.name),
      ["ok.pdf"],
    );
  }
});

test("another part size costs one bounded read of a file the same size, and none when digests compare", async () => {
  const data = Buffer.alloc(MEDIA_PART_BYTES + 1, "chart");
  const inParts = (size: number, bytes = data) => {
    const hashes = [];
    for (let at = 0; at < bytes.length; at += size)
      hashes.push(sha256(bytes.subarray(at, at + size)));
    return mediaDigest(hashes);
  };
  const small = data.subarray(0, 65536);
  const files = await inspectAttachments(
    [
      { path: "a.bin", blob: new Blob([data]) },
      { path: "small.bin", blob: new Blob([small]) },
    ],
    { ...limits, expandedBytes: 4 * data.length, maxFileBytes: data.length },
    describe,
  );
  const [a, b] = files;
  assert.ok(a && b && "digest" in a && "digest" in b);
  const rows = ["x", "y", "z"].map((owner, row) => ({
    row,
    owner,
    names: ["a.bin"],
  }));
  const matched = [
    ...rows.map(({ row }) => ({ row, file: a })),
    { row: 0, file: b },
    { row: 9, file: a },
  ];
  const reads: string[] = [];
  let largest = 0;
  async function* entries(paths: ReadonlySet<string>) {
    for (const [path, bytes] of [
      ["a.bin", data],
      ["small.bin", small],
    ] as const)
      yield {
        path,
        size: bytes.length,
        async read(write: (bytes: Uint8Array) => void | Promise<void>) {
          assert.ok(paths.has(path));
          reads.push(path);
          for (let at = 0; at < bytes.length; at += 65536) {
            const chunk = bytes.subarray(at, at + 65536);
            largest = Math.max(largest, chunk.length);
            await write(chunk);
          }
        },
      };
  }
  const held = (owner: string, part_size: number, bytes = data) => ({
    owner,
    byte_size: String(bytes.length),
    part_size,
    digest: inParts(part_size, bytes),
  });
  const ask = (current: Parameters<typeof sameContent>[2]) =>
    sameContent(matched, rows, current, entries);

  // The same layout, one part either way, another size and another record.
  assert.deepEqual(
    await ask([
      held("x", MEDIA_PART_BYTES),
      held("x", 70000, small),
      held("x", 65536, data.subarray(1)),
      held("elsewhere", 65536),
    ]),
    [],
  );
  assert.deepEqual(reads, []);

  const other = Buffer.from(data).fill(0, 5, 6);
  const current = [
    held("x", 65536),
    held("y", 65536, other),
    held("y", 100003),
    held("z", MAX_MEDIA_PART_BYTES, other),
  ];
  const found = await ask(current);
  assert.deepEqual(
    found.map((c) => [c.owner, c.part_size, c.digest]),
    [
      ["x", 65536, a.digest],
      ["y", 100003, a.digest],
    ],
  );
  assert.deepEqual(reads, ["a.bin"]);
  assert.equal(largest, 65536);
  // The import after the preview has them already.
  assert.deepEqual(await ask(current), found);
  assert.deepEqual(reads, ["a.bin"]);
});
