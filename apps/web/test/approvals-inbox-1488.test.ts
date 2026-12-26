import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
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
const { useApprovals } = await import("../src/conflicts/useApprovals.ts");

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
    reassign: async () => good({ approver: SAM }),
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
    calls,
    said,
    held,
    update: (next: Props) => drawn.update(Object.assign(now, next)),
    find,
    foot: () => one(tree(), "ApprovalFoot").props,
    shown: () => find("ApprovalItemView")?.props.item.approval_id,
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

describe("an Admin's reassignment", () => {
  const reassign = { people: [SAM] } as never;
  const notMine = {
    may_decide: false,
    as: null,
    own_request: false,
    barred_own_request: false,
  };

  it("sends the version it was opened on and keeps a refused pick", async () => {
    const at = await ready({
      item: async (id) =>
        good(item(id, { you: notMine, reassign, version: 4 })),
      reassign: async () =>
        fail({ error: "invalid", field: "approver", problem: "cannot_decide" }),
    });
    assert.equal(at.foot().foot.kind, "waits");
    at.foot().onReassign();
    at.find("ReassignApproval")?.props.onReassign(SAM.id);
    await at.settled();
    assert.deepEqual(at.writes(), [
      ["reassign", "a1", { version: 4, approver_person_id: SAM.id }],
    ]);
    assert.ok(at.find("ReassignApproval")?.props.problem);
  });

  it("isn't there for anyone else", async () => {
    const at = await ready();
    assert.equal(at.foot().mayReassign, false);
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
});
