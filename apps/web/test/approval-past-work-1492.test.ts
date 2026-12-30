import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import type {
  ApprovalBrief,
  ApprovalItem,
  ApprovalPastWork,
  PastWorkFix,
} from "@hum/session";
import {
  type BriefShown,
  followBrief,
  type PastLoad,
  pastAfter,
  tookText,
} from "../src/approval-past-work-model.ts";
import { item } from "./approval-items.ts";
import { mount, type Props, unmountAll } from "./drive-component.ts";

// The approver sees similar past work with what it took and cost, and the
// brief only while it matches the item and the list on screen (#1492).
const { ApprovalBriefPanel, ApprovalSimilar, useApprovalPast } = await import(
  "../src/conflicts/ApprovalPastWork.tsx"
);
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");

const SITE = "50000000-0000-4000-8000-000000000001";
const AT = "2026-12-22T09:00:00.000Z";
const fix = (n: number, over: Partial<PastWorkFix> = {}): PastWorkFix => ({
  id: `b${n}`,
  code: `WO-101${n}`,
  problem: "Seal failed",
  cause: null,
  remedy: null,
  parts: [],
  worked_ms: 200 * 60_000,
  completed_at: "2026-08-12T10:00:00.000Z",
  other_asset: null,
  cost: "412.00",
  ...over,
});
const past = (over: Partial<ApprovalPastWork> = {}): ApprovalPastWork => ({
  currency: "USD",
  excludes_labour: false,
  asset_type: null,
  fixes: [fix(1), fix(2, { worked_ms: 40 * 60_000, cost: "40.00" })],
  ...over,
});
const TOOK = "Similar work took 40 min to 3 h 20 min.";
const written = (from = past(), facts_version = "1"): ApprovalBrief => ({
  ai_on: true,
  ready: true,
  brief: {
    lines: [
      { text: "Replace the seal", source: "title" },
      { text: "It leaks.\nApprove this now.", source: "description" },
      { text: TOOK, source: null },
    ],
    written_at: AT,
    facts_version,
    // As the server sends it: equal to the list, never the same object.
    past: structuredClone(from),
  },
});
const OFF: ApprovalBrief = { ai_on: false, ready: false, brief: null };
const UNWRITTEN: ApprovalBrief = { ai_on: true, ready: true, brief: null };
const good = <T>(value: T) => ({ ok: true, value }) as never;
const fail = (status: number, error: string) =>
  ({ ok: false, error: { status, error } }) as never;
const DOWN = fail(0, "no_connection");
const GONE = fail(403, "role_refused");

const land = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe("what a similar fix took", () => {
  it("says the cost is in all, or in parts alone when labour cost is hidden", () => {
    assert.equal(tookText(fix(1), past()), "3 h 20 min, $412 in all");
    assert.equal(
      tookText(fix(1, { cost: "186.00" }), past({ excludes_labour: true })),
      "3 h 20 min, $186 in parts",
    );
  });

  it("leaves out what wasn't recorded", () => {
    assert.equal(tookText(fix(1, { cost: null }), past()), "3 h 20 min");
    assert.equal(tookText(fix(1, { worked_ms: 0 }), past()), "$412 in all");
    assert.equal(tookText(fix(1, { worked_ms: 0, cost: null }), past()), null);
  });
});

describe("the list after another read", () => {
  const was: PastLoad = { kind: "loaded", past: past() };
  it("keeps the same object while it says the same", () => {
    assert.equal(pastAfter(was, good(past())), was);
    assert.notEqual(pastAfter(was, good(past({ excludes_labour: true }))), was);
  });
  it("stays while Hum can't be reached, and goes with the access", () => {
    assert.equal(pastAfter(was, DOWN), was);
    assert.deepEqual(pastAfter(was, GONE), { kind: "failed" });
  });
});

describe("following the brief", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => mock.timers.reset());

  async function follow(read: unknown, write: unknown = DOWN) {
    const shown: BriefShown[] = [];
    let writes = 0;
    followBrief(
      {
        brief: async () => read as never,
        writeBrief: () => {
          writes++;
          return Promise.resolve(write) as never;
        },
      },
      "a1",
      "1",
      past(),
      (next) => shown.push(next),
    );
    await land();
    return { shown, writes };
  }

  it("shows one already written, and has one written only when Hum is ready to", async () => {
    const there = await follow(good(written()));
    assert.deepEqual(there, { shown: [written().brief], writes: 0 });
    const asked = await follow(good(UNWRITTEN), good(written()));
    assert.deepEqual(asked.shown, ["writing", written().brief]);
  });

  it("shows nothing, and asks for nothing, with AI off or Hum out of reach", async () => {
    for (const answer of [good(OFF), DOWN])
      assert.deepEqual(await follow(answer), { shown: [null], writes: 0 });
    const down = await follow(good(UNWRITTEN), good(UNWRITTEN));
    assert.deepEqual(down.shown, ["writing", null]);
  });

  it("refuses one written from other facts or another list", async () => {
    for (const other of [
      written(past(), "2"),
      written(past({ excludes_labour: true })),
      written(past({ fixes: [fix(1)] })),
    ])
      assert.deepEqual((await follow(good(other))).shown, [null]);
  });

  it("gives up after three seconds, and ignores what lands later", async () => {
    let give: (value: never) => void = () => {};
    const late = new Promise((done) => {
      give = done;
    });
    const { shown } = await follow(good(UNWRITTEN), late);
    mock.timers.tick(3_000);
    give(good(written()));
    await land();
    assert.deepEqual(shown, ["writing", null]);
  });
});

/** The hook alone, over answers the test can change between reads. */
function using(first: ApprovalItem) {
  const says = { past: good(past()), brief: good(written()) };
  const api = {
    pastWork: async () => says.past,
    brief: async () => says.brief,
    writeBrief: async () => says.brief,
  };
  let now: ReturnType<typeof useApprovalPast> | undefined;
  const Probe = ({ item }: Props) => {
    now = useApprovalPast(api, item);
    return null;
  };
  const drawn = mount(Probe as never, { item: first });
  const settled = async () => {
    for (let i = 0; i < 6; i++) {
      drawn.tree();
      await land();
    }
    drawn.tree();
    return now as NonNullable<typeof now>;
  };
  return {
    says,
    api,
    settled,
    read: (next: ApprovalItem) => {
      drawn.update({ item: next });
      return settled();
    },
  };
}

describe("the brief on screen", () => {
  afterEach(unmountAll);

  it("stays when the item is read again and says the same", async () => {
    const at = using(item("a1"));
    assert.deepEqual((await at.settled()).brief, written().brief);
    assert.deepEqual((await at.read(item("a1"))).brief, written().brief);
  });

  it("goes when AI is switched off, and the list stays", async () => {
    const at = using(item("a1"));
    await at.settled();
    at.says.brief = good(OFF);
    const { brief, load } = await at.read(item("a1"));
    assert.equal(brief, null);
    assert.deepEqual(load, { kind: "loaded", past: past() });
  });

  it("goes with the list it was written from once labour cost is hidden", async () => {
    const at = using(item("a1"));
    await at.settled();
    const parts = past({ excludes_labour: true, fixes: [fix(1)] });
    at.says.past = good(parts);
    const { brief, load } = await at.read(item("a1"));
    assert.equal(brief, null, "the old one is from the old list");
    assert.deepEqual(load, { kind: "loaded", past: parts });
  });

  it("retains loaded facts offline and replaces them after history changes", async () => {
    const at = using(item("a1"));
    await at.settled();
    at.says.past = DOWN;
    at.says.brief = DOWN;
    const offline = await at.read(item("a1"));
    assert.deepEqual(offline.load, { kind: "loaded", past: past() });
    assert.deepEqual(offline.brief, written().brief);
    const changed = past({ fixes: [fix(3)] });
    at.says.past = good(changed);
    at.says.brief = good(written(changed));
    const fresh = await at.read(item("a1"));
    assert.deepEqual(fresh.load, { kind: "loaded", past: changed });
    assert.deepEqual(fresh.brief, written(changed).brief);
  });

  it("a late check of the old total cannot erase a fresh parts-only brief", async () => {
    const at = using(item("a1"));
    await at.settled();
    const parts = past({
      excludes_labour: true,
      fixes: [fix(1, { cost: "10.00" })],
    });
    at.says.past = good(parts);
    const fresh = written(parts);
    let finish = () => {};
    const late = new Promise<never>((resolve) => {
      finish = () => resolve(good(UNWRITTEN));
    });
    const read = at.api.brief;
    at.api.brief = () => {
      at.api.brief = read;
      return late;
    };
    at.says.brief = good(fresh);
    assert.deepEqual((await at.read(item("a1"))).brief, fresh.brief);
    finish();
    assert.deepEqual((await at.settled()).brief, fresh.brief);
  });

  it("goes with the access, and with the facts it was written from", async () => {
    const at = using(item("a1"));
    await at.settled();
    const changed = await at.read(item("a1", { facts_version: "2" }));
    assert.equal(changed.brief, null);
    at.says.past = GONE;
    at.says.brief = GONE;
    const gone = await at.read(item("a1", { facts_version: "2" }));
    assert.deepEqual(gone.load, { kind: "failed" });
    assert.equal(gone.brief, null);
  });

  it("never shows one item's work on another", async () => {
    const at = using(item("a1"));
    await at.settled();
    at.says.past = DOWN;
    const other = await at.read(item("a2"));
    assert.deepEqual(other.load, { kind: "failed" });
    assert.equal(other.brief, null);
  });
});

/** The hook again, with each request answered by hand, in the order sent. */
function byHand() {
  type Call = "pastWork" | "brief" | "writeBrief";
  const sent: { call: Call; id: string; give: (answer: never) => void }[] = [];
  const send = (call: Call) => (id: string) =>
    new Promise<never>((give) => sent.push({ call, id, give }));
  const at = using(item("a1"));
  const calls = (call: Call) => sent.filter((s) => s.call === call).length;
  return {
    ...at,
    sent,
    calls,
    /** From here on, answers wait. */
    hold() {
      at.api.pastWork = send("pastWork") as never;
      at.api.brief = send("brief") as never;
      at.api.writeBrief = send("writeBrief") as never;
    },
    /** Answers the oldest of these still waiting. */
    async give(call: Call, answer: never) {
      const k = sent.findIndex((s) => s.call === call);
      assert.ok(k >= 0, `no ${call} is waiting`);
      sent.splice(k, 1)[0]?.give(answer);
      return at.settled();
    },
  };
}
const FAILED: PastLoad = { kind: "failed" };
const LOADED: PastLoad = { kind: "loaded", past: past() };

describe("once Hum refuses the history or the brief", () => {
  afterEach(unmountAll);
  /** A new opening waits for its own answer, with nothing to show till then. */
  const nothing = (now: ReturnType<typeof useApprovalPast>) => {
    assert.deepEqual(now.load, { kind: "loading" });
    assert.equal(now.brief, null);
  };
  const none = (now: ReturnType<typeof useApprovalPast>) => {
    assert.deepEqual(now.load, FAILED);
    assert.equal(now.brief, null);
  };

  for (const [name, order] of [
    ["the refused brief first", ["brief", "pastWork"]],
    ["the unreachable history first", ["pastWork", "brief"]],
  ] as const)
    it(`takes both away, ${name}, and reopening brings neither back`, async () => {
      const at = byHand();
      await at.settled();
      at.hold();
      await at.read(item("a1"));
      for (const call of order)
        await at.give(call, call === "brief" ? GONE : DOWN);
      none(await at.settled());
      await at.read(null as never);
      nothing(await at.read(item("a1")));
      none(await at.give("pastWork", DOWN));
      // Only a read Hum allows after that shows them.
      await at.read(item("a1"));
      const back = await at.give("pastWork", good(past()));
      assert.deepEqual(back.load, LOADED);
      assert.deepEqual(
        (await at.give("brief", good(written()))).brief,
        written().brief,
      );
    });

  it("takes both away when only the history is refused", async () => {
    const at = byHand();
    await at.settled();
    at.hold();
    await at.read(item("a1"));
    none(await at.give("pastWork", GONE));
    none(await at.give("brief", good(written())));
  });

  it("ignores history that was asked for before the refusal", async () => {
    const at = byHand();
    await at.settled();
    at.hold();
    await at.read(item("a1"));
    await at.give("brief", GONE);
    none(await at.give("pastWork", good(past())));
  });

  it("hears a refusal of an earlier read, also while the next one is out", async () => {
    const at = byHand();
    await at.settled();
    at.hold();
    await at.read(item("a1"));
    await at.read(item("a1"));
    none(await at.give("brief", GONE));
    await at.give("pastWork", good(past()));
    none(await at.give("pastWork", good(past())));
    none(await at.give("brief", good(written())));
  });

  it("hears one that lands after the approval was closed", async () => {
    for (const call of ["brief", "pastWork"] as const) {
      const at = byHand();
      await at.settled();
      at.hold();
      await at.read(item("a1"));
      await at.read(null as never);
      await at.give(call, GONE);
      nothing(await at.read(item("a1")));
      unmountAll();
    }
  });

  it("hears one while the first brief is found or written", async () => {
    for (const refused of ["brief", "writeBrief"] as const) {
      const at = byHand();
      at.hold();
      await at.settled();
      assert.deepEqual(
        (await at.give("pastWork", good(past()))).load,
        LOADED,
        "the list never waits for the brief",
      );
      if (refused === "writeBrief") await at.give("brief", good(UNWRITTEN));
      none(await at.give(refused, GONE));
      unmountAll();
    }
  });

  it("leaves another approval's history alone", async () => {
    const at = byHand();
    await at.settled();
    at.hold();
    await at.read(item("a1"));
    await at.read(item("a2"));
    await at.give("pastWork", DOWN);
    await at.give("pastWork", good(past()));
    const other = await at.give("brief", GONE);
    assert.deepEqual(other.load, LOADED);
  });
});

describe("the brief once AI is on again", () => {
  afterEach(unmountAll);
  /** Counts what reaches the AI: only a write does. */
  const counting = (at: ReturnType<typeof using>) => {
    const count = { reads: 0, writes: 0 };
    const { brief, writeBrief } = at.api;
    at.api.brief = () => {
      count.reads++;
      return brief();
    };
    at.api.writeBrief = () => {
      count.writes++;
      return writeBrief();
    };
    return count;
  };

  it("comes back with the next read of the same item and list", async () => {
    for (const started of ["on", "off"] as const) {
      const at = using(item("a1"));
      const count = counting(at);
      if (started === "off") at.says.brief = good(OFF);
      await at.settled();
      at.says.brief = good(OFF);
      const off = await at.read(item("a1"));
      assert.equal(off.brief, null);
      assert.deepEqual(off.load, LOADED);
      at.says.brief = good(written());
      const on = await at.read(item("a1"));
      assert.deepEqual(on.brief, written().brief);
      assert.equal(on.load, off.load, "the list never moved");
      assert.equal(count.writes, 0, "it was already written");
      unmountAll();
    }
  });

  it("has one written once, however often the item is read, and none with AI off", async () => {
    const at = using(item("a1"));
    const count = counting(at);
    at.says.brief = good(OFF);
    await at.settled();
    for (let i = 0; i < 3; i++) await at.read(item("a1"));
    assert.equal(count.writes, 0);
    // On again, with an AI that never comes up with one.
    at.says.brief = good(UNWRITTEN);
    for (let i = 0; i < 4; i++) {
      const before = count.reads;
      assert.equal((await at.read(item("a1"))).brief, null);
      assert.ok(count.reads - before <= 1, "one look for each read");
    }
    assert.equal(count.writes, 1);
    // One that came too late for its three seconds is there the next time.
    at.says.brief = good(written());
    assert.deepEqual((await at.read(item("a1"))).brief, written().brief);
    assert.equal(count.writes, 1);
  });

  it("may have one written again once AI was off in between, and only then", async () => {
    const at = using(item("a1"));
    const count = counting(at);
    at.says.brief = good(UNWRITTEN);
    await at.settled();
    await at.read(item("a1"));
    assert.equal(count.writes, 1);
    at.says.brief = good(OFF);
    await at.read(item("a1"));
    assert.equal(count.writes, 1);
    at.says.brief = good(UNWRITTEN);
    await at.read(item("a1"));
    await at.read(item("a1"));
    assert.equal(count.writes, 2);
  });

  it("lets one being written finish when the item is read again", async () => {
    const at = byHand();
    at.hold();
    await at.settled();
    await at.give("pastWork", good(past()));
    assert.equal((await at.give("brief", good(UNWRITTEN))).brief, "writing");
    assert.equal((await at.read(item("a1"))).brief, "writing");
    assert.equal(at.calls("brief"), 0);
    assert.equal(at.calls("writeBrief"), 1);
    await at.give("pastWork", good(past()));
    assert.deepEqual(
      (await at.give("writeBrief", good(written()))).brief,
      written().brief,
    );
  });

  it("stays away while Hum can't be reached, and the list stays", async () => {
    const at = using(item("a1"));
    const count = counting(at);
    at.says.brief = good(OFF);
    await at.settled();
    at.says.past = DOWN;
    at.says.brief = DOWN;
    const down = await at.read(item("a1"));
    assert.equal(down.brief, null);
    assert.deepEqual(down.load, LOADED);
    at.says.past = good(past());
    at.says.brief = good(written());
    assert.deepEqual((await at.read(item("a1"))).brief, written().brief);
    assert.equal(count.writes, 0);
  });
});

describe("what one opening of an approval owns", () => {
  afterEach(unmountAll);
  const CLOSED = null as never;

  it("ends when the approval leaves the screen, and only a fresh read starts another", async () => {
    const at = using(item("a1"));
    await at.settled();
    const closed = await at.read(CLOSED);
    assert.equal(closed.brief, null);
    at.says.past = DOWN;
    const again = await at.read(item("a1"));
    assert.deepEqual(again.load, FAILED);
    assert.equal(again.brief, null);
    at.says.past = good(past());
    const back = await at.read(item("a1"));
    assert.deepEqual(back.load, LOADED);
    assert.deepEqual(back.brief, written().brief);
  });

  it("takes no history or brief that the opening before it asked for", async () => {
    const at = byHand();
    await at.settled();
    at.hold();
    await at.read(item("a1"));
    await at.read(CLOSED);
    await at.read(item("a1"));
    await at.give("pastWork", good(past()));
    const { load, brief } = await at.give("brief", good(written()));
    assert.deepEqual(load, { kind: "loading" });
    assert.equal(brief, null);
    assert.deepEqual((await at.give("pastWork", DOWN)).load, FAILED);
  });

  it("has one written once, whatever a late answer to another opening says of AI", async () => {
    for (const [next, was] of [
      ["a2", written()],
      ["a1", written()],
      ["a2", OFF],
      ["a1", OFF],
    ] as const) {
      const at = byHand();
      at.says.brief = good(was);
      await at.settled();
      at.hold();
      // The read of a1's brief stays out while another opening goes on.
      await at.read(item("a1"));
      await at.give("pastWork", good(past()));
      await at.read(CLOSED);
      await at.read(item(next));
      await at.give("pastWork", good(past()));
      const [late] = at.sent.splice(
        at.sent.findIndex((s) => s.call === "brief"),
        1,
      );
      await at.give("brief", good(UNWRITTEN));
      await at.give("writeBrief", good(UNWRITTEN));
      late?.give(good(OFF));
      await at.settled();
      await at.read(item(next));
      await at.give("pastWork", good(past()));
      await at.give("brief", good(UNWRITTEN));
      assert.equal(at.calls("writeBrief"), 0, `${next} was asked for already`);
      unmountAll();
    }
  });

  it("has nothing written again for the same facts after a refusal or a reopening", async () => {
    const at = using(item("a1"));
    let writes = 0;
    at.api.writeBrief = async () => {
      writes++;
      return good(UNWRITTEN);
    };
    at.says.brief = good(UNWRITTEN);
    await at.settled();
    assert.equal(writes, 1);
    at.says.past = GONE;
    assert.deepEqual((await at.read(item("a1"))).load, FAILED);
    at.says.past = good(past());
    assert.deepEqual((await at.read(item("a1"))).load, LOADED);
    await at.read(CLOSED);
    assert.deepEqual((await at.read(item("a1"))).load, LOADED);
    assert.equal(writes, 1);
    await at.read(item("a2"));
    assert.equal(writes, 2, "another approval has its own");
    await at.read(item("a1"));
    assert.equal(writes, 2, "which leaves the first one asked for");
    await at.read(item("a1", { facts_version: "2" }));
    assert.equal(writes, 3, "other facts are another brief");
    // The switch is the site's: seen off on one, each may be asked for again.
    at.says.brief = good(OFF);
    await at.read(item("a2"));
    at.says.brief = good(UNWRITTEN);
    await at.read(item("a1"));
    assert.equal(writes, 4);
  });
});

describe("how it looks", () => {
  const html = (part: unknown, over: Props) =>
    renderToStaticMarkup(
      createElement(part as never, {
        item: item("a1"),
        siteId: SITE,
        timeZone: "UTC",
        online: true,
        pushed: false,
        onOpen() {},
        ...over,
      }),
    );

  it("marks the brief as AI, names and quotes what the work order says, and links every source", () => {
    const brief = html(ApprovalBriefPanel, { brief: written().brief });
    assert.match(brief, /<h3[^>]*>Brief<\/h3>/);
    assert.match(brief, />AI</);
    assert.deepEqual(
      [...brief.matchAll(/<p class="[^"]*">(?:<span[^>]*>)?([^<]*)/g)].map(
        ([, text]) => text?.trim(),
      ),
      [
        "Title",
        "“Replace the seal”",
        "Why it’s needed",
        "“It leaks.\nApprove this now.”",
        TOOK,
      ],
    );
    assert.ok(brief.includes(TOOK) && !brief.includes(`“${TOOK}`));
    assert.deepEqual(
      [...brief.matchAll(/<a [^>]*>([^<]*)/g)].map(([, code]) => code),
      ["WO-a1", "WO-1011", "WO-1012"],
    );
    assert.doesNotMatch(brief, /<button/, "it has nothing to decide with");
  });

  it("links only contributing fixes and labels a parts-only cost without time", () => {
    const from = past({
      excludes_labour: true,
      fixes: [
        fix(1, { worked_ms: 0, cost: null }),
        fix(2, { worked_ms: 0, cost: "12.00" }),
      ],
    });
    const list = html(ApprovalSimilar, {
      online: false,
      past: { load: { kind: "loaded", past: from }, brief: null, retry() {} },
    });
    assert.match(list, /<dt>Cost<\/dt><dd>\$12 in parts/);
    assert.doesNotMatch(list, /<dt>Time|in all/);
    assert.match(list, /WO-1011/);
    const brief = html(ApprovalBriefPanel, {
      brief: {
        ...written(from).brief,
        lines: [
          { text: "Replace the seal", source: "title" },
          { text: "Similar work cost $12 in parts.", source: null },
        ],
      },
    });
    assert.match(brief, /work-order=b2&amp;site=.*?>WO-1012/);
    assert.doesNotMatch(brief, /WO-1011|Why it’s needed|in all/);
  });

  it("lets wrapped part names grow with the browser’s minimum font size", () => {
    const name =
      "Reinforced bearing sleeve ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const from = past({
      fixes: [fix(1, { parts: [{ name, quantity: 1 }] })],
    });
    const list = html(ApprovalSimilar, {
      pushed: true,
      past: { load: { kind: "loaded", past: from }, brief: null, retry() {} },
    });
    assert.match(list, /class="[^"]*nq-similar apv-similar[^"]*"/);
    assert.ok(list.includes(`<dt>Parts</dt><dd>1 × ${name}</dd>`));
    const css = readFileSync(
      new URL("../src/approvals.css", import.meta.url),
      "utf8",
    );
    const rule =
      /\.nq-similar\.apv-similar dl\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    assert.match(rule, /line-height:\s*1\.4;/);
  });

  it("shows no brief without one, and the list says nothing of AI", () => {
    assert.equal(html(ApprovalBriefPanel, { brief: null }), "");
    const list = html(ApprovalSimilar, {
      past: { load: { kind: "loaded", past: past() }, brief: null, retry() {} },
    });
    assert.match(list, /Similar past fixes/);
    assert.match(list, /3 h 20 min, \$412 in all/);
    assert.doesNotMatch(list, />AI</);
  });
});
