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

describe("one read of a manual for everything asked of it", () => {
  const SEAL = ["Shaft seal"];
  const GASKET = ["Gasket"];
  const TEN_MINUTES = 600_000;
  const NAMED = pages("Overview", "Shaft seal", "Gasket");
  type Gave = Awaited<ReturnType<PagesOf>>;

  /** A reader that ends a read only when told to, and a clock that stands still. */
  function gated() {
    const read: string[] = [];
    const open: { version: string; end: (gave: Gave | Error) => void }[] = [];
    const clock = { now: 0 };
    const support = createManualSupport(
      (version) =>
        new Promise((done, fail) => {
          read.push(version);
          open.push({
            version,
            end: (gave) => (gave instanceof Error ? fail(gave) : done(gave)),
          });
        }),
      () => clock.now,
    );
    const turn = () => new Promise((done) => setImmediate(done));
    return {
      support,
      read,
      clock,
      page: (n: number, phrases: readonly string[]) =>
        support.find([manual(n)], phrases)?.page ?? null,
      known: (n: number, phrases: readonly string[]) =>
        support.read([manual(n)], phrases),
      /** Asks for each at once, and ends every read that starts with `gave`. */
      async ask(
        asked: [n: number, phrases: readonly string[]][],
        gave: (version: string) => Gave | Error,
      ) {
        let over = false;
        const all = Promise.all(
          asked.map(([n, phrases]) => support.look([manual(n)], phrases)),
        ).then(() => {
          over = true;
        });
        await turn();
        while (!over) {
          // One file at a time, however many are asked for.
          assert.ok(open.length <= 1, `${open.length} files at once`);
          const next = open.shift();
          next?.end(gave(next.version));
          await turn();
        }
        await all;
      },
    };
  }
  const cut = (): Gave => ({ problem: "too_large" });
  const good = (): Gave => ({ pages: NAMED });

  it("reads a manual once for two phrases, and once more ten minutes after it was cut short", async () => {
    const { ask, read, clock, page } = gated();
    const both: [number, string[]][] = [
      [1, SEAL],
      [1, GASKET],
    ];
    const reads: [at: number, read: number][] = [];
    // Cut short again, it waits again.
    for (const at of [0, 599_999, 600_000, 1_199_999]) {
      clock.now = at;
      await ask(both, cut);
      reads.push([at, read.length]);
    }
    assert.deepEqual(reads, [
      [0, 1],
      [599_999, 1],
      [600_000, 2],
      [1_199_999, 2],
    ]);
    clock.now = 2 * TEN_MINUTES;
    await ask([...both, [1, ["Impeller"]]], good);
    assert.equal(read.length, 3);
    assert.deepEqual([page(1, SEAL), page(1, GASKET)], [2, 3]);
    assert.equal(page(1, ["Impeller"]), null);
    clock.now = 9 * TEN_MINUTES;
    await ask(both, good);
    assert.equal(read.length, 3);
  });

  it("starts no read for a phrase first asked during that wait", async () => {
    const { ask, read, clock, page, known } = gated();
    await ask([[1, SEAL]], cut);
    clock.now = TEN_MINUTES - 1;
    await ask([[1, GASKET]], good);
    assert.equal(read.length, 1);
    assert.deepEqual([known(1, GASKET), page(1, GASKET)], [true, null]);
    clock.now = TEN_MINUTES;
    await ask([[1, GASKET]], good);
    assert.equal(read.length, 2);
    assert.equal(page(1, GASKET), 3);
  });

  it("shares a good read, and matches each phrase by itself", async () => {
    const { ask, read, page, known } = gated();
    await ask(
      [
        [1, SEAL],
        [1, GASKET],
        [1, ["Impeller"]],
        [1, SEAL],
      ],
      good,
    );
    assert.deepEqual(read, ["version-1"]);
    assert.deepEqual([page(1, SEAL), page(1, GASKET)], [2, 3]);
    assert.deepEqual(
      [known(1, ["Impeller"]), page(1, ["Impeller"])],
      [true, null],
    );
  });

  it("lets a phrase join a read that has begun", async () => {
    const read: string[] = [];
    let end = (_gave: Gave) => {};
    const support = createManualSupport((version) => {
      read.push(version);
      // A second read would be one too many, and ends by itself.
      if (read.length > 1) return Promise.resolve(good());
      return new Promise((done) => {
        end = done;
      });
    });
    const first = support.look([manual(1)], SEAL);
    await new Promise((done) => setImmediate(done));
    assert.deepEqual(read, ["version-1"]);
    const second = support.look([manual(1)], GASKET);
    await new Promise((done) => setImmediate(done));
    end({ problem: "too_large" });
    await Promise.all([first, second]);
    assert.deepEqual(read, ["version-1"]);
  });

  it("reads a new version at once, whatever its old one waits for", async () => {
    const { ask, read, clock, page } = gated();
    await ask([[1, SEAL]], cut);
    await ask(
      [
        [2, SEAL],
        [2, GASKET],
      ],
      good,
    );
    assert.deepEqual(read, ["version-1", "version-2"]);
    assert.deepEqual([page(2, SEAL), page(2, GASKET)], [2, 3]);
    assert.equal(page(1, SEAL), null);
    // Nor does the new one's page end the old one's wait.
    clock.now = TEN_MINUTES - 1;
    await ask([[1, GASKET]], good);
    assert.equal(read.length, 2);
  });

  it("keeps two versions in flight apart", async () => {
    const { ask, read, clock, page } = gated();
    const all: [number, string[]][] = [
      [1, SEAL],
      [2, SEAL],
      [1, GASKET],
      [2, GASKET],
    ];
    await ask(all, (version) => (version === "version-1" ? cut() : good()));
    assert.deepEqual(read, ["version-1", "version-2"]);
    assert.deepEqual(
      all.map(([n, phrases]) => page(n, phrases)),
      [null, 2, null, 3],
    );
    clock.now = TEN_MINUTES;
    await ask(all, good);
    assert.deepEqual(read, ["version-1", "version-2", "version-1"]);
    assert.deepEqual(
      all.map(([n, phrases]) => page(n, phrases)),
      [2, 2, 3, 3],
    );
  });

  for (const [what, gave, logged] of [
    ["was busy", { problem: "busy" }, 0],
    ["broke", new Error("document_part_missing"), 1],
  ] as const)
    it(`tries again at once for both phrases when the read they shared ${what}`, async (t) => {
      const failed = t.mock.method(console, "error", () => {});
      const { ask, read, page, known } = gated();
      const both: [number, string[]][] = [
        [1, SEAL],
        [1, GASKET],
      ];
      await ask(both, () => gave);
      assert.equal(read.length, 1);
      assert.equal(failed.mock.callCount(), logged);
      assert.deepEqual([known(1, SEAL), known(1, GASKET)], [false, false]);
      await ask(both, good);
      assert.equal(read.length, 2);
      assert.deepEqual([page(1, SEAL), page(1, GASKET)], [2, 3]);
    });

  for (const problem of ["locked", "no_text", "not_pdf", "unreadable"] as const)
    it(`never reads again, for any phrase, a manual that is ${problem}`, async () => {
      const { ask, read, clock, page, known } = gated();
      await ask([[1, SEAL]], () => ({ problem }));
      clock.now = 100 * TEN_MINUTES;
      await ask(
        [
          [1, SEAL],
          [1, GASKET],
        ],
        good,
      );
      assert.equal(read.length, 1);
      assert.deepEqual([known(1, GASKET), page(1, GASKET)], [true, null]);
    });

  it("forgets the oldest of 500 manuals without pages, and never one being read", async () => {
    const { ask, read, page } = gated();
    const locked = (): Gave => ({ problem: "locked" });
    for (let n = 1; n <= 500; n += 1) await ask([[n, SEAL]], locked);
    await ask([[1, GASKET]], locked);
    assert.equal(read.length, 500);
    // The first one's place goes to 501 while 502 waits its turn.
    await ask(
      [
        [501, SEAL],
        [502, SEAL],
        [502, GASKET],
      ],
      (version) => (version === "version-501" ? locked() : good()),
    );
    assert.equal(read.length, 502);
    assert.deepEqual([page(502, SEAL), page(502, GASKET)], [2, 3]);
    await ask([[2, SEAL]], locked);
    assert.equal(read.length, 502);
    await ask([[1, SEAL]], locked);
    assert.deepEqual(read.slice(502), ["version-1"]);
  });

  it("forgets the oldest of 500 answers, and holds the text of the last manual alone", async () => {
    const { ask, read, page } = gated();
    for (let n = 0; n <= 500; n += 1) await ask([[1, [`Part ${n}`]]], good);
    assert.equal(read.length, 1);
    await ask([[2, SEAL]], good);
    assert.equal(read.length, 2);
    await ask([[1, ["Part 500"]]], good);
    assert.equal(read.length, 2);
    await ask([[1, ["Part 0"]]], good);
    assert.deepEqual(read, ["version-1", "version-2", "version-1"]);
    assert.equal(page(2, SEAL), 2);
  });

  it("lets ten lookups wait, and the next one asks again later", async () => {
    const { ask, read, page, known } = gated();
    const parts = Array.from({ length: 10 }, (_, n) => [`Part ${n}`]);
    await ask(
      [...parts, SEAL].map((phrases) => [1, phrases]),
      good,
    );
    assert.equal(read.length, 1);
    assert.deepEqual([known(1, ["Part 9"]), known(1, SEAL)], [true, false]);
    await ask([[1, SEAL]], good);
    assert.equal(read.length, 1);
    assert.equal(page(1, SEAL), 2);
  });
});
