import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { SimilarFixSummary } from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import {
  followSummary,
  SUMMARY_WAIT_MS,
  type Summaries,
  type SummaryShown,
  summaryApi,
  summaryShelf,
} from "../src/work-orders/similar-summary.ts";

// The line a phone keeps for no signal, once Hum has said something else.

const WO = "a0000000-0000-4000-8000-00000000000a";
const OTHER = "a0000000-0000-4000-8000-00000000000b";
const SCOPE = {
  server: "https://hum.test",
  personId: "p",
  siteId: "s",
  access: "Technician",
};
type Said = Answer<SimilarFixSummary, "not_found">;
type Fixes = NonNullable<SimilarFixSummary["summary"]>["fixes"];

const fix = (n: number): Fixes[number] => ({
  id: `b0000000-0000-4000-8000-00000000000${n}`,
  code: `WO-${n}`,
  problem: "Leaking",
  cause: "Dry running",
  remedy: "Replaced",
  parts: [],
  worked_ms: 0,
  completed_at: "2026-08-12T10:00:00.000Z",
  other_asset: null,
});
const LIST = [fix(1), fix(2)];
const line = (text: string, minute: number, fixes = LIST): Said =>
  ({
    kind: "ok",
    value: {
      ai_on: true,
      ready: true,
      summary: { text, written_at: `2026-08-20T07:0${minute}:00.000Z`, fixes },
    },
  }) as Said;
const says = (ai_on: boolean, ready: boolean): Said =>
  ({ kind: "ok", value: { ai_on, ready, summary: null } }) as Said;
const OLD = line("Old line.", 1);
const NEW = line("New line.", 2);
const OFF = says(false, false);
const NOTHING = says(true, false);
const UNWRITTEN = says(true, true);
const REFUSED: Said = { kind: "refused", error: "not_found" };
const DOWN: Said = { kind: "unreachable" };
const land = () => new Promise((done) => setImmediate(done));

function phone() {
  const files = new Map<string, Map<string, string>>();
  const start = () =>
    summaryShelf((name) => {
      const data = files.get(name) ?? new Map<string, string>();
      files.set(name, data);
      return {
        getItemSync: (key) => data.get(key) ?? null,
        setItemSync: (key, value) => void data.set(key, value),
        clearSync: () => data.clear(),
      };
    });
  let shelf = start();
  return {
    get shelf() {
      return shelf;
    },
    restart: () => {
      shelf = start();
    },
    kept: (id = WO, scope = SCOPE) =>
      shelf.open(scope).read(id, "copy")?.text ?? null,
    /** Opens the list; `answers` settles its calls in the order they are made. */
    open({
      id = WO,
      list = LIST,
      copy = () => "copy" as string | null,
      scope = SCOPE,
    } = {}) {
      const answers: ((said: Said) => void)[] = [];
      const shown: SummaryShown[] = [];
      const call = () => new Promise<Said>((done) => answers.push(done));
      const stop = followSummary({
        summaries: {
          api: { read: call, write: call },
          open: () => shelf.open(scope),
        } as unknown as Summaries,
        id,
        list: JSON.stringify(list),
        copy,
        show: (state) => shown.push(state),
      });
      return {
        stop,
        shown,
        async answer(...said: Said[]) {
          for (const each of said) {
            answers.shift()?.(each);
            await land();
          }
        },
      };
    },
  };
}
async function holding(said = OLD) {
  const p = phone();
  await p.open().answer(said);
  assert.ok(p.kept());
  return p;
}

describe("an answer from Hum that doesn't support the kept line", () => {
  for (const [what, said, sheet] of [
    ["counts other work", [line("New line.", 2, [fix(1), fix(3)])], {}],
    ["has no lines written, and none come", [UNWRITTEN, DOWN], {}],
    ["has no lines written, twice", [UNWRITTEN, UNWRITTEN], {}],
    ["has nothing to sum up", [NOTHING], {}],
    ["says AI is off", [OFF], {}],
    ["says the work order isn't theirs", [REFUSED], {}],
    ["refuses to have them written", [UNWRITTEN, REFUSED], {}],
    [
      "has new lines over work this phone holds otherwise",
      [NEW],
      { copy: () => null },
    ],
  ] as [string, Said[], { copy?: () => null }][])
    it(`removes it, also after a restart, when Hum ${what}`, async () => {
      const p = await holding();
      await p.open(sheet).answer(...said);
      assert.equal(p.kept(), null);
      p.restart();
      assert.equal(p.kept(), null);
    });

  it("reads a refusal as Hum's own, and no other 404", async () => {
    const answers = (body: unknown, status: number) =>
      summaryApi("https://hum.test", "t", {
        fetch: async () => Response.json(body, { status }),
      }).read(WO, new AbortController().signal);
    assert.deepEqual(await answers({ error: "not_found" }, 404), REFUSED);
    assert.deepEqual(await answers("no such page", 404), DOWN);
    assert.deepEqual(await answers({ error: "unavailable" }, 503), DOWN);
  });
});

describe("what says nothing about the kept line", () => {
  it("is a lost connection, or one lost before Hum wrote for another", async () => {
    const p = await holding();
    await p.open().answer(DOWN);
    assert.equal(p.kept(), "Old line.");
    await p.open({ id: OTHER }).answer(UNWRITTEN, DOWN);
    assert.equal(p.kept(), "Old line.");
  });

  it("is three seconds without an answer, or one that lands after them", async () => {
    const p = await holding();
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const sheet = p.open();
      mock.timers.tick(SUMMARY_WAIT_MS);
      await sheet.answer(OFF);
      assert.deepEqual(sheet.shown, [null]);
    } finally {
      mock.timers.reset();
    }
    assert.equal(p.kept(), "Old line.");
  });

  it("is that very line again, over a list this screen has yet to renew", async () => {
    const p = await holding();
    const sheet = p.open({ list: [fix(1)] });
    await sheet.answer(OLD);
    assert.deepEqual(sheet.shown, [null]);
    assert.equal(p.kept(), "Old line.");
  });
});

describe("answers that land out of order", () => {
  for (const [what, late] of [
    ["an older line", OLD],
    ["AI off", OFF],
    ["nothing to sum up", NOTHING],
    ["no lines written", UNWRITTEN],
    ["a refusal", REFUSED],
  ] as const) {
    it(`keep the newer line when ${what} lands last`, async () => {
      const p = phone();
      const first = p.open();
      await p.open().answer(NEW);
      await first.answer(late);
      assert.equal(p.kept(), "New line.");
    });
  }

  for (const [what, newer] of [
    ["AI off", OFF],
    ["nothing to sum up", NOTHING],
    ["a refusal", REFUSED],
  ] as const)
    it(`don't bring a line back after ${what}`, async () => {
      const p = await holding();
      const first = p.open();
      await p.open().answer(newer);
      await first.answer(OLD);
      assert.equal(p.kept(), null);
      p.restart();
      assert.equal(p.kept(), null);
    });

  it("don't bring one back that AI off removed from another work order", async () => {
    const p = await holding();
    const first = p.open();
    await p.open({ id: OTHER }).answer(OFF);
    await first.answer(OLD);
    assert.equal(p.kept(), null);
  });

  it("let AI off go only as far as what it is newer than", async () => {
    const p = await holding();
    const off = p.open({ id: OTHER });
    await p.open().answer(NEW);
    await p.open({ id: OTHER }).answer(line("Other line.", 3));
    await off.answer(OFF);
    assert.equal(p.kept(), "New line.");
    assert.equal(p.kept(OTHER), "Other line.");
  });

  it("let a sheet that was closed say nothing, and the reopened one decide", async () => {
    const p = await holding();
    const closed = p.open();
    closed.stop();
    const reopened = p.open();
    await closed.answer(OFF);
    assert.equal(p.kept(), "Old line.");
    await reopened.answer(NEW);
    assert.equal(p.kept(), "New line.");
    await closed.answer(OLD);
    assert.equal(p.kept(), "New line.");
  });
});

describe("a change of who, where or what is held", () => {
  it("keeps a late answer off another person's and another site's lines", async () => {
    for (const change of [{ personId: "q" }, { siteId: "second" }]) {
      const p = phone();
      const scope = { ...SCOPE, ...change };
      const late = p.open();
      await p.open({ scope }).answer(NEW);
      await late.answer(OFF);
      assert.equal(p.kept(WO, scope), "New line.");
      assert.equal(p.kept(), null);
    }
  });

  it("keeps an answer read under roles they no longer have off the new ones", async () => {
    const p = phone();
    const scope = { ...SCOPE, access: "Planner" };
    const late = p.open({ id: OTHER });
    await p.open({ scope }).answer(NEW);
    await late.answer(OLD);
    assert.equal(p.kept(WO, scope), "New line.");
    assert.equal(p.kept(OTHER, scope), null);
  });

  it("saves nothing after sign-out, whichever answer was on its way", async () => {
    const p = await holding();
    const late = p.open();
    p.shelf.clear(SCOPE.server, SCOPE.personId);
    await late.answer(NEW);
    assert.equal(p.kept(), null);
  });

  it("saves nothing while an edit here waits to sync, and leaves Hum's own line alone", async () => {
    const p = await holding();
    let waiting = true;
    const copy = () => (waiting ? null : "copy");
    await p.open({ copy }).answer(OLD);
    assert.equal(p.kept(), "Old line.", "the edit was taken back");
    await p.open({ copy }).answer(NEW);
    assert.equal(p.kept(), null);
    waiting = false;
    await p.open({ copy }).answer(NEW);
    assert.equal(p.kept(), "New line.");
  });
});

it("asks for the answer without sources, and keeps nothing but its lines", async () => {
  const asked: string[] = [];
  const api = summaryApi("https://hum.test", "t", {
    fetch: async (url) => {
      asked.push(url);
      return Response.json(OLD.kind === "ok" && OLD.value);
    },
  });
  const { signal } = new AbortController();
  assert.deepEqual(
    [await api.read(WO, signal), await api.write(WO, signal)],
    [OLD, OLD],
  );
  const at = `https://hum.test/api/work-orders/${WO}/similar-fixes/summary`;
  assert.deepEqual(asked, [at, at]);
  const kept = (await holding()).shelf.open(SCOPE).read(WO, "copy");
  assert.deepEqual(Object.keys(kept ?? {}).sort(), [
    "copy",
    "fetched_at",
    "id",
    "text",
    "written_at",
  ]);
});
