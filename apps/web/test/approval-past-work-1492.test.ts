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
