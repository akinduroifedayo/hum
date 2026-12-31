import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DocumentGroup } from "@hum/session";
import type { PagesOf } from "../src/document-pages.ts";
import {
  createManualSupport,
  type Manual,
  manualsIn,
  pageNaming,
} from "../src/manual-support.ts";

const pages = (...texts: string[]) =>
  texts.map((text, at) => ({ page: at + 1, text }));
const manual = (n: number): Manual => ({
  document_id: `doc-${n}`,
  version_id: `version-${n}`,
  title: `Manual ${n}`,
  number: 1,
});

describe("the page that names a part", () => {
  for (const [what, texts, phrases, page] of [
    ["names it", ["Overview", "Fit the shaft seal."], ["Shaft seal"], 2],
    [
      "names it most",
      ["See shaft seal.", "Shaft seal: press the shaft seal home."],
      ["Shaft seal"],
      2,
    ],
    [
      "comes first of two alike",
      ["shaft seal", "shaft seal"],
      ["Shaft seal"],
      1,
    ],
    ["breaks it over a line", ["Fit the shaft\n  seal."], ["Shaft seal"], 1],
    ["names either of two", ["Gasket"], ["Shaft seal", "Gasket"], 1],
    [
      "isn't the contents",
      ["Shaft seal ........ 3\nShaft seal . . . . . 9", "", "The shaft seal"],
      ["Shaft seal"],
      3,
    ],
    [
      "only lists it in the contents",
      ["Shaft seal ..... 42"],
      ["Shaft seal"],
      null,
    ],
    ["says part of it", ["The shaft turns."], ["Shaft seal"], null],
    ["says it inside a longer word", ["Reseals"], ["Seal"], null],
    ["names a longer number", ["Bearing 62080"], ["Bearing 6208"], null],
    ["has another spelling", ["Shaft seels"], ["Shaft seal"], null],
    ["is blank", ["", " "], ["Shaft seal"], null],
    ["is asked for almost nothing", ["A B 12"], ["B", "12"], null],
    ["is asked for nothing", ["Shaft seal"], [], null],
  ] as const)
    it(`${what}: ${page ?? "none"}`, () =>
      assert.equal(pageNaming(pages(...texts), phrases), page));
});

it("takes only PDFs, nearest owner first, five at most", () => {
  const document = (id: string, mime_type = "application/pdf") => ({
    id,
    title: id,
    newest: { id: `${id}-v`, number: 2, mime_type },
  });
  const groups = [
    {
      source: "asset",
      documents: [document("photo", "image/png"), document("a")],
    },
    {
      source: "asset_type",
      documents: ["b", "c", "d", "e", "f"].map((id) => document(id)),
    },
  ] as unknown as DocumentGroup[];
  assert.deepEqual(
    manualsIn(groups).map(({ document_id }) => document_id),
    ["a", "b", "c", "d", "e"],
  );
  assert.deepEqual(manualsIn(groups)[0], {
    document_id: "a",
    version_id: "a-v",
    title: "a",
    number: 2,
  });
});

describe("reading manuals", () => {
  const SEAL = ["Shaft seal"];
  function reading(
    answers: Record<string, Awaited<ReturnType<PagesOf>>>,
    clock?: () => number,
  ) {
    const read: string[] = [];
    let now = 0;
    let most = 0;
    const support = createManualSupport(async (version) => {
      read.push(version);
      most = Math.max(most, ++now);
      await new Promise((done) => setImmediate(done));
      now -= 1;
      const answer = answers[version];
      if (!answer) throw new Error("document_part_missing");
      return answer;
    }, clock);
    return { support, read, most: () => most };
  }

  it("goes on to the next manual, stops at the first page, and reads each once", async (t) => {
    t.mock.method(console, "error", () => {});
    const { support, read, most } = reading({
      "version-1": { problem: "locked" },
      "version-2": { pages: pages("Overview") },
      "version-3": { pages: pages("", "Shaft seal") },
      "version-4": { pages: pages("Shaft seal") },
    });
    const all = [1, 2, 3, 4].map(manual);
    assert.equal(support.find(all, SEAL), null);
    await Promise.all([support.look(all, SEAL), support.look(all, SEAL)]);
    assert.deepEqual(support.find(all, SEAL), { ...manual(3), page: 2 });
    await support.look(all, SEAL);
    assert.deepEqual(read, ["version-1", "version-2", "version-3"]);
    assert.equal(most(), 1);
    // The answer kept for a manual gives nothing to whoever can't open it.
    assert.equal(support.find([manual(1), manual(2)], SEAL), null);
    assert.equal(support.find([], SEAL), null);
  });

  it("tries again after a busy reader or a failed read, and guesses nothing meanwhile", async (t) => {
    const failed = t.mock.method(console, "error", () => {});
    const answers: Record<string, Awaited<ReturnType<PagesOf>>> = {
      "version-1": { problem: "busy" },
      "version-2": { pages: pages("Shaft seal") },
    };
    const { support, read } = reading(answers);
    const both = [manual(1), manual(2)];
    await support.look(both, SEAL);
    assert.equal(support.find(both, SEAL), null);
    delete answers["version-1"];
    await support.look(both, SEAL);
    assert.equal(failed.mock.callCount(), 1);
    assert.equal(support.find(both, SEAL), null);
    answers["version-1"] = { pages: pages("Overview") };
    await support.look(both, SEAL);
    assert.equal(support.find(both, SEAL)?.document_id, "doc-2");
    assert.equal(read.length, 4);
  });

  it("reads a manual again some minutes after its read was cut short, and has the others meanwhile", async () => {
    // What a read stopped by its time or by the host's memory says, too.
    const answers: Record<string, Awaited<ReturnType<PagesOf>>> = {
      "version-1": { problem: "too_large" },
      "version-2": { pages: pages("Shaft seal") },
    };
    const clock = { now: 0 };
    const { support, read } = reading(answers, () => clock.now);
    const both = [manual(1), manual(2)];
    const found = async () => {
      await support.look(both, SEAL);
      return support.find(both, SEAL);
    };
    assert.deepEqual(await found(), { ...manual(2), page: 1 });
    answers["version-1"] = { pages: pages("", "Shaft seal") };
    clock.now += 10 * 60_000 - 1;
    assert.equal((await found())?.document_id, "doc-2");
    assert.deepEqual(read, ["version-1", "version-2"]);
    clock.now += 1;
    // Until it is read again, what is known stays.
    assert.equal(support.find(both, SEAL)?.document_id, "doc-2");
    assert.equal(support.read([manual(1)], SEAL), true);
    assert.deepEqual(await found(), { ...manual(1), page: 2 });
    clock.now += 60 * 60_000;
    await found();
    assert.deepEqual(read, ["version-1", "version-2", "version-1"]);
  });

  it("never reads again a manual whose own content gives no page", async () => {
    const clock = { now: 0 };
    const { support, read } = reading(
      {
        "version-1": { problem: "locked" },
        "version-2": { problem: "no_text" },
        "version-3": { problem: "unreadable" },
        "version-4": { pages: pages("Overview") },
      },
      () => clock.now,
    );
    const all = [1, 2, 3, 4].map(manual);
    await support.look(all, SEAL);
    clock.now += 24 * 60 * 60_000;
    await support.look(all, SEAL);
    assert.equal(read.length, 4);
    assert.equal(support.find(all, SEAL), null);
  });
});
