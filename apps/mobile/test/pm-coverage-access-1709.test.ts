import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type * as session from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import {
  coverageAt,
  coverageStore,
} from "../src/pm-compliance/coverage-store.ts";
import { platforms } from "./draw-part.ts";
import {
  complianceProps,
  coverageOf,
  machines,
} from "./phone-reports-1350-compliance.ts";
import {
  goOffline,
  type Step,
  type,
  uuid,
  walk,
} from "./phone-reports-1350-samples.ts";
import { heard } from "./phone-requests-1358-draw.ts";

// Coverage whose read was refused or failed while a save was still out (#1709):
// no answer to what was asked before that brings it back, whichever comes first.

type Said = Answer<session.PmCoverageAnswer, { error: string }>;
const ok = (value: session.PmCoverageAnswer): Said => ({ kind: "ok", value });
const no = (error: string, more = {}): Said => ({
  kind: "refused",
  error: { error, ...more },
});
const view = coverageOf(machines);
const request = (n: number): session.PmExceptionRequest => ({
  method: "POST",
  path: "",
  body: { id: uuid(90 + n), asset_id: uuid(71 + n), reason: "Run to failure." },
});
/** The view once request `n` is saved. */
const savedBy = (n: number, from = view) =>
  coverageOf(
    from.machines.map((machine) =>
      machine.asset.id === uuid(71 + n)
        ? {
            ...machine,
            cover: "excepted" as const,
            exception: {
              id: uuid(90 + n),
              version: 1,
              reason: "Run to failure.",
              by_name: "Site supervisor",
              at: view.as_of.at,
            },
          }
        : machine,
    ),
  );
const landed = savedBy(0);
const conflict = no("pm_exception_changed", {
  by_name: "Robin Vale",
  at: view.as_of.at,
});

/** A store whose reads and saves wait, each answered when a test says so. */
function held() {
  const reads: ((said: Said) => void)[] = [];
  const saves: ((said: Said) => void)[] = [];
  const out: string[] = [];
  const store = coverageStore({
    api: {
      read: () => new Promise<Said>((done) => reads.push(done)),
      write: () => new Promise<Said>((done) => saves.push(done)),
    } as never,
    onLost: (why) => out.push(why),
  });
  const answer = (from: typeof reads) => async (said: Said, nth: number) => {
    const [reply] = from.splice(nth, 1);
    assert.ok(reply, "nothing was asked");
    reply(said);
    await new Promise(setImmediate);
  };
  return {
    store,
    out,
    read: (said: Said, nth = 0) => answer(reads)(said, nth),
    save: (said: Said, nth = 0) => answer(saves)(said, nth),
    reads: () => reads.length,
  };
}
type Held = ReturnType<typeof held>;
/** A view on show, then a read and a save out at once. */
async function both() {
  const page = held();
  void page.store.load();
  await page.read(ok(view));
  void page.store.load();
  return { ...page, saved: page.store.write(request(0)) };
}
const ends = ({ store, reads }: Held, status: string, name = "") => {
  assert.equal(store.view(), null, `${name} brings no view`);
  assert.equal(store.status(), status, name);
  assert.equal(reads(), 0, `${name} starts no read`);
};

const SAVES: [string, Said, boolean][] = [
  ["a save", ok(landed), true],
  ["asset_covered", no("asset_covered"), false],
  ["pm_exception_changed", conflict, false],
  ["not_found", no("not_found"), false],
  ["role_refused", no("role_refused"), false],
  ["no answer", { kind: "unreachable" }, false],
];
const LOSSES: [string, Said, string][] = [
  ["a refused role", no("role_refused"), "gone"],
  ["a lost site", no("not_found"), "gone"],
  ["a server error", no("server_error"), "failed"],
  ["no answer", { kind: "unreachable" }, "failed"],
  ["a session that ended", no("session_ended"), "failed"],
  ["a sign-out", no("signed_out"), "failed"],
];

describe("coverage that was lost under a save (#1709)", () => {
  for (const [loss, denied, status] of LOSSES)
    for (const [name, said, good] of SAVES)
      it(`stays away after ${loss}, then ${name}`, async () => {
        const page = await both();
        await page.read(denied);
        ends(page, status);
        await page.save(said);
        ends(page, status, name);
        const result = await page.saved;
        assert.equal(result.ok, good, "the form hears what happened");
        if (!result.ok) assert.equal(result.now, null);
        // And it can be asked for again.
        const again = page.store.load();
        const now = coverageOf(landed.machines);
        await page.read(ok(now));
        assert.equal(await again, "ok");
        assert.equal(page.store.view(), now);
      });

  for (const [loss, denied, status] of LOSSES)
    it(`goes with ${loss} that comes after the save`, async () => {
      const page = await both();
      await page.save(ok(landed));
      assert.deepEqual(await page.saved, { ok: true });
      assert.equal(page.store.view(), landed);
      await page.read(denied);
      ends(page, status);
    });

  for (const [name, said] of SAVES.slice(1, 4))
    it(`goes when either read is denied after ${name}`, async () => {
      for (const [first, then] of [
        [0, no("role_refused")],
        [0, ok(view)],
        [1, no("role_refused")],
        [1, ok(view)],
      ] as const) {
        const page = await both();
        await page.save(said);
        assert.equal(page.reads(), 2, "the save's own read is out too");
        await page.read(no("role_refused"), first);
        assert.equal(page.store.view(), null);
        assert.equal(page.store.status(), "gone");
        await page.read(then);
        ends(page, "gone");
        const result = await page.saved;
        assert.ok(!result.ok && result.now === null);
      }
    });

  it("goes when the read after a refused role is denied", async () => {
    const page = await both();
    await page.save(no("role_refused"));
    assert.equal(page.store.view(), null);
    await page.read(no("role_refused"));
    await page.read(no("role_refused"));
    ends(page, "gone");
    const result = await page.saved;
    assert.ok(!result.ok && result.now === null);
  });

  it("leaves no other save's answer behind once a role is refused", async () => {
    const page = await both();
    const other = page.store.write(request(1));
    await page.save(no("role_refused"));
    await page.save(ok(savedBy(1)));
    assert.deepEqual(await other, { ok: true });
    assert.equal(page.store.view(), null, "only the new read may show it");
    await page.read(ok(view));
    assert.equal(page.store.view(), null);
    const now = coverageOf(savedBy(1).machines, { may_except: false });
    await page.read(ok(now));
    assert.equal(page.store.view(), now);
    assert.equal(page.reads(), 0);
  });

  it("goes when a save says the session ended, and its read can't undo it", async () => {
    for (const error of ["session_ended", "signed_out"]) {
      const page = await both();
      await page.save(no(error));
      assert.equal((await page.saved).ok, false);
      assert.deepEqual(page.out, [error]);
      assert.equal(page.store.view(), null);
      assert.equal(page.store.status(), "failed");
      await page.read(ok(view));
      ends(page, "failed");
    }
  });

  it("isn't brought back by either of two saves", async () => {
    for (const [denied, status] of [
      [no("role_refused"), "gone"],
      [no("server_error"), "failed"],
    ] as const)
      for (const order of [
        [0, 0],
        [1, 0],
      ]) {
        const page = await both();
        const other = page.store.write(request(1));
        await page.read(denied);
        for (const nth of order) {
          await page.save(nth ? ok(savedBy(1)) : conflict, nth);
          ends(page, status);
        }
        assert.equal((await page.saved).ok, false);
        await other;
      }
  });

  it("shows what was asked for once access is back, whatever comes late", async () => {
    for (const [name, said] of SAVES)
      for (const late of ["before", "after"]) {
        const page = await both();
        await page.read(no("role_refused"));
        const load = page.store.load();
        const now = coverageOf(view.machines);
        if (late === "before") {
          await page.save(said);
          assert.equal(page.store.view(), null);
          assert.equal(page.reads(), 1, `${name}: only the new read`);
        }
        await page.read(ok(now));
        assert.equal(await load, "ok");
        if (late === "after") await page.save(said);
        assert.equal(page.store.view(), now, `${name} ${late}`);
        assert.equal(page.store.status(), "ok");
        assert.equal(page.reads(), 0, `${name} ${late} starts no read`);
      }
  });

  it("still never shows a retry that misses a save that landed", async () => {
    const page = await both();
    await page.read(no("server_error"));
    const retry = page.store.load();
    await page.save(ok(landed));
    assert.equal(page.store.view(), null);
    await page.read(ok(view));
    assert.equal(page.store.view(), null, "from before the save");
    await page.read(ok(landed));
    assert.equal(await retry, "ok");
    assert.equal(page.store.view(), landed);
  });

  it("lets a newer read speak for an older one that failed", async () => {
    const page = await both();
    await page.save(conflict);
    await page.read(no("server_error"));
    assert.equal(page.store.view(), view);
    await page.read(ok(landed), 0);
    assert.equal(page.store.view(), landed);
  });
});

const ADVICE = "Ask an Admin for a role that reads site records.";

for (const platform of platforms)
  describe(`the phone's page when coverage is lost under a save (${platform})`, () => {
    /** The page with a draft written offline, its save and a read both out. */
    async function draft(...steps: ((page: Held) => Step)[]) {
      const coverage = held();
      const messages: string[] = [];
      const words = "Standby boiler only";
      const first: Step[] = [
        () => void coverage.read(ok(view)),
        "Document exception for Palletizer PZ-2",
        type("Reason (required)", words),
        goOffline,
        ({ props }) => {
          props.online = true;
        },
        "Save exception",
      ];
      const { drawn } = await walk(
        "pm-compliance/PmComplianceScreens.tsx",
        "PmComplianceReport",
        {
          ...complianceProps({}),
          coverage: coverage.store,
          onMessage: (said: string) => messages.push(said),
        },
        [...first, ...steps.map((step) => step(coverage))],
        { platform },
      );
      const lines = heard(drawn);
      const shows = (line: string) => lines.includes(line);
      return {
        ...coverage,
        messages,
        lines,
        form: lines.some((line) => line.startsWith("Reason (required)")),
        words: lines.some((line) => line.includes(` = ${words}`)),
        cover: shows("# Machines now"),
        due: shows("# Due work"),
        again: lines.some((line) => /^\[Try again/.test(line)),
      };
    }
    const reads =
      (said: Said, nth = 0) =>
      (page: Held): Step =>
      () =>
        void page.read(said, nth);
    const saves =
      (said: Said) =>
      (page: Held): Step =>
      () =>
        void page.save(said);
    /** How coverage is asked for again once access is back: no button is. */
    const returns = [
      () => goOffline,
      (): Step =>
        ({ props }) => {
          props.online = true;
        },
    ];

    it("starts from a draft with both answers out", async () => {
      const page = await draft();
      assert.deepEqual(
        [page.form, page.words, page.cover, page.due, page.reads()],
        [true, true, false, true, 1],
      );
    });

    for (const [name, said] of SAVES) {
      it(`closes for good, and ${name} after it says and shows nothing`, async () => {
        const denied = no("role_refused");
        for (const steps of [
          [reads(denied), saves(said)],
          [reads(denied), ...returns, reads(ok(view)), saves(said)],
          [reads(denied), ...returns, saves(said), reads(ok(view))],
        ]) {
          const page = await draft(...steps);
          const back = steps.length > 2;
          assert.equal(page.form, false, name);
          assert.deepEqual(page.messages, [], name);
          assert.equal(page.cover, back);
          assert.equal(page.again, false);
          assert.equal(page.lines.includes(ADVICE), !back);
          assert.equal(page.due, true);
          assert.equal(page.reads(), 0);
        }
      });

      it(`keeps coverage away after a failed read, then ${name}`, async () => {
        const page = await draft(reads(no("server_error")), saves(said));
        assert.equal(page.cover, false);
        assert.equal(page.again, true);
        assert.equal(page.reads(), 0);
        const good = said.kind === "ok";
        assert.equal(page.form, !good, "a save that landed is done");
        assert.equal(page.messages.length, good ? 1 : 0);
        if (!good) assert.equal(page.words, true);
      });
    }

    it("says nothing of a save once the session is over", async () => {
      const over: ((page: Held) => Step)[] = [
        reads(no("session_ended")),
        reads(no("signed_out")),
        (page) => () => page.store.close(),
      ];
      for (const end of over) {
        const page = await draft(end, saves(ok(landed)));
        assert.deepEqual(page.messages, []);
        assert.equal(page.store.view(), null);
      }
    });

    it("says who can help when coverage alone is refused, not to try again", async () => {
      for (const error of ["role_refused", "not_found"]) {
        const { lines, due } = await draft(reads(no(error)));
        assert.equal(due, true, "due work is still there");
        assert.ok(lines.includes("# Couldn’t load coverage"));
        assert.ok(lines.includes(ADVICE));
        for (const line of lines) assert.doesNotMatch(line, /try again/i);
        // Nor that this person can't see the report they are looking at.
        for (const line of lines) assert.doesNotMatch(line, /can’t see/);
      }
      const back = await draft(
        reads(no("role_refused")),
        ...returns,
        reads(ok(view)),
      );
      assert.equal(back.cover, true);
      assert.equal(back.lines.includes(ADVICE), false);
    });

    it("still offers to try again when coverage only failed", async () => {
      const down = await draft(reads(no("server_error")));
      assert.equal(down.again, true);
      assert.ok(down.lines.some((line) => /Try again in a moment/.test(line)));
      assert.equal(down.lines.includes(ADVICE), false);
      const back = await draft(
        reads(no("server_error")),
        () => "Try again",
        reads(ok(view)),
      );
      assert.equal(back.cover, true);
    });

    it("closes when the denial comes after the save", async () => {
      const page = await draft(saves(ok(landed)), reads(no("role_refused")));
      assert.deepEqual(
        [page.form, page.cover, page.messages.length, page.reads()],
        [false, false, 1, 0],
      );
      const refused = await draft(saves(conflict), reads(no("role_refused")));
      assert.deepEqual([refused.form, refused.cover], [false, false]);
    });

    it("keeps a form opened since through a lost connection", async () => {
      const page = await draft(
        reads(no("role_refused")),
        saves(conflict),
        ...returns,
        reads(ok(view)),
        () => "Document exception for Palletizer PZ-2",
        ...returns,
        reads(ok(view)),
      );
      assert.deepEqual([page.form, page.cover], [true, true]);
    });

    it("keeps a new form that was opened before the old one is answered", async () => {
      const page = await draft(
        reads(no("role_refused")),
        ...returns,
        reads(ok(view)),
        () => "Document exception for Palletizer PZ-2",
        saves(ok(landed)),
      );
      assert.equal(page.form, true);
      assert.deepEqual(page.messages, []);
    });
  });

it("gives an old store no say once the next roles have theirs, before it is closed (#1709)", async () => {
  // The page is drawn with the new store before React closes the old one.
  const reads: ((said: Said) => void)[] = [];
  const saves: ((said: Said) => void)[] = [];
  const at = coverageAt({
    api: {
      read: () => new Promise<Said>((done) => reads.push(done)),
      write: () => new Promise<Said>((done) => saves.push(done)),
    } as never,
    onLost: () => {},
  });
  const say = async (from: typeof reads, said: Said) => {
    from.shift()?.(said);
    await new Promise(setImmediate);
  };
  const old = at(true);
  void old.load();
  const right = old.right();
  const saving = old.write(request(0));
  const next = at(true);
  void next.load();
  await say(reads, ok({ ...view, may_except: false }));
  assert.equal(next.right(), right, "the old answer takes nothing away");
  assert.equal(old.view(), null);
  await say(reads, ok(view));
  assert.deepEqual(next.view(), view);
  await say(saves, ok(landed));
  assert.deepEqual(await saving, { ok: true });
  assert.equal(next.view(), null, "its save counts for the new one");
  assert.equal(reads.length, 1);
  void old.load();
  assert.equal(reads.length, 1, "and it asks nothing itself");
  old.close();
  await say(reads, ok(landed));
  assert.deepEqual(next.view(), landed);
});
