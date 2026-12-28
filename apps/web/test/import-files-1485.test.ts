import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ImportAttachments, ImportTable } from "@hum/session";
import { createImportApi, type ImportApi } from "../src/import-api.ts";
import { filesLines } from "../src/import-copy.ts";
import {
  sameMapping,
  splitExamples,
  startMatching,
  valueDecisions,
} from "../src/import-model.ts";
import {
  createSupply,
  type PickedFile,
  pickedFolder,
} from "../src/import-supply.ts";

const picked = (path: string, text = path, zip = false): PickedFile => ({
  path,
  zip,
  file: new Blob([text]),
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const sent = { ok: true, value: { max_file_bytes: 100, send: false } } as const;
const refused = (problem: "gone" | "too_large" | "full") =>
  ({ ok: false, error: { error: "attachments", problem } }) as const;
const offline = { ok: false, error: { error: "no_connection" } } as const;

type Attach = ImportApi["attach"];
function supplyWith(answer: (...args: Parameters<Attach>) => unknown) {
  const calls: { supply: string; path: string; sized: boolean }[] = [];
  const dropped: unknown[] = [];
  const lost: string[] = [];
  let open = 0;
  let most = 0;
  const supply = createSupply(
    {
      async attach(...args) {
        calls.push({ supply: args[1], path: args[2].path, sized: args[3] });
        most = Math.max(most, ++open);
        await Promise.resolve();
        open--;
        return answer(...args) as Awaited<ReturnType<Attach>>;
      },
      async detach(_, id, files) {
        dropped.push([id, files]);
        return { ok: true, value: null };
      },
    },
    "site",
    (error) => lost.push(error),
  );
  return { supply, calls, dropped, lost, most: () => most };
}

describe("sending photos and documents beside an import (#1485)", () => {
  it("sends four at a time, and counts a path once however often it is picked", async () => {
    const { supply, calls, most } = supplyWith(() => sent);
    const files = Array.from({ length: 30 }, (_, i) => picked(`a/${i}.jpg`));
    supply.add(files);
    assert.equal(supply.state().sending, true);
    assert.equal(supply.state().attachments, undefined);
    await settle();
    assert.equal(most(), 4);
    assert.equal(supply.state().attachments?.files, 30);
    const { revision } = supply.state();
    supply.add([picked("a/0.jpg", "newer")]);
    await settle();
    assert.equal(supply.state().attachments?.files, 30);
    assert.ok(supply.state().revision > revision);
    assert.equal(calls.length, 31);
  });

  it("sends only the size of a file over the site's limit", async () => {
    const { supply, calls } = supplyWith((_, __, file, sized) =>
      sized || file.file.size <= 100 ? sent : refused("too_large"),
    );
    supply.add([picked("first.bin", "x".repeat(101))]);
    await settle();
    supply.add([picked("second.bin", "x".repeat(102))]);
    await settle();
    assert.deepEqual(
      calls.map(({ path, sized }) => [path, sized]),
      [
        ["first.bin", false],
        ["first.bin", true],
        ["second.bin", true],
      ],
    );
    assert.equal(supply.state().attachments?.files, 2);
  });

  it("holds the import for a file that wasn't sent, until it is or is left out", async () => {
    let down = true;
    const { supply, dropped } = supplyWith((_, __, { path }) =>
      down && path === "b.pdf" ? offline : sent,
    );
    supply.add([picked("a.pdf"), picked("b.pdf")]);
    await settle();
    assert.equal(supply.state().failed, 1);
    assert.equal(supply.state().problem, "no_connection");
    supply.leaveOut();
    await settle();
    assert.deepEqual(
      dropped.map((d) => (d as unknown[])[1]),
      [[{ path: "b.pdf", zip: false }]],
    );
    assert.equal(supply.state().failed, 0);
    assert.equal(supply.state().attachments?.files, 1);
    supply.add([picked("b.pdf")]);
    await settle();
    down = false;
    supply.retry();
    await settle();
    assert.equal(supply.state().attachments?.files, 2);
    assert.equal(supply.state().problem, null);
  });

  it("abandons a lost reply offline even when Hum stored the bytes", async () => {
    const stages = new Map<string, Set<string>>();
    const released: string[] = [];
    const supply = createSupply(
      {
        async attach(_, id, { path }) {
          const stage = stages.get(id) ?? new Set<string>();
          stages.set(id, stage.add(path));
          return path === "lost.pdf" ? offline : sent;
        },
        async detach(_, id, files) {
          assert.equal(files, undefined);
          released.push(id);
          return offline;
        },
      },
      "site",
      assert.fail,
    );
    supply.add([picked("lost.pdf")]);
    await settle();
    const [old] = stages.keys();
    assert.ok(old);
    assert.deepEqual(stages.get(old), new Set(["lost.pdf"]));
    assert.equal(supply.state().sent, 0);
    supply.leaveOut();
    assert.equal(supply.state().total, 0);
    assert.equal(supply.state().attachments, undefined);
    assert.deepEqual(released, [old]);
    supply.add([picked("new.pdf")]);
    await settle();
    const { attachments } = supply.state();
    assert.ok(attachments);
    assert.notEqual(attachments.id, old);
    assert.deepEqual(stages.get(attachments.id), new Set(["new.pdf"]));
    assert.equal(attachments.files, 1);
  });

  it("resends a pending companion and ignores the abandoned reply", async () => {
    let finish = () => {};
    const late = refused("too_large");
    const pending = new Promise<typeof late>((resolve) => {
      finish = () => resolve(late);
    });
    let first = true;
    const { supply, calls, dropped } = supplyWith((_, __, { path }) => {
      if (path === "lost.pdf") return offline;
      if (!first) return sent;
      first = false;
      return pending;
    });
    supply.add([picked("lost.pdf"), picked("keep.pdf")]);
    await settle();
    assert.ok(supply.state().sending);
    supply.leaveOut();
    await settle();
    const current = supply.state();
    assert.equal(current.sent, 1);
    assert.equal(current.total, 1);
    assert.deepEqual(dropped, [[calls[0]?.supply, undefined]]);
    assert.notEqual(current.attachments?.id, calls[0]?.supply);
    finish();
    await settle();
    assert.deepEqual(supply.state(), current);
    assert.equal(calls.length, 3);
  });

  it("finishes the old send before replacing the same path", async () => {
    let finish = () => {};
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let stored = "";
    const { supply, calls } = supplyWith(async (_, __, { file }) => {
      const bytes = await file.text();
      if (bytes === "old") await pending;
      stored = bytes;
      return sent;
    });
    supply.add([picked("a.pdf", "old")]);
    supply.add([picked("a.pdf", "new")]);
    await settle();
    assert.equal(calls.length, 1);
    finish();
    await settle();
    assert.equal(stored, "new");
    assert.equal(supply.state().sent, 1);
  });

  it("sends everything again under a new id once Hum has let it go", async () => {
    const { supply, calls } = supplyWith(() => sent);
    supply.add([picked("a.pdf"), picked("b.zip", "zip", true)]);
    await settle();
    const before = supply.state().attachments?.id;
    supply.gone();
    assert.equal(supply.state().problem, "gone");
    assert.equal(supply.state().attachments, undefined);
    supply.retry();
    await settle();
    const { attachments } = supply.state();
    assert.equal(attachments?.files, 2);
    assert.notEqual(attachments?.id, before);
    assert.equal(calls.length, 4);
  });

  it("cancels in Hum when the person leaves, and not after an import", async () => {
    const { supply, dropped, lost } = supplyWith(() => sent);
    supply.cancel();
    supply.add([picked("a.pdf")]);
    await settle();
    supply.clear();
    assert.equal(supply.state().total, 0);
    assert.deepEqual(dropped, []);
    supply.add([picked("a.pdf")]);
    supply.cancel();
    await settle();
    assert.equal(dropped.length, 1);
    assert.equal(supply.state().total, 0);
    assert.deepEqual(lost, []);
  });

  it("keeps a file's folder, and sends a name in any script", async () => {
    const file = new File(["x"], "motor.jpg");
    Object.defineProperty(file, "webkitRelativePath", {
      value: "plant/线路/motor.jpg",
    });
    const [first] = pickedFolder([file]);
    assert.ok(first);
    const seen: [string, RequestInit | undefined][] = [];
    const api = createImportApi(async (url, init) => {
      seen.push([String(url), init]);
      return Response.json({ max_file_bytes: 5, send: false }, { status: 201 });
    });
    const { signal } = new AbortController();
    assert.ok((await api.attach("s 1", "id", first, false, signal)).ok);
    const [url, init] = seen[0] ?? [];
    assert.equal(url, "/api/sites/s%201/imports/attachments/id");
    assert.equal(
      decodeURIComponent(new Headers(init?.headers).get("x-file-name") ?? ""),
      "plant/线路/motor.jpg",
    );
    assert.equal(init?.body, file);
  });
});

describe("the column of file names (#1485)", () => {
  const table = (...cells: string[]): ImportTable => ({
    header_row: 1,
    headers: ["Files"],
    rows: cells.map((cell, i) => ({ row: i + 2, cells: [cell] })),
  });
  const matching = {
    ...startMatching(table("a"), "location"),
    columns: ["attachments"] as const,
  };

  it("asks how to split only where a cell could hold several", () => {
    const one = table("a.jpg", "https://old.example.test/a/b", "www.x.test/a");
    assert.equal(valueDecisions(matching, one).size, 0);
    const several = table("a.jpg", "a.jpg;b.jpg");
    assert.deepEqual([...valueDecisions(matching, several)], [[0, 1]]);
    const rules = [{ column: 0, separator: ";" as const }];
    assert.equal(valueDecisions({ ...matching, rules }, several).size, 0);
    assert.deepEqual(splitExamples(table("a", "b", "a", "c", "d;e", ""), 0), [
      "d;e",
      "a",
      "b",
    ]);
  });

  it("a different split is a change to a saved set", () => {
    const by = (separator: ";" | ",") => ({
      kind: "location" as const,
      identify: null,
      columns: ["attachments" as const],
      rules: [{ column: 0, separator }],
    });
    assert.ok(sameMapping(by(";"), by(";")));
    assert.ok(!sameMapping(by(";"), by(",")));
  });

  it("gives a line to each result, with its count and what it holds", () => {
    const found: ImportAttachments = {
      max_file_bytes: 50 * 1024 * 1024,
      matched: Array.from({ length: 1204 }, (_, i) => ({
        outcome: i,
        name: `${i}.jpg`,
      })),
      missing: [{ outcome: 0, name: "../x", invalid: true }],
      not_new: [],
      links: [{ outcome: 1, name: "https://old.example.test/1" }],
      extra: [{ path: "p/extra.pdf", size: 3 }],
      ambiguous: [
        { name: "a.pdf", files: ["p/a.pdf", "q/a.pdf"], outcomes: [] },
      ],
      rejected: [
        { path: "big.mov", size: 90, reason: "file_too_large", outcomes: [4] },
        { path: "none.pdf", size: 0, reason: "empty", outcomes: [] },
      ],
    };
    const held = filesLines({
      ...found,
      not_new: [{ outcome: 2, name: "old.txt" }],
    }).find((line) => line.title === "Files left out");
    assert.deepEqual(held?.items, [{ outcome: 2, file: "old.txt", why: null }]);
    const lines = filesLines(found);
    assert.deepEqual(
      lines.map((l) => l.title),
      [
        "1,204 matched to a record",
        "1 named in a file, not supplied",
        "1 supplied, not named in any file",
        "1 name used twice",
        "1 link to the old system",
        "2 too large or of a kind Hum doesn’t take",
      ],
    );
    assert.match(lines[5]?.note ?? "", /50/);
    assert.deepEqual(lines[3]?.items, [
      { outcome: null, file: "a.pdf", why: "p/a.pdf, q/a.pdf" },
    ]);
  });
});
