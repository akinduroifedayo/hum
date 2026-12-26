import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type { ApprovalItem, SimilarWork } from "@hum/session";
import type { ApprovalFailure, ApprovalsApi } from "../src/approvals-api.ts";
import type { Approvals } from "../src/conflicts/useApprovals.ts";
import {
  decision,
  evidence,
  GRACE,
  item,
  queue,
  SAM,
  similar,
  written,
} from "./approval-items.ts";
import {
  type Drawn,
  deep,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { settle } from "./drive-form.ts";

const { ApprovalsInbox } = await import("../src/conflicts/ApprovalsInbox.tsx");
const { ApprovalBrief } = await import("../src/conflicts/ApprovalBrief.tsx");
const { SimilarFixesPanel } = await import(
  "../src/work-orders/SimilarFixesPanel.tsx"
);

const page = globalThis as { document?: unknown };
before(() => {
  page.document = {
    visibilityState: "visible",
    querySelector: () => null,
    querySelectorAll: () => [],
  };
});
afterEach(unmountAll);
after(() => {
  delete page.document;
});

const good = <T>(value: T) => ({ ok: true as const, value });
const refused = (error: ApprovalFailure) => ({ ok: false as const, error });
const never = () => new Promise<never>(() => {});
const MINE = { labour: "90.00", total: "90.00" };
const mine = (over: Partial<SimilarWork> = {}) =>
  evidence("a1", { similar: [similar("w1", MINE, over)] });

/** The Inbox with two approvals, each call it made, and what it draws. */
async function inbox(over: Partial<ApprovalsApi> = {}, props: Props = {}) {
  const items: Record<string, ApprovalItem> = {
    a1: item("a1"),
    a2: item("a2", { asked_at: "2026-12-22T15:00:00.000Z" }),
  };
  const calls: string[] = [];
  const itemOf = (id: string) => {
    const found = items[id];
    assert.ok(found, `no item ${id}`);
    return found;
  };
  const api: ApprovalsApi = {
    queue: async () => good(queue([])),
    item: async (id) => good(itemOf(id)),
    evidence: async (id) =>
      good(id === "a1" ? mine() : evidence(id, { similar: [] })),
    brief: async () => good(written("1")),
    decide: async (id, input) =>
      good(decision(id, { decision: input.decision })),
    reassign: async (id) =>
      good({
        approval_id: id,
        work_order_id: `w-${id}`,
        version: 2,
        approver: SAM,
      }),
    ...over,
  };
  const logged: ApprovalsApi = {
    ...api,
    item: (id, automatic) => {
      calls.push(`item ${id}`);
      return api.item(id, automatic);
    },
    evidence: (id, ...rest) => {
      calls.push(`evidence ${id}`);
      return api.evidence(id, ...rest);
    },
    brief: (id, ...rest) => {
      calls.push(`brief ${id}`);
      return api.brief(id, ...rest);
    },
    decide: (id, input) => {
      calls.push(`decide ${id}`);
      return api.decide(id, input);
    },
  };
  const approvals: Approvals = {
    queue: queue([
      item("a1"),
      item("a2", { asked_at: "2026-12-22T15:00:00.000Z" }),
    ]),
    shown: true,
    failed: false,
    scope: "me",
    setScope() {},
    reload() {},
    answered() {},
    reasons: {},
    setReason() {},
    hold() {},
  };
  const now: Props = {
    api: logged,
    approvals,
    siteId: "s1",
    access: "grace:Manager",
    assetTypeOf: () => "Filler",
    openSource: {},
    personId: GRACE.id,
    siteName: "Dallas Plant 02",
    timeZone: "America/Chicago",
    layout: "wide",
    online: true,
    segments: null,
    opening: null,
    onOpened() {},
    notify() {},
    onOpenOrder() {},
    onSignedOut: () => calls.push("signed out"),
    ...props,
  };
  const renders: unknown[] = [];
  const Inbox = ApprovalsInbox as Drawn["type"];
  assert.ok(typeof Inbox === "function");
  const drawn = mount((props: Props) => {
    const next = Inbox(props);
    renders.push(next);
    return next;
  }, now);
  const tree = () => drawn.tree();
  const sheet = () =>
    elements(tree()).find((e) => nameOf(e) === "ApprovalItemView")?.props;
  const at = {
    props: now,
    items,
    calls,
    update: (next: Props) => drawn.update(Object.assign(now, next)),
    tree,
    sheet,
    brief: () => sheet()?.brief?.props.brief,
    similar: () => sheet()?.similar?.props.load,
    /** The panels in every render this change causes before anything answers. */
    rendersAfter(change: Props) {
      renders.length = 0;
      at.update(change);
      tree();
      return renders.map((drawn) => {
        const sheet = elements(drawn).find(
          (e) => nameOf(e) === "ApprovalItemView",
        );
        return [
          sheet?.props.similar?.props.load,
          sheet?.props.brief?.props.brief,
        ];
      });
    },
    foot: () => one(tree(), "ApprovalFoot").props,
    open(id: string) {
      const row = elements(tree()).find(
        (e) => nameOf(e) === "Row" && e.props.row?.row.approval_id === id,
      );
      assert.ok(row, `no row ${id}`);
      row.props.onOpen(id, false);
    },
    async settled() {
      for (let turn = 0; turn < 6; turn++) {
        tree();
        await settle();
      }
      tree();
    },
  };
  await at.settled();
  return at;
}

describe("the evidence and the brief on the approver's item (#1492)", () => {
  it("reads the item, then the evidence, then the brief", async () => {
    const at = await inbox();
    assert.deepEqual(at.calls, ["item a1", "evidence a1", "brief a1"]);
    assert.deepEqual(at.brief(), written("1").brief);
    assert.deepEqual(at.similar(), mine().similar);
  });

  for (const [name, over] of [
    ["the evidence hangs", { evidence: never }],
    [
      "the evidence fails",
      { evidence: async () => refused({ error: "server_error", status: 500 }) },
    ],
    [
      "the evidence answers 409 every time",
      {
        evidence: async () =>
          refused({ error: "approval_work_changed", changes: [] }),
      },
    ],
    ["the AI hangs", { brief: never }],
    [
      "the brief is refused",
      { brief: async () => refused({ error: "role_refused" }) },
    ],
  ] satisfies [string, Partial<ApprovalsApi>][])
    it(`keeps the item and answers at once while ${name}`, async () => {
      const at = await inbox(over);
      assert.equal(at.sheet()?.item.approval_id, "a1");
      const foot = at.foot();
      assert.deepEqual(
        [foot.foot.kind, foot.sending, foot.settling, foot.checking],
        ["decide", false, false, false],
      );
      const reads = at.calls.filter((call) => call === "item a1").length;
      assert.ok(reads <= 2, `the item was read ${reads} times`);
      foot.onApprove();
      await at.settled();
      assert.ok(at.calls.includes("decide a1"));
      assert.equal(at.sheet()?.item.approval_id, "a2");
    });

  it("draws nothing of the last item, reader, role or scope for even one render", async () => {
    const { approvals } = (await inbox()).props;
    for (const change of [
      { access: "someone-else:Manager" },
      { access: "grace:Supervisor" },
      { siteId: "s2" },
      { approvals: { ...approvals, scope: "everyone" } },
    ]) {
      const at = await inbox();
      assert.ok(at.brief());
      const renders = at.rendersAfter(change);
      assert.ok(renders.length > 0);
      for (const render of renders)
        assert.deepEqual(render, ["loading", null], JSON.stringify(change));
      unmountAll();
    }
  });

  it("goes with the facts when they change", async () => {
    const at = await inbox();
    at.items.a1 = item("a1", { facts_version: "2" });
    at.update({ online: false });
    at.tree();
    at.update({ online: true });
    at.tree();
    await settle();
    assert.equal(at.sheet()?.item.facts_version, "2");
    assert.deepEqual([at.similar(), at.brief()], ["loading", null]);
  });

  it("takes both away, and the item, once the role is gone", async () => {
    let gone = false;
    const lost = () => refused({ error: "role_refused" });
    const at = await inbox({
      item: async (id) => (gone ? lost() : good(item(id))),
      evidence: async () => (gone ? lost() : good(mine())),
    });
    assert.ok(at.brief());
    gone = true;
    at.update({ online: false });
    at.tree();
    at.update({ online: true });
    await at.settled();
    assert.equal(at.sheet(), undefined);
  });

  it("signs out once, by the item's own answer", async () => {
    let ended = false;
    const over = () => refused({ error: "session_ended" });
    const at = await inbox({
      item: async (id) => (ended ? over() : good(item(id))),
      evidence: async () => {
        ended = true;
        return over();
      },
    });
    assert.deepEqual(
      at.calls.filter((call) => call === "signed out"),
      ["signed out"],
    );
  });
});

describe("`Brief`", () => {
  const { brief } = written("1");
  const draw = (over: Props = {}) =>
    deep(ApprovalBrief as never, {
      brief,
      siteId: "s1",
      timeZone: "America/Chicago",
      onOpenOrder() {},
      onOpenSource: () => undefined,
      ...over,
    });
  const words = (tree: unknown): string =>
    typeof tree === "string" || typeof tree === "number"
      ? String(tree)
      : Array.isArray(tree)
        ? tree.map(words).join("")
        : tree && typeof tree === "object" && "props" in tree
          ? words((tree as Drawn).props.children)
          : "";

  it("reads as AI, then the lines, then each source once, then when", () => {
    const at = (drawn: Drawn[], test: (e: Drawn) => boolean) =>
      drawn.findIndex(test);
    const drawn = draw();
    assert.match(words(drawn.find((e) => e.type === "h3")), /^AI/);
    const order = [
      at(drawn, (e) => e.type === "h3"),
      at(drawn, (e) => words(e) === "The work type is Corrective."),
      at(drawn, (e) => e.type === "a"),
      at(drawn, (e) => e.type === "time"),
    ];
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    assert.ok(!order.includes(-1));
    assert.deepEqual(drawn.filter((e) => e.type === "a").map(words), [
      "WO-a1",
      "WO-w1",
    ]);
    assert.ok(drawn.some((e) => e.type === "li" && words(e) === ""));
    assert.equal(drawn.filter((e) => e.type === "button").length, 0);
  });

  it("is two still bars while awaited, and nothing at all without one", () => {
    const bars = draw({ brief: "awaited" });
    assert.equal(
      bars.filter((e) => e.props.className === "hum-skeleton").length,
      2,
    );
    assert.equal(
      bars[0]?.props["aria-hidden"] ?? bars[1]?.props["aria-hidden"],
      "true",
    );
    assert.deepEqual(draw({ brief: null }), []);
  });
});

describe("the shared panel", () => {
  const draw = (level: 2 | 3) =>
    deep(SimilarFixesPanel as never, {
      level,
      load: [similar("w1", MINE), similar("w2")],
      siteId: "s1",
      scope: { kind: "asset" },
      timeZone: "America/Chicago",
      online: true,
      onOpen() {},
      onRetry() {},
    }).map(nameOf);

  it("nests its headings under the page it is on, with one link for each fix", () => {
    assert.deepEqual(
      draw(3).filter((name) => /^(h\d|a|li)$/.test(name)),
      ["h3", "li", "h4", "a", "li", "h4", "a"],
    );
    assert.deepEqual(
      draw(2).filter((name) => /^h\d$/.test(name)),
      ["h2", "h3", "h3"],
    );
  });
});
