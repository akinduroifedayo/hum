import assert from "node:assert/strict";
import {
  after,
  afterEach,
  before,
  describe,
  it,
  type TestContext,
} from "node:test";
import type { ApprovalItem } from "@hum/session";
import type { ApprovalResult, ApprovalsApi } from "../src/approvals-api.ts";
import type { Approvals } from "../src/conflicts/useApprovals.ts";
import { decision, GRACE, item, PRIYA, queue, SAM } from "./approval-items.ts";
import {
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { mountPart, send, settle, type } from "./drive-form.ts";

// The approval queue answers only for the item on screen, whatever arrives
// late, and never loses a typed reason (#1488).
const { ApprovalsInbox } = await import("../src/conflicts/ApprovalsInbox.tsx");
const { ApprovalFoot } = await import("../src/conflicts/ApprovalItemView.tsx");
const { useApprovals } = await import("../src/conflicts/useApprovals.ts");
const { renderToStaticMarkup } = await import("react-dom/server");

const page = globalThis as { document?: unknown };
before(() => {
  page.document = {
    visibilityState: "visible",
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
});
afterEach(unmountAll);
after(() => {
  delete page.document;
});

const fail = (error: object) =>
  ({ ok: false, error: { status: 409, ...error } }) as never;
const NO_PAST_WORK = {
  currency: "USD",
  excludes_labour: true,
  asset_type: null,
  fixes: [],
};
const good = <T>(value: T) => ({ ok: true, value }) as never;
/** An answer the test gives when it chooses. */
function later<T>() {
  let give: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    give = done;
  });
  return { promise, give };
}

function inbox(over: Partial<ApprovalsApi> = {}, props: Props = {}) {
  const items: Record<string, ApprovalItem> = {
    a1: item("a1"),
    a2: item("a2", { asked_at: "2026-12-22T15:00:00.000Z" }),
  };
  const calls: [string, string, unknown?][] = [];
  const said: string[] = [];
  const held: boolean[] = [];
  const api: ApprovalsApi = {
    queue: async () => good(queue([])),
    item: async (id) => good(items[id]),
    decide: async (id, input) =>
      good(
        decision(id, {
          decision: input.decision,
          reason: "reason" in input ? (input.reason ?? null) : null,
        }),
      ),
    reassign: async () => good({ version: 2, approver: SAM }),
    pastWork: async () => good(NO_PAST_WORK),
    brief: async () => fail({ error: "no_connection" }),
    writeBrief: async () => fail({ error: "no_connection" }),
    ...over,
  };
  const count =
    <A extends unknown[], R>(name: string, run: (...args: A) => R) =>
    (...args: A) => {
      calls.push([name, String(args[0]), args[1]]);
      return run(...args);
    };
  const approvals: Approvals = {
    queue: queue(Object.values(items) as never),
    shown: true,
    known: true,
    failed: false,
    scope: "me",
    setScope() {},
    reload() {},
    answered(id) {
      approvals.queue = queue(
        (approvals.queue?.items ?? []).filter((i) => i.approval_id !== id),
      );
    },
    reasons: {},
    setReason(id, reason) {
      const { [id]: _, ...rest } = approvals.reasons;
      now.approvals = Object.assign(approvals, {
        reasons: reason === null ? rest : { ...rest, [id]: reason },
      });
      drawn.update(now);
    },
    hold: (on) => held.push(on),
  };
  const now: Props = {
    api: {
      ...api,
      item: count("item", api.item),
      decide: count("decide", api.decide),
      reassign: count("reassign", api.reassign),
    },
    approvals,
    personId: GRACE.id,
    siteName: "Dallas Plant 02",
    timeZone: "America/Chicago",
    layout: "wide",
    online: true,
    segments: null,
    opening: null,
    onOpened() {},
    notify: (text: string) => said.push(text),
    onOpenOrder() {},
    counts: { reloadCounts() {}, answeringApproval: () => () => {} },
    onSignedOut: () => said.push("signed out"),
    ...props,
  };
  const drawn = mount(ApprovalsInbox as never, now);
  const tree = () => drawn.tree();
  const find = (name: string) =>
    elements(tree()).find((element) => nameOf(element) === name);
  return {
    ...drawn,
    items,
    approvals,
    calls,
    said,
    held,
    update: (next: Props) => drawn.update(Object.assign(now, next)),
    find,
    foot: () => one(tree(), "ApprovalFoot").props,
    shown: () => find("ApprovalItemView")?.props.item.approval_id,
    /** What the page's one live region holds. */
    spoken: (): string =>
      elements(tree()).find((e) => e.props.role === "status")?.props.children,
    writes: () => calls.filter(([name]) => name !== "item"),
    row(id: string) {
      const row = elements(tree()).find(
        (element) =>
          nameOf(element) === "Row" &&
          element.props.row?.row.approval_id === id,
      );
      assert.ok(row, `no row ${id}`);
      return row.props;
    },
    async settled() {
      for (let turn = 0; turn < 4; turn++) {
        tree();
        await settle();
      }
      tree();
    },
  };
}
type Inbox = ReturnType<typeof inbox>;
async function ready(...args: Parameters<typeof inbox>) {
  const it = inbox(...args);
  await it.settled();
  return it;
}
/** Opens the reject dialog and fills the reason in. */
function typeReason(at: Inbox, reason: string) {
  at.foot().onReject();
  const dialog = mountPart(at, "RejectApproval", { redraw: true });
  type(dialog, "Reason", reason);
  return dialog;
}

describe("an answer is for the item it was pressed on", () => {
  it("approves with the facts on screen, then goes on to the next", async () => {
    const at = await ready();
    assert.equal(at.shown(), "a1");
    at.foot().onApprove();
    await at.settled();
    assert.deepEqual(at.writes(), [
      ["decide", "a1", { facts_version: "1", decision: "approved" }],
    ]);
    assert.equal(at.shown(), "a2");
    assert.equal(at.row("a1").row.decision, "approved", "it stays, marked");
  });

  it("sends once however often it is pressed", async () => {
    const wait = later<never>();
    const at = await ready({ decide: () => wait.promise });
    const { onApprove } = at.foot();
    onApprove();
    at.tree();
    at.foot().onApprove();
    assert.equal(at.foot().sending, true);
    assert.equal(at.writes().length, 1);
  });

  it("leaves a second item alone when the first one's answer comes late", async () => {
    const wait = later<never>();
    const at = await ready({ decide: () => wait.promise });
    at.foot().onApprove();
    at.row("a2").onOpen("a2", false);
    await at.settled();
    wait.give(good(decision("a1")));
    await at.settled();
    assert.equal(at.shown(), "a2");
    assert.equal(at.foot().sending, false);
    assert.equal(at.writes().length, 1);
  });

  it("says a late refusal in words that name the item, not on the open one", async () => {
    const wait = later<never>();
    const at = await ready({ decide: () => wait.promise });
    at.foot().onApprove();
    at.row("a2").onOpen("a2", false);
    await at.settled();
    wait.give(fail({ error: "no_connection" }));
    await at.settled();
    assert.equal(at.foot().unknown, false);
    assert.equal(at.said.length, 1);
    assert.match(at.said[0] ?? "", /Job a1/);
    at.row("a1").onOpen("a1", false);
    await at.settled();
    assert.equal(at.foot().unknown, true, "a1 still can't say");
  });

  it("never draws a slow read over the item opened after it", async () => {
    const slow = later<ApprovalResult<ApprovalItem>>();
    const at = await ready({
      item: (id) =>
        id === "a1" ? slow.promise : Promise.resolve(good(item(id))),
    });
    at.row("a2").onOpen("a2", false);
    await at.settled();
    slow.give(good(item("a1")));
    await at.settled();
    assert.equal(at.shown(), "a2");
    assert.equal(at.foot().item.approval_id, "a2");
  });
});

describe("a rejection", () => {
  it("sends nothing for a blank or long reason, and the trimmed words once", async () => {
    const at = await ready();
    const dialog = typeReason(at, "   ");
    send(dialog);
    type(dialog, "Reason", "x".repeat(501));
    send(dialog);
    assert.deepEqual(at.writes(), []);
    type(dialog, "Reason", "  Get a second quote.  ");
    send(dialog);
    await at.settled();
    assert.deepEqual(at.writes(), [
      [
        "decide",
        "a1",
        {
          facts_version: "1",
          decision: "rejected",
          reason: "Get a second quote.",
        },
      ],
    ]);
  });

  it("keeps the facts it was opened on, so changed ones can't be rejected unseen", async () => {
    const at = await ready({
      decide: async () =>
        fail({
          error: "approval_work_changed",
          changes: [
            {
              field: "estimated_cost",
              by: PRIYA,
              at: "2026-12-23T15:20:00.000Z",
            },
          ],
        }),
    });
    const dialog = typeReason(at, "Too much.");
    at.items.a1 = item("a1", { estimated_cost: 5200, facts_version: "2" });
    send(dialog);
    await at.settled();
    assert.deepEqual(
      at.writes().map(([, , sent]) => (sent as Props).facts_version),
      ["1"],
    );
    assert.equal(at.find("RejectApproval"), undefined);
    assert.equal(at.foot().item.facts_version, "2");
    assert.equal(at.foot().changes[0].by, PRIYA.name);
    assert.equal(at.foot().settling, true, "a press meant for the old facts");
    at.foot().onReject();
    assert.equal(one(at.tree(), "RejectApproval").props.reason, "Too much.");
  });

  it("keeps what was typed to copy when someone else decided first", async () => {
    const at = await ready({
      decide: async () =>
        fail({
          error: "approval_decided",
          decided: decision("a1", { by: SAM, decided_as: "backup" }),
        }),
    });
    at.items.a1 = item("a1", {
      state: "approved",
      waits_for: null,
      decided: decision("a1", { by: SAM, decided_as: "backup" }),
    });
    send(typeReason(at, "Wait for spring."));
    await at.settled();
    const foot = at.foot();
    assert.match(foot.foot.title, /^Sam Kim approved this/);
    assert.equal(foot.unsent, "Wait for spring.");
    assert.equal(at.shown(), "a1", "it doesn't move on by itself");
    foot.onNext();
    await at.settled();
    assert.equal(at.shown(), "a2");
  });

  it("closes the dialog when the authority lapses, and takes the facts away", async () => {
    let gone = false;
    const at = await ready({
      item: async (id) =>
        gone ? fail({ error: "not_found" }) : good(item(id)),
      decide: async () => {
        gone = true;
        return fail({ error: "not_found" });
      },
    });
    send(typeReason(at, "Wait for spring."));
    await at.settled();
    assert.equal(at.find("RejectApproval"), undefined);
    assert.equal(at.shown(), undefined);
    assert.equal(at.find("ApprovalFoot"), undefined);
    assert.equal(at.find("ApprovalAside"), undefined);
    assert.equal(at.find("UnsentReason")?.props.reason, "Wait for spring.");
    assert.equal(at.held.at(-1), true, "the queue stays to copy it from");
  });
});

describe("past work and the brief once the approval itself is refused (#1492)", () => {
  const PAST = {
    ...NO_PAST_WORK,
    excludes_labour: false,
    fixes: [{ id: "b1", cost: "412.00" }],
  };
  const DOWN = { error: "no_connection" };
  const REFUSED = { error: "role_refused" };
  /** Open with its history and brief, over answers the test changes. */
  async function opened(over: Partial<ApprovalsApi> = {}, props: Props = {}) {
    const says = {
      item: null as object | null,
      past: null as object | null,
    };
    const at = await ready(
      {
        item: async (id) => (says.item ? fail(says.item) : good(item(id))),
        pastWork: async () => (says.past ? fail(says.past) : good(PAST)),
        brief: async () =>
          good({
            ai_on: true,
            ready: true,
            brief: {
              lines: [],
              written_at: "2026-12-22T09:00:00.000Z",
              facts_version: "1",
              past: structuredClone(PAST),
            },
          }),
        ...over,
      },
      props,
    );
    const seen = () => {
      const past = at.find("ApprovalSimilar")?.props.past;
      return past && [past.load.kind, past.brief !== null];
    };
    return { ...at, says, seen };
  }
  const poll = async (t: TestContext, at: { settled(): Promise<void> }) => {
    t.mock.timers.tick(15_000);
    await at.settled();
  };

  it("ends them with the item, and a later read of the item alone brings neither back", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const at = await opened();
    assert.deepEqual(at.seen(), ["loaded", true]);
    at.says.item = REFUSED;
    await poll(t, at);
    assert.equal(at.shown(), undefined);
    at.says.item = null;
    at.says.past = DOWN;
    await poll(t, at);
    assert.equal(at.shown(), "a1");
    assert.deepEqual(at.seen(), ["failed", false]);
    at.says.past = null;
    await poll(t, at);
    assert.deepEqual(at.seen(), ["loaded", true], "Hum allows both again");
  });

  it("ends them when an answer is refused, also when the item is read again at once", async () => {
    for (const sent of ["decide", "reassign"] as const) {
      let refuse = () => {};
      const at = await opened({
        item: async (id) =>
          good(item(id, { reassign: { people: [SAM], rule: null } as never })),
        [sent]: async () => {
          refuse();
          return fail(REFUSED);
        },
      });
      refuse = () => {
        at.says.past = DOWN;
      };
      assert.deepEqual(at.seen(), ["loaded", true]);
      if (sent === "decide") at.foot().onApprove();
      else {
        at.foot().onReassign();
        one(at.tree(), "ReassignApproval").props.onReassign(SAM.id);
      }
      await at.settled();
      assert.equal(at.shown(), "a1");
      assert.deepEqual(at.seen(), ["failed", false], sent);
      unmountAll();
    }
  });

  it("ends them on a refusal that a newer read overtook", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    for (const newer of [fail(DOWN), good(item("a1"))]) {
      const reads: ((answer: never) => void)[] = [];
      let hold = false;
      const at = await opened({
        item: (id) =>
          hold
            ? new Promise<never>((give) => reads.push(give))
            : Promise.resolve(good(item(id))),
      });
      hold = true;
      await poll(t, at);
      await poll(t, at);
      at.says.past = DOWN;
      reads[0]?.(fail(REFUSED));
      await at.settled();
      reads[1]?.(newer);
      await at.settled();
      assert.equal(at.shown(), "a1");
      assert.deepEqual(at.seen(), ["failed", false]);
      unmountAll();
    }
  });

  it("ends them on Back, so reopening needs its own read", async () => {
    const at = await opened({}, { layout: "compact", opening: { id: "a1" } });
    at.update({ opening: null });
    await at.settled();
    assert.deepEqual(at.seen(), ["loaded", true]);
    one(at.tree(), "SheetHead").props.back.onBack();
    await at.settled();
    assert.equal(at.shown(), undefined);
    at.says.past = DOWN;
    at.row("a1").onOpen("a1", false);
    await at.settled();
    assert.deepEqual(at.seen(), ["failed", false]);
  });

  it("keeps them while Hum can't be reached", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const at = await opened();
    at.says.past = DOWN;
    await poll(t, at);
    assert.deepEqual(at.seen(), ["loaded", true]);
    at.says.item = DOWN;
    await poll(t, at);
    assert.deepEqual(at.seen(), ["loaded", true]);
  });
});

describe("a refusal whose item can't be read again", () => {
  const changes = [
    { field: "estimated_cost", by: PRIYA, at: "2026-12-23T15:20:00.000Z" },
  ] as const;

  it("says the answer wasn't recorded, and takes none on the old facts", async () => {
    let down = false;
    const at = await ready({
      item: async (id) =>
        down
          ? fail({ error: "server_error" })
          : good(item(id, { estimated_cost: 5200, facts_version: "2" })),
      decide: async () => {
        down = true;
        return fail({ error: "approval_work_changed", changes });
      },
    });
    at.foot().onApprove();
    await at.settled();
    assert.equal(at.foot().notRecorded, true);
    assert.deepEqual(at.foot().changes, [], "no value it hasn't read");
    const drawn = elements(ApprovalFoot(at.foot() as never));
    const buttons = drawn.filter(({ type }) => type === "button");
    assert.deepEqual(
      buttons.map(({ props }) => props.children),
      ["Check again"],
    );
    at.foot().onApprove();
    await at.settled();
    assert.equal(
      at.writes().length,
      1,
      "a press already on its way is dropped",
    );
    down = false;
    at.foot().onCheck();
    await at.settled();
    assert.equal(at.foot().notRecorded, false);
    assert.equal(at.foot().foot.kind, "decide");
    assert.equal(at.foot().changes[0].by, PRIYA.name, "it still says who");
  });

  it("does so for any other refusal too", async () => {
    let down = false;
    const at = await ready({
      item: async (id) =>
        down ? fail({ error: "no_connection" }) : good(item(id)),
      decide: async () => {
        down = true;
        return fail({ error: "approval_ended" });
      },
    });
    at.foot().onApprove();
    await at.settled();
    assert.equal(at.foot().notRecorded, true);
  });
});

describe("a reason typed here while the answer came from somewhere else", () => {
  const typedThen = async (over: Parameters<typeof decision>[1]) => {
    const decided = decision("a1", over);
    const at = await ready({
      decide: async () => fail({ error: "approval_decided", decided }),
    });
    at.items.a1 = item("a1", {
      state: decided.decision,
      waits_for: null,
      decided,
    });
    send(typeReason(at, "Wait for spring."));
    await at.settled();
    return at.foot().unsent;
  };

  it("stays to copy when this person approved it in another tab", async () => {
    assert.equal(await typedThen({}), "Wait for spring.");
  });

  it("stays when they rejected it there for another reason", async () => {
    const other = { decision: "rejected", reason: "Too dear." } as const;
    assert.equal(await typedThen(other), "Wait for spring.");
  });

  it("goes when that very reason was recorded", async () => {
    const same = { decision: "rejected", reason: "Wait for spring." } as const;
    assert.equal(await typedThen(same), "");
  });
});

describe("switching between me and everyone", () => {
  const rows = (at: Inbox) =>
    elements(at.tree()).filter((e) => nameOf(e) === "Row" && e.props.row);

  it("draws no row under words that aren't its own", async () => {
    const at = await ready();
    assert.equal(rows(at).length, 2);
    at.update({ approvals: { ...at.approvals, scope: "everyone" } });
    await at.settled();
    assert.equal(rows(at).length, 0);
    at.update({
      approvals: { ...at.approvals, scope: "everyone", failed: true },
    });
    await at.settled();
    assert.ok(at.find("LoadFailed"), "with an item open too");
    assert.equal(at.shown(), "a1");
  });

  it("forgets the rows decided under the other one", async () => {
    const at = await ready();
    at.foot().onApprove();
    await at.settled();
    assert.equal(rows(at).length, 2);
    at.update({
      approvals: {
        ...at.approvals,
        scope: "everyone",
        queue: { ...queue([]), scope: "everyone" },
      },
    });
    await at.settled();
    assert.equal(rows(at).length, 0);
  });
});

describe("an answer that gets no answer", () => {
  it("offers no second try until Hum says what happened", async () => {
    const at = await ready({
      decide: async () => fail({ error: "no_connection" }),
    });
    at.foot().onApprove();
    await at.settled();
    assert.equal(at.foot().unknown, true);
    at.items.a1 = item("a1", {
      state: "approved",
      waits_for: null,
      decided: decision("a1"),
    });
    at.foot().onCheck();
    await at.settled();
    assert.equal(at.foot().unknown, false);
    assert.match(at.foot().foot.title, /^You approved this/);
    assert.equal(at.writes().length, 1);
  });

  it("gives the buttons back when it still waits", async () => {
    const at = await ready({
      decide: async () => fail({ error: "server_error" }),
    });
    at.foot().onApprove();
    await at.settled();
    at.foot().onCheck();
    await at.settled();
    assert.equal(at.foot().unknown, false);
    assert.equal(at.foot().foot.kind, "decide");
  });

  it("sends nothing offline", async () => {
    const at = await ready({}, { online: false });
    at.foot().onApprove();
    await at.settled();
    assert.deepEqual(at.writes(), []);
  });
});

const notMine = {
  may_decide: false,
  as: null,
  own_request: false,
  barred_own_request: false,
};
const OMAR = { id: "p-omar", name: "Omar Haddad" };
const byOmar = {
  waits_for: { kind: "person", ...OMAR },
  asked: {
    approver: { kind: "person", ...OMAR, can_decide: true },
    backup: { ...SAM, can_decide: true },
  },
  version: 5,
} as const;
const reassignable = { reassign: { people: [OMAR, PRIYA], rule: null } };

describe("an Admin's reassignment", () => {
  it("sends the version it was opened on and keeps a refused pick", async () => {
    const at = await ready({
      item: async (id) =>
        good(item(id, { you: notMine, ...reassignable, version: 4 })),
      reassign: async () =>
        fail({ error: "invalid", field: "approver", problem: "cannot_decide" }),
    });
    assert.equal(at.foot().foot.kind, "waits");
    at.foot().onReassign();
    at.find("ReassignApproval")?.props.onReassign(OMAR.id);
    await at.settled();
    assert.deepEqual(at.writes(), [
      ["reassign", "a1", { version: 4, approver_person_id: OMAR.id }],
    ]);
    assert.ok(at.find("ReassignApproval")?.props.problem);
  });

  it("isn't there for anyone else", async () => {
    const at = await ready();
    assert.equal(at.foot().mayReassign, false);
  });

  it("shows the new approver at once, also when the item can't be read", async () => {
    let down = false;
    const at = await ready({
      item: async (id) =>
        down ? fail({ error: "no_connection" }) : good(item(id, reassignable)),
      reassign: async () => {
        down = true;
        return good({ version: 5, approver: OMAR });
      },
    });
    at.foot().onReassign();
    at.find("ReassignApproval")?.props.onReassign(OMAR.id);
    await at.settled();
    assert.equal(
      at.foot().foot.text,
      "Omar Haddad or Sam Kim decides this one.",
    );
    assert.deepEqual(at.said, ["The approval moved to Omar Haddad."]);
    assert.equal(at.spoken(), "", "the toast said it");
  });
});

/** What Hum answers, and the item it gives after that. */
const REFUSED: Record<string, { error: object; after: () => unknown }> = {
  "their role is gone": {
    error: { error: "role_refused", status: 403 },
    after: () => fail({ error: "role_refused" }),
  },
  "their access is gone": {
    error: { error: "not_found", status: 404 },
    after: () => fail({ error: "not_found" }),
  },
  "only a person may": {
    error: { error: "person_only", status: 403 },
    after: () => fail({ error: "person_only" }),
  },
  "someone decided first": {
    error: {
      error: "approval_decided",
      decided: decision("a1", { by: SAM, decided_as: "backup" }),
    },
    after: () =>
      good(
        item("a1", {
          state: "approved",
          waits_for: null,
          decided: decision("a1", { by: SAM, decided_as: "backup" }),
        }),
      ),
  },
  "it ended": {
    error: { error: "approval_ended" },
    after: () =>
      good(
        item("a1", {
          state: "ended",
          waits_for: null,
          ended: { cause: "cancelled", by: PRIYA, at: "2026-12-23T15:14:00Z" },
        }),
      ),
  },
};
const GONE = [
  "their role is gone",
  "their access is gone",
  "only a person may",
] as const;
type Act = "approve" | "reject" | "reassign";
const ACTS: Act[] = ["approve", "reject", "reassign"];
/** Presses it and lets Hum refuse; `item` answers with `after` from then on. */
async function pressed(
  act: Act,
  error: object,
  after: () => unknown,
  first: object = reassignable,
) {
  let sent = false;
  const refuse = async () => {
    sent = true;
    return fail(error);
  };
  const at = await ready({
    item: async (id) =>
      (sent && id === "a1" ? after() : good(item(id, first))) as never,
    decide: refuse,
    reassign: refuse,
  });
  if (act === "approve") at.foot().onApprove();
  if (act === "reject") send(typeReason(at, "Wait for spring."));
  if (act === "reassign") {
    at.foot().onReassign();
    at.find("ReassignApproval")?.props.onReassign(OMAR.id);
  }
  await at.settled();
  assert.equal(at.writes().length, 1, "one request");
  assert.equal(at.find("RejectApproval"), undefined);
  assert.equal(at.find("ReassignApproval"), undefined);
  return at;
}
/** Every sentence given: the page's live region once, and any toast. */
const heard = (at: Inbox) => [at.spoken(), ...at.said].filter(Boolean);

describe("an answer Hum refuses after the click", () => {
  for (const act of ACTS)
    for (const [why, { error, after }] of Object.entries(REFUSED))
      it(`${act}, when ${why}`, async () => {
        const at = await pressed(act, error, after);
        const typed = act === "reject" ? "Wait for spring." : "";
        if ((GONE as readonly string[]).includes(why)) {
          for (const part of [
            "ApprovalItemView",
            "ApprovalFoot",
            "ApprovalAside",
          ])
            assert.equal(at.find(part), undefined, `${part} is gone`);
          assert.equal(at.find("UnsentReason")?.props.reason ?? "", typed);
          assert.equal(at.held.at(-1), true, "it stays to be read");
          assert.equal(
            elements(at.tree()).some(
              (e) =>
                nameOf(e) === "Row" && e.props.row?.row.approval_id === "a1",
            ),
            false,
            "its row too",
          );
        } else {
          assert.equal(at.foot().foot.kind, "over");
          assert.equal(at.foot().unsent, typed);
        }
        const words = heard(at);
        assert.equal(words.length, 1, `said once: ${words}`);
        assert.doesNotMatch(
          words[0] ?? "",
          /doesn’t know|You approved|approval moved to/,
        );
        assert.match(
          words[0] ?? "",
          (GONE as readonly string[]).includes(why)
            ? act === "reassign"
              ? /Your role no longer allows this\. Nothing was changed\./
              : /Your answer wasn’t recorded\./
            : why === "it ended"
              ? /^This approval has ended\. Priya Nair cancelled/
              : /^Sam Kim approved this/,
        );
      });

  it("takes the facts away before the item is read again", async () => {
    const slow = later<never>();
    for (const act of ACTS) {
      const at = await pressed(
        act,
        { error: "role_refused" },
        () => slow.promise,
      );
      assert.equal(at.find("ApprovalItemView"), undefined, act);
      assert.equal(at.find("ApprovalFoot"), undefined, act);
    }
  });

  it("keeps its words when the scope or a timer reads it again", async () => {
    for (const next of ["role_refused", "no_connection"]) {
      let error = "role_refused";
      const at = await pressed("reassign", { error: "role_refused" }, () =>
        fail({ error }),
      );
      const [words] = heard(at);
      error = next;
      // A former Admin goes back to their own queue.
      at.update({ approvals: { ...at.approvals, scope: "everyone" } });
      await at.settled();
      assert.equal(at.find("LoadFailed"), undefined, next);
      assert.deepEqual(heard(at), [words]);
    }
  });

  it("calls it lost, not failed, when that read doesn't come back", async () => {
    const at = await pressed("approve", { error: "role_refused" }, () =>
      fail({ error: "no_connection" }),
    );
    assert.equal(at.find("LoadFailed"), undefined);
    assert.match(at.spoken(), /Your answer wasn’t recorded\.$/);
  });
});

describe("an approval that went to someone else", () => {
  const moved = { you: notMine, ...reassignable, ...byOmar };
  const notAsked = { error: "approval_not_asked", status: 403 };

  for (const act of ["approve", "reject"] as const)
    it(`${act}: an Admin still reads it, and hears it wasn't recorded`, async () => {
      const at = await pressed(act, notAsked, () => good(item("a1", moved)));
      assert.equal(
        at.foot().foot.text,
        "Omar Haddad or Sam Kim decides this one.",
      );
      assert.equal(
        at.foot().unsent,
        act === "reject" ? "Wait for spring." : "",
      );
      assert.deepEqual(at.said, ["Your answer wasn’t recorded."]);
      assert.match(at.spoken(), /^Omar Haddad or Sam Kim decides this one\./);
    });

  it("approve: anyone else loses it", async () => {
    const at = await pressed(
      "approve",
      notAsked,
      () => fail({ error: "role_refused" }),
      {},
    );
    assert.equal(at.find("ApprovalFoot"), undefined);
    assert.equal(heard(at).length, 1);
  });

  it("reassign: another Admin was first", async () => {
    const at = await pressed("reassign", { error: "approval_reassigned" }, () =>
      good(item("a1", moved)),
    );
    assert.deepEqual(at.said, [
      "Another Admin reassigned this first. It shows who decides now.",
    ]);
    assert.equal(at.foot().foot.kind, "waits");
  });
});

describe("a dialog open while things move", () => {
  /** Runs the page's own 15-second read, as a timer would. */
  const polled = async (
    first: object,
    next: () => unknown,
    open: (at: Inbox) => void,
  ) => {
    const timers: (() => void)[] = [];
    const { setInterval: real } = globalThis;
    globalThis.setInterval = ((run: () => void) => {
      timers.push(run);
      return 0;
    }) as never;
    try {
      let moved = false;
      const at = await ready({
        item: async (id) =>
          (moved && id === "a1" ? next() : good(item(id, first))) as never,
      });
      open(at);
      at.tree();
      moved = true;
      for (const run of timers) run();
      await at.settled();
      assert.deepEqual(at.writes(), []);
      return at;
    } finally {
      globalThis.setInterval = real;
    }
  };
  const rejecting = (at: Inbox) => {
    typeReason(at, "Wait for spring.");
  };

  it("closes on changed facts, says what changed, and keeps the reason", async () => {
    const at = await polled(
      {},
      () => good(item("a1", { estimated_cost: 5200, facts_version: "2" })),
      rejecting,
    );
    assert.equal(at.find("RejectApproval"), undefined);
    assert.equal(
      at.spoken(),
      "Since you opened this, the estimated cost changed to $5,200.",
    );
    at.foot().onReject();
    assert.equal(at.find("RejectApproval")?.props.reason, "Wait for spring.");
  });

  it("says a rejection stops nothing once the work started", async () => {
    const at = await polled(
      {},
      () => good(item("a1", { started: "started" })),
      rejecting,
    );
    assert.equal(at.find("RejectApproval")?.props.item.started, "started");
  });

  it("closes when it is given to someone else", async () => {
    const at = await polled(
      reassignable,
      () => good(item("a1", { you: notMine, ...reassignable, ...byOmar })),
      rejecting,
    );
    assert.equal(at.find("RejectApproval"), undefined);
    assert.equal(at.foot().unsent, "Wait for spring.");
  });

  it("closes the reassign dialog another Admin was quicker than", async () => {
    const at = await polled(
      reassignable,
      () => good(item("a1", { ...reassignable, ...byOmar })),
      (at) => at.foot().onReassign(),
    );
    assert.equal(at.find("ReassignApproval"), undefined);
    assert.match(at.said[0] ?? "", /^Another Admin reassigned this first/);
  });

  it("closes the reassign dialog of one that was decided", async () => {
    const at = await polled(
      reassignable,
      REFUSED["someone decided first"]?.after as never,
      (at) => at.foot().onReassign(),
    );
    assert.equal(at.find("ReassignApproval"), undefined);
    assert.deepEqual(at.said, []);
    assert.match(at.spoken(), /^Sam Kim approved this/);
  });
});

describe("a reassignment that gets no answer", () => {
  const lost = { error: "no_connection" };

  it("shows who decides now, and doesn't say it worked", async () => {
    const at = await pressed("reassign", lost, () =>
      good(item("a1", { you: notMine, ...reassignable, ...byOmar })),
    );
    assert.match(at.said[0] ?? "", /^Hum doesn’t know if this was reassigned/);
    assert.equal(at.foot().foot.kind, "waits");
  });

  it("offers only Check again while the item can't be read either", async () => {
    const at = await pressed("reassign", lost, () => fail(lost));
    assert.equal(at.foot().unknown, true);
    assert.deepEqual(heard(at), [
      "Not sent. Hum doesn’t know if this was recorded.",
    ]);
  });
});

describe("a refusal that explains nothing by itself", () => {
  it("says the answer wasn't recorded, and never that Hum can't tell", async () => {
    for (const error of [
      { error: "bad_request", status: 400 },
      { error: "server_error", status: 422 },
    ]) {
      const at = await pressed("approve", error, () => good(item("a1")));
      assert.equal(at.foot().unknown, false);
      assert.equal(at.foot().foot.kind, "decide");
      assert.deepEqual(heard(at), ["Your answer wasn’t recorded."]);
    }
  });

  it("keeps saying so when an unknown answer turns out unreadable", async () => {
    const at = await pressed("approve", { error: "no_connection" }, () =>
      fail({ error: "role_refused" }),
    );
    at.foot().onCheck();
    await at.settled();
    assert.equal(at.find("ApprovalFoot"), undefined);
    assert.match(at.spoken(), /Hum doesn’t know if this was recorded\.$/);
  });
});

describe("the shell's copy of the queue", () => {
  const read = (over: Partial<ApprovalsApi>, props: Props = {}) => {
    let hook!: Approvals;
    const now = {
      api: { queue: async () => good(queue([item("a1")])), ...over },
      siteId: "s1",
      online: true,
      onSignedOut() {},
      ...props,
    };
    const drawn = mount((given) => {
      hook = useApprovals(given as never);
      return null;
    }, now);
    return {
      now: () => {
        drawn.tree();
        return hook;
      },
      to: (next: Props) => drawn.update(Object.assign(now, next)),
    };
  };

  it("never shows one site's approvals at another, even from a late answer", async () => {
    const s1 = later<never>();
    const at = read({
      queue: (site: string) =>
        site === "s1" ? s1.promise : Promise.resolve(good(queue([]))),
    } as never);
    at.now();
    at.to({ siteId: "s2" });
    at.now();
    await settle();
    s1.give(good(queue([item("a1")])));
    await settle();
    assert.equal(at.now().queue?.count, 0);
  });

  it("goes at once when the access does", async () => {
    let gone = false;
    const at = read({
      queue: async () =>
        gone ? fail({ error: "role_refused" }) : good(queue([item("a1")])),
    });
    at.now();
    await settle();
    assert.equal(at.now().shown, true);
    gone = true;
    at.now().reload();
    await settle();
    assert.deepEqual([at.now().shown, at.now().queue], [false, null]);
  });

  /** Everyone's queue goes once the role does; `mine` is what `me` says then. */
  const demoted = async (mine: ReturnType<typeof queue>) => {
    let admin = true;
    const at = read({
      queue: async (_site, scope) =>
        scope === "me"
          ? good(mine)
          : admin
            ? good({ ...queue([item("a1"), item("a2")]), scope })
            : fail({ error: "role_refused" }),
    });
    at.now().setScope("everyone");
    at.now();
    await settle();
    assert.equal(at.now().queue?.items.length, 2);
    admin = false;
    at.now().reload();
    await settle();
    return at;
  };

  it("goes back to a former Admin's own queue, without the others' rows", async () => {
    const at = await demoted(queue([item("a2")]));
    const between = at.now();
    assert.deepEqual([between.scope, between.queue], ["me", null]);
    assert.equal(between.shown, true, "the page doesn't close under them");
    await settle();
    assert.deepEqual(
      at.now().queue?.items.map((i) => i.approval_id),
      ["a2"],
    );
  });

  it("closes for a former Admin nobody asks", async () => {
    const at = await demoted({ ...queue([]), available: false });
    at.now();
    await settle();
    assert.equal(at.now().shown, false);
  });

  it("shows no Approvals on a failed first read, before Hum says it's theirs", async () => {
    const at = read({ queue: async () => fail({ error: "server_error" }) });
    at.now();
    await settle();
    assert.equal(at.now().shown, false);
  });

  it("says a switch failed, and keeps the count", async () => {
    const at = read({
      queue: async (_site, scope) =>
        scope === "me"
          ? good(queue([item("a1")]))
          : fail({ error: "no_connection" }),
    });
    at.now();
    await settle();
    at.now().setScope("everyone");
    at.now();
    await settle();
    const { failed, shown, queue: kept } = at.now();
    assert.deepEqual([failed, shown, kept?.count], [true, true, 1]);
  });
});

describe("the heading outline", () => {
  const checks = {
    readiness: [{ check: "permit_or_lockout", met: false }],
  } as never;
  /** The page's headings under the queue's, each with its level. */
  const outline = async (at: Inbox) => {
    await at.settled();
    const html = renderToStaticMarkup(
      elements(at.tree()).filter(({ type }) =>
        ["main", "aside"].includes(String(type)),
      ) as never,
    );
    return [...html.matchAll(/<h([1-6])[^>]*>(.*?)<\/h\1>/g)].map(
      ([, level, words]) => `${level} ${words}`,
    );
  };
  const opened = async (layout: string, over: Partial<ApprovalsApi> = {}) => {
    const at = await ready(
      { item: async (id) => good(item(id, checks)), ...over },
      { layout },
    );
    if (layout === "compact") at.row("a1").onOpen("a1", true);
    return at;
  };

  it("puts the sections under a pushed item's title", async () => {
    assert.deepEqual(await outline(await opened("compact")), [
      "1 Job a1",
      "2 Why it’s needed",
      "2 Why you’re asked",
      "2 Before it can start",
      "2 Similar past fixes",
    ]);
  });

  it("puts them a level lower beside the queue", async () => {
    assert.deepEqual(await outline(await opened("wide")), [
      "1 Approvals",
      "2 Job a1",
      "3 Why it’s needed",
      "3 Similar past fixes",
      "3 Why you’re asked",
      "3 Before it can start",
    ]);
  });

  it("gives an item that went or didn't load the title's level", async () => {
    for (const [error, words] of [
      ["role_refused", "You can’t decide this approval any more"],
      ["no_connection", "Couldn’t load this approval"],
    ]) {
      const item = async () => fail({ error });
      const pushed = await outline(await opened("compact", { item }));
      assert.deepEqual(pushed, [`1 ${words}`]);
      const wide = await outline(await opened("wide", { item }));
      assert.deepEqual(wide, ["1 Approvals", `2 ${words}`]);
    }
  });
});
