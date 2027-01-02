import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { t } from "@hum/i18n/session";
import type { AgentProposalView, SiteRequest } from "@hum/session";
import { buildTree, conflictFieldLabel } from "@hum/session";
import type { Conflicts } from "../src/conflicts/useConflicts.ts";
import {
  type ConflictsApi,
  type InboxChange,
  parseConflictsView,
} from "../src/conflicts-api.ts";
import { conflictsCopy as copy } from "../src/conflicts-copy.ts";
import { triageCopy } from "../src/triage-copy.ts";
import { asksNobody } from "./approval-asker.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import {
  field,
  leave,
  mountPart,
  open,
  pressed,
  problem,
  send,
  type,
} from "./drive-form.ts";

// A choice Hum didn't take stays open: what the person typed is still there,
// and the reason sits on the item instead of in a toast that leaves (#1352).
const { useConflicts } = await import("../src/conflicts/useConflicts.ts");
const { ConflictInboxPage } = await import(
  "../src/conflicts/ConflictInboxPage.tsx"
);
const { AgentProposalsInbox } = await import(
  "../src/conflicts/AgentProposalsInbox.tsx"
);
const { RecordProposals } = await import(
  "../src/conflicts/RecordProposals.tsx"
);
const { TriagePage } = await import("../src/requests/TriagePage.tsx");

const { staleProposalToast, proposalFeedback, toastFor } = await import(
  "../src/shell/Toast.tsx"
);

it("clears only the delayed warning for the saved or undone proposal (#1525)", () => {
  const other = { id: 1, text: "Same words", access: "here" };
  const late = staleProposalToast(other, "here", "a", other.text, 2);
  assert.ok(late);
  assert.equal(toastFor(late, "another account"), null);
  assert.equal(staleProposalToast(late, "here", "b", null, 3), late);
  assert.equal(staleProposalToast(late, "away", "a", null, 3), late);
  assert.equal(staleProposalToast(other, "here", "a", null, 3), other);
  assert.equal(staleProposalToast(late, "here", "a", null, 1), late);
  assert.equal(staleProposalToast(late, "here", "a", "older", 1), late);
  assert.equal(staleProposalToast(late, "here", "a", null, 3), null);
});

describe("a decision answered after leaving and reopening a proposal (#1525)", () => {
  for (const undo of [false, true])
    it(`drops the old refusal after a newer success${undo ? " and Undo" : ""}`, () => {
      const notices: unknown[] = [];
      const start = proposalFeedback((...notice) => notices.push(notice));
      const release = start("a");
      start("a")(true);
      if (undo) start("a")(true);
      const before = notices.length;
      assert.equal(before, undo ? 2 : 1);
      release(false, "old refusal");
      assert.equal(notices.length, before);
    });

  it("keeps an unanswered refusal across a failed retry, another proposal or another visit", () => {
    const notices: string[] = [];
    const start = proposalFeedback((_id, text) => {
      if (text) notices.push(text);
    });
    const release = start("a");
    start("b")(true);
    start("a")(false);
    proposalFeedback(noop)("a")(true);
    release(false, "still waiting");
    assert.deepEqual(notices, ["still waiting"]);
  });

  it("an earlier success cannot silence a later send", () => {
    const notices: string[] = [];
    const start = proposalFeedback((_id, text) => {
      if (text) notices.push(text);
    });
    const earlier = start("a");
    const later = start("a");
    earlier(true);
    later(false, "new refusal");
    assert.deepEqual(notices, ["new refusal"]);
  });
});

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const ME = "11111111-2222-4333-8444-555555555555";
const noop = () => {};
const never = () => new Promise(noop);
const page = globalThis as {
  CSS?: unknown;
  document?: unknown;
  requestAnimationFrame?: unknown;
};
before(() => {
  page.requestAnimationFrame = (run: () => void) => setImmediate(run);
  page.document = {
    visibilityState: "visible",
    addEventListener: noop,
    removeEventListener: noop,
    querySelector: () => null,
  };
  page.CSS = { escape: (text: string) => text };
});
afterEach(unmountAll);
after(() => {
  delete page.CSS;
  delete page.document;
  delete page.requestAnimationFrame;
});

/** Lets every answer already given land. */
const settle = () => new Promise((done) => setImmediate(done));

const view = parseConflictsView({
  open: [
    {
      row: {
        id: "c1",
        site_id: SITE,
        table_name: "location",
        record_id: "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6",
        field: "name",
        status: "open",
        version: 1,
        detail: true,
        base_value: "Pump Room",
        server_value: "Pump Room East",
        client_value: "Pump Room West",
        base_field_version: 0,
        server_field_version: 3,
        client_person_id: ME,
        client_device_id: "browser-1",
        client_name: "Pia Planner",
        client_device: "phone",
        client_made_at: "2026-12-04T09:52:00.000Z",
        client_made_offline: true,
        client_received_at: "2026-12-04T10:20:00.000Z",
        created_at: "2026-12-04T10:20:00.000Z",
        server_steps: [],
      },
      record: {
        code: "LOC-0001",
        name: "Pump Room",
        value: "Pump Room East",
        field_version: 3,
      },
    },
  ],
  settled_first: [],
  may_settle_own: true,
  sees_all: true,
});

const late = {
  entry: {
    id: "22222222-2222-4222-8222-222222222222",
    site_id: SITE,
    table_name: "asset",
    record_id: "44444444-4444-4444-8444-444444444444",
    status: "open",
    version: 1,
    late_reason: "retired",
    late_at: "2026-12-20T07:00:00.000Z",
    late_was: null,
    detail: true,
    op: "update",
    fields: { name: "Filler 3 north" },
    change_id: "late-name",
    client_person_id: "55555555-5555-4555-8555-555555555555",
    client_name: "Dana Example",
    client_device: "phone",
    client_made_at: "2026-12-20T07:06:00.000Z",
    client_made_offline: true,
    client_received_at: "2026-12-20T07:08:00.000Z",
    resolution: null,
    resolved_by: null,
    resolved_name: null,
    resolved_at: null,
    reject_reason: null,
  },
  record: {
    code: "AST-0003",
    name: "Filler 3",
    state: "retired",
    current_fields: { name: "Filler 3" },
    version: 1,
  },
};

type Answer = { outcome: string; reason?: string; change_id?: string } | null;

function inbox(answer: Answer | (() => Answer), over: Props = {}) {
  const sent: unknown[] = [];
  const toasts: string[] = [];
  const shown = { ...view, review: [late] };
  const mounted = mount(ConflictInboxPage as Drawn["type"], {
    conflicts: {
      load: { kind: "loaded", view: shown, at: 0 },
      view: shown,
      reload: noop,
      send: async (change: unknown) => {
        sent.push(change);
        return typeof answer === "function" ? answer() : answer;
      },
      holdUndo: never,
    },
    personId: ME,
    deviceId: "browser-2",
    layout: "wide",
    timeZone: "America/Chicago",
    locationTree: buildTree([]),
    siteName: "North plant",
    online: true,
    opening: null,
    onOpened: noop,
    nameOf: () => undefined,
    notify: (text: string) => toasts.push(text),
    onOpenRecord: noop,
    ...over,
  });
  return { mounted, sent, toasts };
}

/** What the item says above its buttons, or null. */
const said = (tree: unknown) =>
  elements(tree)
    .filter((element) => nameOf(element) === "SaveProblem")
    .map((element) => element.props.text ?? null);

/** The line in place of the buttons: who else can decide. */
const waitingLine = (tree: unknown): string => {
  const line = elements(tree).find((e) => e.props.className === "ap-line");
  const text = elements(line).find((e) => typeof e.props.children === "string");
  assert.ok(text);
  return text.props.children;
};

const REFUSED: Answer = { outcome: "refused", reason: "invalid" };

for (const [why, answer, says] of [
  ["no connection", null, /connection/i],
  ["a refusal", REFUSED, new RegExp(copy.failed)],
  ["a server error", { outcome: "failed" }, new RegExp(copy.failed)],
] as const) {
  describe(`a clash's own value, with ${why}`, () => {
    it("stays typed, and says so in its form", async () => {
      const { mounted, sent, toasts } = inbox(answer);
      const sheet = () => one(mounted.tree(), "ClashSheet");
      sheet().props.setCorrecting(true);
      const form = mount(sheet().type, sheet().props);
      one(form.tree(), "input").props.onChange({
        target: { value: "Pump Room 2" },
      });
      one(form.tree(), "form").props.onSubmit(pressed());
      await settle();
      assert.equal(sent.length, 1);
      assert.equal(sheet().props.correcting, true);
      assert.match(sheet().props.unsaved, says);
      form.update(sheet().props);
      assert.equal(one(form.tree(), "input").props.value, "Pump Room 2");
      assert.deepEqual(said(form.tree()), [sheet().props.unsaved]);
      assert.deepEqual(toasts, []);
    });
  });

  describe(`a late entry, with ${why}`, () => {
    it("stays open after Accept, and says so", async () => {
      const { mounted, sent, toasts } = inbox(answer, {
        opening: late.entry.id,
      });
      const sheet = () => one(mounted.tree(), "ReviewSheet");
      sheet().props.onAccept();
      await settle();
      assert.equal(sent.length, 1);
      assert.equal(sheet().props.item.entry.id, late.entry.id);
      assert.ok(sheet().props.problem);
      assert.deepEqual(toasts, []);
    });

    it("keeps Reject open with its reason", async () => {
      const { mounted, sent, toasts } = inbox(answer, {
        opening: late.entry.id,
      });
      const sheet = () => one(mounted.tree(), "ReviewSheet");
      const body = mount(sheet().type, sheet().props);
      button(body.tree(), copy.rejectWithReason).props.onClick(pressed());
      const dialog = one(body.tree(), "RejectDialog");
      await rejectKeepsReason(dialog, () => {
        body.update(sheet().props);
        return one(body.tree(), "RejectDialog").props;
      });
      assert.equal(sent.length, 1);
      assert.deepEqual(toasts, []);
    });
  });
}

describe("an Undo of a clash's choice", () => {
  for (const [why, answer, says] of [
    ["Hum took", { outcome: "applied", change_id: "u1" }, []],
    ["Hum couldn't take", { outcome: "failed" }, [copy.undoFailed]],
    ["that got no answer", null, [copy.undoUnknown]],
  ] as const) {
    it(`${why} says ${says.length ? "so" : "nothing"}`, async () => {
      const answers: Answer[] = [
        { outcome: "applied", change_id: "k1" },
        answer,
      ];
      const { mounted, toasts } = inbox(() => answers.shift() ?? null);
      one(mounted.tree(), "ClashSheet").props.onChoose("device");
      await settle();
      one(mounted.tree(), "UndoToast").props.onUndo();
      await settle();
      assert.deepEqual(toasts, says);
    });
  }
});

const reasonField = (tree: unknown) =>
  one(one(tree, "Row").props.children({}), "textarea");

/** Types a reason, sends it, and checks the dialog holds it. Gives back the send. */
async function rejectKeepsReason(dialog: Drawn, next: () => Props) {
  const shown = mount(dialog.type, dialog.props);
  let closed = false;
  const onClose = () => {
    closed = true;
  };
  shown.update({ ...dialog.props, onClose });
  reasonField(shown.tree()).props.onChange({
    target: { value: "Wrong machine" },
  });
  const reject = async () => {
    one(shown.tree(), "Modal").props.onSubmit(pressed());
    await settle();
    shown.update({ ...next(), onClose });
  };
  await reject();
  assert.equal(closed, false);
  assert.equal(reasonField(shown.tree()).props.value, "Wrong machine");
  assert.equal(reasonField(shown.tree()).props.disabled, false);
  const [text] = said(shown.tree());
  assert.ok(text);
  return reject;
}

const proposal: AgentProposalView = {
  id: "00000000-0000-4000-8000-0000000000a1",
  kind: "change",
  site_id: SITE,
  agent: {
    id: "00000000-0000-4000-8000-00000000a601",
    name: "Plant Copilot",
    acting_role: "Planner",
    acting_company: false,
    site_code: "D02",
    key_ending: "7Q2m",
    key_revoked_at: null,
  },
  record: {
    id: "00000000-0000-4000-8000-000000000042",
    code: "WO-1042",
    title: "Replace seal",
    status: "planned",
  },
  place: null,
  rows: [
    {
      field: "scheduled_day",
      base: { value: "2026-12-11", names: [] },
      now: { value: "2026-12-11", names: [] },
      proposed: { value: "2026-12-09", names: [] },
      changed_since: null,
      saved: null,
      outcome: null,
    },
  ],
  reason: "The line is down on Friday.",
  sources: [],
  cited: false,
  created_at: "2026-12-09T08:12:00.000Z",
  may_decide: true,
  needs: { roles: ["Planner"], site_code: "D02" },
  waits_for: { names: ["Pia Planner"], more: 0 },
  state: "waiting",
  final: false,
  decided: null,
  undo_until: null,
  reject_reason: null,
  closed_as: null,
  seen: { scheduled_day: 3 },
  urgency: null,
};

const queued = { ...proposal, fields: ["scheduled_day"] };

describe("an agent proposal Hum couldn't save", () => {
  /** `after` is what a new read of the proposal gives, or null if refused too. */
  const open = async (
    error = "no_connection",
    after: AgentProposalView | null = proposal,
  ) => {
    let now: AgentProposalView | null = proposal;
    const failed = { ok: false, error: { error } };
    const asked: unknown[][] = [];
    const toasts: string[] = [];
    const answer = async (...args: unknown[]) => {
      asked.push(args);
      now = after;
      return failed;
    };
    const inbox = {
      api: {
        queue: async () => ({
          ok: true,
          value: { proposals: now ? [queued] : [] },
        }),
        detail: async () =>
          now ? { ok: true, value: { proposal: now, activity: [] } } : failed,
        confirm: answer,
        reject: answer,
        undo: never,
      },
      siteId: SITE,
      siteName: "North plant",
      timeZone: "America/Chicago",
      layout: "wide",
      online: true,
      segments: null,
      notify: (text: string) => toasts.push(text),
      onOpenRecord: noop,
      onCountsChanged: noop,
    };
    const mounted = mount(AgentProposalsInbox as Drawn["type"], inbox);
    mounted.tree();
    await settle();
    mounted.tree();
    await settle();
    const props = () => one(mounted.tree(), "ProposalBlock").props;
    const block = mount(one(mounted.tree(), "ProposalBlock").type, props());
    const goOffline = () => {
      mounted.update({ ...inbox, online: false });
      block.update(props());
    };
    return { asked, toasts, mounted, block, props, goOffline };
  };
  const formOpen = (tree: unknown) =>
    elements(tree).some((e) => nameOf(e) === "RejectProposalDialog");

  it("keeps an edited value typed after Save and confirm", async () => {
    const { asked, toasts, block, props } = await open();
    const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
    button(block.tree(), proposalsCopy.edit).props.onClick(pressed());
    one(block.tree(), "FieldControl").props.onChange("2026-12-10");
    button(block.tree(), proposalsCopy.saveAndConfirm).props.onClick(pressed());
    await settle();
    block.update(props());
    assert.equal(asked.length, 1);
    assert.equal(one(block.tree(), "FieldControl").props.typed, "2026-12-10");
    assert.deepEqual(said(block.tree()), [props().problem]);
    assert.match(props().problem, /connection/i);
    assert.deepEqual(toasts, []);
  });

  it("keeps Reject open with its reason", async () => {
    const { asked, toasts, block, props } = await open();
    const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
    button(block.tree(), proposalsCopy.reject).props.onClick(pressed());
    await rejectKeepsReason(one(block.tree(), "RejectProposalDialog"), () => {
      block.update(props());
      return one(block.tree(), "RejectProposalDialog").props;
    });
    assert.equal(asked.length, 1);
    assert.deepEqual(toasts, []);
  });

  it("says a rejection the server didn't take wasn't saved", async () => {
    const { toasts, block, props } = await open("internal");
    const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
    button(block.tree(), proposalsCopy.reject).props.onClick(pressed());
    await rejectKeepsReason(one(block.tree(), "RejectProposalDialog"), () => {
      block.update(props());
      return one(block.tree(), "RejectProposalDialog").props;
    });
    assert.equal(props().problem, proposalsCopy.rejectFailed);
    assert.deepEqual(toasts, []);
  });

  it("says why in the open form when the connection drops first", async () => {
    const { asked, block, props, goOffline } = await open();
    const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
    button(block.tree(), proposalsCopy.reject).props.onClick(pressed());
    goOffline();
    await rejectKeepsReason(one(block.tree(), "RejectProposalDialog"), () => {
      block.update(props());
      return one(block.tree(), "RejectProposalDialog").props;
    });
    assert.deepEqual(asked, []);
    const dialog = one(block.tree(), "RejectProposalDialog").props;
    assert.match(dialog.unsaved, /connection/i);
    // With the form away, the note in place of the buttons says it once, and
    // it goes when the connection is back.
    dialog.onClose();
    assert.deepEqual(said(block.tree()), [null]);
    block.update({ ...props(), online: true });
    assert.deepEqual(said(block.tree()), [null]);
  });

  const commentAt = (
    decision_version?: number,
    kind: "comment" | "comment_edit" = "comment",
  ): AgentProposalView => ({
    ...proposal,
    kind,
    seen: {
      ...(kind === "comment_edit" ? { comment: 1 } : {}),
      ...(decision_version ? { decision: decision_version } : {}),
    },
    rows: [
      {
        field: "comment",
        base: null,
        now: null,
        proposed: { value: "Belt worn", names: [] },
        changed_since: null,
        saved: null,
        outcome: null,
      },
    ],
    comment: {
      mentions: [],
      now_mentions: null,
      tells: [],
      confirm_until: null,
      ...(decision_version === undefined ? {} : { decision_version }),
    },
  });
  const STALE =
    "WO-1042: Hum didn’t save your choice on Plant Copilot’s proposal. If it’s still waiting, try again.";
  const formReason = (dialog: Drawn) =>
    reasonField(mount(dialog.type, dialog.props).tree()).props.value;

  for (const [what, page] of [
    ["the Agent proposals tab", "inbox"],
    ["its record", "record"],
  ] as const)
    for (const [act, why, error, kind, version] of [
      [
        "reject",
        "a comment was confirmed and undone since",
        "proposal_changed",
        "comment",
        4,
      ],
      [
        "reject",
        "an edit was confirmed and undone since",
        "proposal_changed",
        "comment_edit",
        4,
      ],
      [
        "confirm",
        "a comment was confirmed and undone since",
        "proposal_changed",
        "comment",
        4,
      ],
      [
        "confirm",
        "an edit was confirmed and undone since",
        "proposal_changed",
        "comment_edit",
        4,
      ],
      [
        "reject",
        "an older Hum takes no version",
        "bad_request",
        "comment",
        undefined,
      ],
    ] as const)
      it(`on ${what}, has the person ${act} again on the card as it is once ${why} (#1525)`, async () => {
        const { proposalsCopy } = await import(
          "../src/agent-proposals-copy.ts"
        );
        const after = commentAt(version, kind);
        let now = commentAt(0, kind);
        const asked: unknown[][] = [];
        const toasts: string[] = [];
        const decide = async (...args: unknown[]) => {
          asked.push(args);
          if (asked.length > 1) return { ok: true, value: { proposal: now } };
          now = act === "confirm" ? commentAt(6, kind) : after;
          return { ok: false, error: { error, proposal: after } };
        };
        const api = {
          queue: async () => ({
            ok: true,
            value: { proposals: [{ ...now, fields: ["comment"] }] },
          }),
          detail: async () => ({
            ok: true,
            value: { proposal: now, activity: [] },
          }),
          onRecord: async () => ({ ok: true, value: { proposals: [now] } }),
          reject: decide,
          confirm: decide,
          undo: never,
          holdUndo: never,
        };
        const shared = {
          api,
          timeZone: "America/Chicago",
          online: true,
          notify: (text: string) => toasts.push(text),
          onCountsChanged: noop,
        };
        const mounted =
          page === "inbox"
            ? mount(AgentProposalsInbox as Drawn["type"], {
                ...shared,
                siteId: SITE,
                siteName: "North plant",
                layout: "wide",
                segments: null,
                onOpenRecord: noop,
              })
            : mount(RecordProposals as Drawn["type"], {
                ...shared,
                target: "work_order",
                recordId: proposal.record?.id,
                record: null,
                code: "WO-1042",
                options: null,
                onChanged: noop,
                onOpenSource: noop,
              });
        const drain = async () => {
          for (let k = 0; k < 3; k += 1) {
            mounted.tree();
            await settle();
          }
        };
        await drain();
        const props = () => one(mounted.tree(), "ProposalBlock").props;
        const checkCleared = () => {
          assert.deepEqual(toasts, []);
          assert.ok(
            elements(mounted.tree()).every(
              (e) => nameOf(e) !== "ProposalBlock" || !e.props.problem,
            ),
          );
        };
        const block = mount(one(mounted.tree(), "ProposalBlock").type, props());
        if (act === "confirm") {
          const pick = { choices: {} };
          const first = now;
          assert.equal(await props().onConfirm(pick), false);
          await drain();
          assert.deepEqual(toasts, []);
          block.update(props());
          assert.deepEqual(said(block.tree()), [STALE]);
          assert.equal(asked.length, 1);
          // A read can already be newer than the refusal.
          assert.deepEqual(props().view, now);
          assert.equal(await props().onConfirm(pick), true);
          assert.deepEqual(asked, [
            [proposal.id, { seen: first.seen }],
            [proposal.id, { seen: now.seen }],
          ]);
          checkCleared();
          return;
        }
        const form = () => one(block.tree(), "RejectProposalDialog");
        button(block.tree(), proposalsCopy.reject).props.onClick(pressed());
        // The card behind the open form can be newer than what the person read.
        block.update({ ...props(), view: after });
        assert.equal(await form().props.onReject("Wrong belt"), false);
        await drain();
        block.update(props());
        assert.equal(formOpen(block.tree()), false);
        assert.deepEqual(props().view, after);
        assert.equal(asked.length, 1, "nothing is sent again on its own");
        // Said once, as the card can look just as it did.
        assert.deepEqual(toasts, []);
        if (error === "proposal_changed")
          assert.deepEqual(said(block.tree()), [STALE]);
        else assert.ok(props().problem);

        button(block.tree(), proposalsCopy.reject).props.onClick(pressed());
        assert.equal(formReason(form()), "Wrong belt");
        assert.equal(await form().props.onReject("Wrong belt"), true);
        const seen = (view: AgentProposalView) =>
          view.comment?.decision_version;
        assert.deepEqual(asked, [
          [proposal.id, "Wrong belt", 0],
          [proposal.id, "Wrong belt", seen(after)],
        ]);
        checkCleared();
      });

  const readAfter: [string, AgentProposalView | null][] = [
    [
      "and a new read says so",
      {
        ...proposal,
        may_decide: false,
        waits_for: { names: ["Lena Okafor"], more: 0 },
      },
    ],
    ["nor read it", null],
  ];
  for (const [what, after] of readAfter)
    it(`closes the form and says why once the person may not decide, ${what}`, async () => {
      const { block, props } = await open("role_refused", after);
      const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
      button(block.tree(), proposalsCopy.reject).props.onClick(pressed());
      const dialog = one(block.tree(), "RejectProposalDialog").props;
      assert.equal(await dialog.onReject("Wrong machine"), false);
      await settle();
      block.update(props());
      assert.equal(formOpen(block.tree()), false);
      assert.deepEqual(said(block.tree()), [proposalsCopy.roleRefused]);
      // Read before their roles changed, the names could include their own.
      assert.doesNotMatch(waitingLine(block.tree()), /Pia Planner/);
      assert.equal(
        elements(block.tree()).some((e) => e.props.className === "ap-foot"),
        false,
      );
      // Allowed again, the form the person left behind stays away.
      block.update({ ...props(), view: proposal });
      assert.equal(formOpen(block.tree()), false);
    });

  it("takes a proposal that's gone off the list, and says it wasn't rejected", async () => {
    const { toasts, mounted, block } = await open("not_found", null);
    const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
    button(block.tree(), proposalsCopy.reject).props.onClick(pressed());
    const dialog = one(block.tree(), "RejectProposalDialog").props;
    assert.equal(await dialog.onReject("Wrong machine"), false);
    await settle();
    assert.equal(
      elements(mounted.tree()).some((e) => nameOf(e) === "ProposalBlock"),
      false,
    );
    assert.deepEqual(toasts, [proposalsCopy.gone]);
  });
});

describe("an agent proposal answered late", () => {
  const other: AgentProposalView = {
    ...proposal,
    id: "00000000-0000-4000-8000-0000000000a2",
    record: {
      id: "00000000-0000-4000-8000-000000000043",
      code: "WO-1043",
      title: "Clean filter",
      status: "planned",
    },
    created_at: "2026-12-09T09:12:00.000Z",
  };

  /** Two proposals wait; the first is decided, and `land` gives the answer. */
  const confirmFirst = async (
    act: "confirm" | "reject" = "confirm",
    first = proposal,
  ) => {
    const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
    const toasts: string[] = [];
    const reads: string[] = [];
    let counts = 0;
    let answer: (answer: unknown) => void = noop;
    let hold: (() => void)[] | null = null;
    let readable = true;
    const later = () =>
      new Promise((done) => {
        answer = done;
      });
    const mounted = mount(AgentProposalsInbox as Drawn["type"], {
      api: {
        queue: async () => ({
          ok: true,
          value: {
            proposals: [queued, { ...other, fields: ["scheduled_day"] }],
          },
        }),
        detail: async (id: string) => {
          reads.push(id);
          if (hold) await new Promise<void>((done) => hold?.push(done));
          if (!readable) return { ok: false, error: { error: "internal" } };
          return {
            ok: true,
            value: {
              proposal: id === other.id ? other : first,
              activity: [],
            },
          };
        },
        confirm: later,
        reject: later,
        undo: async () => ({ ok: false, error: { error: "not_found" } }),
        holdUndo: never,
      },
      siteId: SITE,
      siteName: "North plant",
      timeZone: "America/Chicago",
      layout: "wide",
      online: true,
      segments: null,
      notify: (text: string) => toasts.push(text),
      onOpenRecord: noop,
      onCountsChanged: () => {
        counts++;
      },
    });
    const drain = async () => {
      mounted.tree();
      await settle();
      mounted.tree();
      await settle();
    };
    await drain();
    const props = () => one(mounted.tree(), "ProposalBlock").props;
    assert.equal(props().view.id, proposal.id);
    const block = mount(one(mounted.tree(), "ProposalBlock").type, props());
    if (act === "reject") void props().onReject("Wrong machine", 0);
    else button(block.tree(), proposalsCopy.confirm).props.onClick(pressed());
    return {
      proposalsCopy,
      toasts,
      reads,
      counts: () => counts,
      mounted,
      props,
      openOther: async () => {
        elements(mounted.tree())
          .find((e) => e.props["data-row-id"] === other.id)
          ?.props.onClick(pressed());
        await drain();
      },
      stopReading: () => {
        readable = false;
      },
      /** From here on, a read of a proposal waits until it is let go. */
      holdReads: () => {
        const held: (() => void)[] = [];
        hold = held;
        return async () => {
          hold = null;
          for (const done of held) done();
          await drain();
        };
      },
      land: async (with_: unknown) => {
        answer(with_);
        await settle();
        await settle();
      },
    };
  };
  const refusal = (error: string) => ({ ok: false, error: { error } });
  const notSaved =
    "WO-1042: Hum didn’t save your choice on Plant Copilot’s proposal. If it’s still waiting, try again.";

  for (const [error, says] of [
    ["internal", notSaved],
    [
      "no_connection",
      "WO-1042: The connection dropped, so Hum can’t tell if your choice on Plant Copilot’s proposal was saved. Check the proposal.",
    ],
    [
      "not_found",
      "WO-1042: Plant Copilot’s proposal isn’t here any more, so nothing was saved.",
    ],
  ] as const) {
    it(`names the proposal a late ${error} is about, and leaves the open one alone`, async () => {
      const { toasts, props, openOther, land } = await confirmFirst();
      await openOther();
      await land(refusal(error));
      assert.deepEqual(toasts, [says]);
      assert.equal(props().view.id, other.id);
      assert.equal(props().problem, null);
    });

    it(`says a ${error} in a toast when the page is gone before the answer`, async () => {
      const { toasts, land } = await confirmFirst();
      unmountAll();
      await land(refusal(error));
      assert.deepEqual(toasts, [says]);
    });
  }

  const stale = {
    ok: false,
    error: { error: "proposal_changed", proposal },
  };
  it("says once which proposal a stale reject was for, and leaves the open one alone (#1525)", async () => {
    const { toasts, props, openOther, land } = await confirmFirst("reject");
    await openOther();
    await land(stale);
    assert.deepEqual(toasts, [notSaved]);
    assert.equal(props().view.id, other.id);
    assert.equal(props().problem, null);
  });

  it("says a stale reject once when the page is gone before the answer (#1525)", async () => {
    const { toasts, land } = await confirmFirst("reject");
    unmountAll();
    await land(stale);
    assert.deepEqual(toasts, [notSaved]);
  });

  for (const act of ["confirm", "reject"] as const)
    it(`names the original comment once on a late ${act} without refreshing a different card (#1525)`, async () => {
      const first = { ...proposal, kind: "comment" as const, seen: {} };
      const { toasts, props, reads, openOther, land } = await confirmFirst(
        act,
        first,
      );
      await openOther();
      const before = reads.length;
      await land({
        ok: false,
        error: {
          error: "proposal_changed",
          proposal: { ...first, seen: { decision: 4 } },
        },
      });
      assert.deepEqual(toasts, [notSaved]);
      assert.equal(props().view.id, other.id);
      assert.equal(reads.length, before);
    });

  it("shows an outcome mismatch and refreshes the preview on confirm", async () => {
    const { toasts, props, land } = await confirmFirst();
    const fresh = {
      ...proposal,
      kind: "status_move",
      move: {
        targets: ["complete"],
        reasons: [],
        blocked: null,
        returned: null,
        exact: true,
        expected_status: "complete",
      },
    };
    const message =
      "The proposed result changed. Review it again before confirming.";
    await land({
      ok: false,
      error: { error: "proposal_changed", proposal: fresh, message },
    });
    assert.deepEqual(toasts, [message]);
    assert.equal(props().view.move.expected_status, "complete");
  });

  it("names the proposal when the outcome mismatch arrives late", async () => {
    const { toasts, openOther, land } = await confirmFirst();
    await openOther();
    const message =
      "The proposed result changed. Review it again before confirming.";
    await land({
      ok: false,
      error: { error: "proposal_changed", proposal, message },
    });
    assert.deepEqual(toasts, [`${notSaved} ${message}`]);
  });

  it("still silently refreshes a changed schedule on confirm", async () => {
    const { toasts, land } = await confirmFirst();
    await land(stale);
    assert.deepEqual(toasts, []);
  });

  it("lets the open proposal finish loading after a late refusal", async () => {
    const { reads, props, openOther, holdReads, land } = await confirmFirst();
    const release = holdReads();
    await openOther();
    const asked = reads.length;
    await land(refusal("role_refused"));
    assert.equal(reads.length, asked);
    await release();
    assert.equal(props().view.id, other.id);
    assert.equal(props().view.may_decide, true);
  });

  it("says a proposal couldn't load when a quiet read took over and failed", async () => {
    const { mounted, openOther, holdReads, stopReading, land } =
      await confirmFirst();
    await openOther();
    const release = holdReads();
    elements(mounted.tree())
      .find((e) => e.props["data-row-id"] === proposal.id)
      ?.props.onClick(pressed());
    mounted.tree();
    // The refusal reads the proposal again while it is still loading.
    await land(refusal("work_order_locked"));
    stopReading();
    await release();
    const shown = elements(mounted.tree()).map(nameOf);
    assert.equal(shown.includes("LoadFailed"), true);
  });

  it("says a decision was saved when the page is gone before the answer", async () => {
    const { toasts, land } = await confirmFirst();
    unmountAll();
    await land({ ok: true, value: { proposal } });
    assert.deepEqual(toasts, ["Confirmed 1 change to WO-1042"]);
  });

  it("names the proposal when Hum refuses its Undo, and reads the counts again", async () => {
    const { toasts, counts, mounted, land } = await confirmFirst();
    await land({ ok: true, value: { proposal } });
    assert.deepEqual(toasts, []);
    const before = counts();
    one(mounted.tree(), "UndoToast").props.onUndo();
    await settle();
    assert.equal(counts(), before + 1);
    assert.deepEqual(toasts, [
      "WO-1042: Hum couldn’t undo your choice on Plant Copilot’s proposal. It has changed since, or isn’t here any more.",
    ]);
  });

  it("leaves the open proposal alone when a late decision is saved", async () => {
    const { mounted, props, openOther, land } = await confirmFirst();
    await openOther();
    await land({ ok: true, value: { proposal } });
    assert.equal(props().view.id, other.id);
    assert.equal(
      elements(mounted.tree()).some(
        (e) => e.props["data-row-id"] === proposal.id,
      ),
      false,
    );
  });
});

describe("an agent proposal on its record's page", () => {
  const onRecord = async (error: string | null, online = true) => {
    const toasts: string[] = [];
    const reasons: unknown[] = [];
    const page = {
      api: {
        // Once refused, the person can't read the record's proposals either.
        onRecord: async () =>
          reasons.length === 0
            ? { ok: true, value: { proposals: [proposal] } }
            : { ok: false, error: { error: "not_found" } },
        reject: async (_id: string, reason: string) => {
          reasons.push(reason);
          return error
            ? { ok: false, error: { error, proposal } }
            : { ok: true, value: { proposal } };
        },
        undo: async () => ({ ok: false, error: { error: "no_connection" } }),
        holdUndo: never,
      },
      target: "work_order",
      recordId: proposal.record?.id,
      record: null,
      code: "WO-1042",
      timeZone: "America/Chicago",
      online: true,
      options: null,
      notify: (text: string) => toasts.push(text),
      onChanged: noop,
      onOpenSource: noop,
    };
    const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
    const mounted = mount(RecordProposals as Drawn["type"], page);
    mounted.tree();
    await settle();
    const props = () => one(mounted.tree(), "ProposalBlock").props;
    const block = mount(one(mounted.tree(), "ProposalBlock").type, props());
    button(block.tree(), proposalsCopy.reject).props.onClick(pressed());
    mounted.update({ ...page, online });
    block.update(props());
    const dialog = one(block.tree(), "RejectProposalDialog");
    return {
      proposalsCopy,
      toasts,
      mounted,
      props,
      block,
      dialog,
      reasons,
    };
  };

  it("says a stale reject once, by its record, when the page is gone before the answer (#1525)", async () => {
    const { toasts, dialog } = await onRecord("proposal_changed");
    const answered = dialog.props.onReject("Wrong machine");
    unmountAll();
    assert.equal(await answered, false);
    assert.deepEqual(toasts, [
      "WO-1042: Hum didn’t save your choice on Plant Copilot’s proposal. If it’s still waiting, try again.",
    ]);
  });

  it("keeps a failed Reject open, with why inside it", async () => {
    const { proposalsCopy, toasts, props, block, dialog } =
      await onRecord("internal");
    await rejectKeepsReason(dialog, () => {
      block.update(props());
      return one(block.tree(), "RejectProposalDialog").props;
    });
    assert.equal(props().problem, proposalsCopy.rejectFailed);
    assert.deepEqual(toasts, []);
  });

  it("says why with no connection, and sends the same reason again", async () => {
    const { props, block, dialog, reasons } = await onRecord("no_connection");
    const again = await rejectKeepsReason(dialog, () => {
      block.update(props());
      return one(block.tree(), "RejectProposalDialog").props;
    });
    assert.match(props().problem, /connection/i);
    await again();
    assert.deepEqual(reasons, ["Wrong machine", "Wrong machine"]);
  });

  it("says why in the open form when the connection drops first", async () => {
    const { props, block, dialog, reasons } = await onRecord("internal", false);
    await rejectKeepsReason(dialog, () => {
      block.update(props());
      return one(block.tree(), "RejectProposalDialog").props;
    });
    assert.deepEqual(reasons, []);
    assert.match(
      one(block.tree(), "RejectProposalDialog").props.unsaved,
      /connection/i,
    );
  });

  it("names the record in a toast when the page is gone before the answer", async () => {
    const { toasts, dialog } = await onRecord("internal");
    const answered = dialog.props.onReject("Wrong machine");
    unmountAll();
    assert.equal(await answered, false);
    assert.deepEqual(toasts, [
      "WO-1042: Hum didn’t save your choice on Plant Copilot’s proposal. If it’s still waiting, try again.",
    ]);
  });

  it("says a choice was saved when the page is gone before the answer", async () => {
    const { toasts, dialog } = await onRecord(null);
    const answered = dialog.props.onReject("Wrong machine");
    unmountAll();
    assert.equal(await answered, true);
    assert.deepEqual(toasts, ["Rejected Plant Copilot’s proposal"]);
  });

  it("says it can't tell when an Undo gets no answer", async () => {
    const { toasts, mounted, dialog } = await onRecord(null);
    assert.equal(await dialog.props.onReject("Wrong machine"), true);
    one(mounted.tree(), "UndoToast").props.onUndo();
    await settle();
    assert.deepEqual(toasts, [
      "WO-1042: Hum can’t tell if your choice on Plant Copilot’s proposal was undone. Check the proposal.",
    ]);
  });

  it("closes the form and says why once the person may not decide", async () => {
    const { proposalsCopy, toasts, props, block, dialog } =
      await onRecord("role_refused");
    assert.equal(await dialog.props.onReject("Wrong machine"), false);
    await settle();
    block.update(props());
    const shown = elements(block.tree());
    assert.equal(
      shown.some((e) => nameOf(e) === "RejectProposalDialog"),
      false,
    );
    assert.equal(
      shown.some((e) => e.props.className === "ap-foot"),
      false,
    );
    assert.deepEqual(toasts, [proposalsCopy.roleRefused]);
    // Read before their roles changed, the names could include their own.
    assert.doesNotMatch(waitingLine(block.tree()), /Pia Planner/);
  });

  it("takes a proposal that's gone away, with a toast that outlives it", async () => {
    const { proposalsCopy, toasts, mounted, dialog } =
      await onRecord("not_found");
    assert.equal(await dialog.props.onReject("Wrong machine"), false);
    await settle();
    assert.equal(
      elements(mounted.tree()).some((e) => nameOf(e) === "ProposalBlock"),
      false,
    );
    assert.deepEqual(toasts, [proposalsCopy.gone]);
  });
});

describe("a request's choice Hum couldn't save", () => {
  const asked = (n: number, over: Partial<SiteRequest> = {}): SiteRequest => ({
    id: `00000000-0000-4000-8000-0000000000c${n}`,
    site_id: SITE,
    asset_id: null,
    location_id: "00000000-0000-4000-8000-0000000000b1",
    description: `Belt ${n} squeals`,
    state: "sent",
    work_order_id: null,
    reject_reason: null,
    decided_at: null,
    decided_by: null,
    decided_by_name: null,
    created_at: "2026-12-20T07:00:00.000Z",
    created_by: null,
    photos: [],
    ...over,
  });

  /** The triage page with its answers. */
  const triage = (api: Props, notify: (text: string) => void = noop) =>
    mount(TriagePage as Drawn["type"], {
      asker: asksNobody,
      api,
      siteId: SITE,
      siteName: "North plant",
      timeZone: "America/Chicago",
      orders: [],
      setting: null,
      assets: [],
      places: [
        { id: "00000000-0000-4000-8000-0000000000b1", name: "Bottling hall" },
      ],
      online: true,
      layout: "wide",
      filterRef: { current: null },
      drawer: { open: false, onOpen: noop, onClose: noop },
      notify,
      onDecided: noop,
      onOpenOrder: noop,
    });

  /** Rejects the first request; the list read next holds `then`. */
  const reject = async (error: string, then: SiteRequest[]) => {
    let list = [asked(1), asked(2)];
    const mounted = triage({
      list: async () => ({ ok: true, value: list }),
      suggest: async () => ({ ok: true, value: null }),
      decide: async () => {
        list = then;
        return { ok: false, error: { error } };
      },
    });
    mounted.tree();
    await settle();
    const sheet = () => one(mounted.tree(), "RequestSheet").props;
    assert.equal(sheet().request.id, asked(1).id);
    sheet().onPanel("reject");
    assert.equal(sheet().panel, "reject");
    sheet().onDecide({ kind: "reject", reason: "Wrong machine" });
    await settle();
    await settle();
    // Drawn once: in the request's open form, or on the page above it.
    const alerts = elements(mounted.tree()).filter(
      (element) => element.props.role === "alert",
    );
    assert.equal(alerts.length, 1);
    return sheet();
  };

  it("says why in the form while the request still waits", async () => {
    const sheet = await reject("internal", [asked(1), asked(2)]);
    assert.equal(sheet.panel, "reject");
    assert.ok(sheet.problem);
  });

  /** Approves the first request as filled in here. Its sends get these answers in turn. */
  const approving = async (...answers: unknown[]) => {
    const sent: unknown[] = [];
    const told: string[] = [];
    const mounted = triage(
      {
        list: async () => {
          told.push("list read");
          return { ok: true, value: [asked(1), asked(2)] };
        },
        suggest: async () => ({ ok: true, value: null }),
        decide: async (...what: unknown[]) => {
          sent.push(what);
          return answers.shift();
        },
      },
      () => told.push("toast"),
    );
    mounted.tree();
    await settle();
    one(mounted.tree(), "RequestSheet").props.onPanel("approve");
    const sheet = mountPart(mounted, "RequestSheet", { redraw: true });
    type(sheet, triageCopy.title, "Belt 1: new roller");
    type(sheet, triageCopy.workType, "inspection");
    one(sheet.tree(), "RadioGroup").props.onChange("high");
    told.length = 0;
    return {
      sent,
      told,
      panel: () => one(mounted.tree(), "RequestSheet").props.panel,
      send: async () => {
        send(sheet);
        await settle();
        await settle();
      },
      now: () => {
        const tree = sheet.tree();
        const [says] = elements(tree).filter((e) => e.props.role === "alert");
        return [
          field(tree, triageCopy.title).props.value,
          field(tree, triageCopy.workType).props.value,
          one(tree, "RadioGroup").props.value,
          elements(says).find((e) => e.type === "p")?.props.children,
        ];
      },
    };
  };
  const filled = ["Belt 1: new roller", "inspection", "high"];

  it("keeps an approval as filled in, says why, and sends the same again", async () => {
    const saved = {
      request: asked(1, { state: "approved" }),
      work_order: null,
    };
    const form = await approving(
      { ok: false, error: { error: "no_connection" } },
      { ok: true, value: saved },
    );
    await form.send();
    assert.deepEqual(form.now(), [...filled, triageCopy.noConnection]);
    assert.equal(form.panel(), "approve");
    assert.deepEqual(form.told, []);
    await form.send();
    assert.equal(form.sent.length, 2);
    assert.deepEqual(form.sent[1], form.sent[0]);
    assert.equal(form.panel(), null);
    assert.deepEqual(form.told, ["toast"]);
  });

  it("says so once the person's role no longer allows it, and keeps the approval as filled in", async () => {
    const form = await approving({
      ok: false,
      error: { error: "role_refused" },
    });
    await form.send();
    assert.deepEqual(form.now(), [...filled, triageCopy.roleChanged]);
    assert.equal(form.panel(), "approve");
    assert.deepEqual(form.told, ["list read"]);
  });

  /** Rejects the first request and leaves its answer to `land`. */
  const rejectLate = async () => {
    const toasts: string[] = [];
    let answer: (answer: unknown) => void = noop;
    const mounted = triage(
      {
        list: async () => ({
          ok: true,
          value: [asked(1), asked(2), asked(3)],
        }),
        suggest: async () => ({ ok: true, value: null }),
        decide: () =>
          new Promise((done) => {
            answer = done;
          }),
      },
      (text: string) => toasts.push(text),
    );
    mounted.tree();
    await settle();
    const sheet = () => one(mounted.tree(), "RequestSheet").props;
    sheet().onPanel("reject");
    sheet().onDecide({ kind: "reject", reason: "Wrong machine" });
    return {
      toasts,
      mounted,
      sheet,
      open: (n: number) => {
        elements(mounted.tree())
          .filter((element) => nameOf(element) === "RequestCard")
          .find((card) => card.props.request.id === asked(n).id)
          ?.props.onOpen();
        mounted.tree();
      },
      land: async (with_: unknown) => {
        answer(with_);
        await settle();
        await settle();
      },
    };
  };

  /** Rejects the first request, opens the second, then lets the answer land. */
  const rejectThenMove = async (answer: unknown) => {
    const { toasts, mounted, sheet, open, land } = await rejectLate();
    open(2);
    sheet().onPanel("reject");
    await land(answer);
    // The second request keeps the form the person opened on it.
    assert.equal(sheet().request.id, asked(2).id);
    assert.equal(sheet().panel, "reject");
    assert.equal(sheet().problem, null);
    assert.equal(
      elements(mounted.tree()).some((e) => e.props.role === "alert"),
      false,
    );
    return toasts;
  };

  for (const error of ["internal", "no_connection", "request_decided"])
    it(`names the request a late ${error} is about, and leaves the open one alone`, async () => {
      const toasts = await rejectThenMove({ ok: false, error: { error } });
      assert.equal(toasts.length, 1);
      assert.match(toasts[0] ?? "", /Bottling hall/);
    });

  it("doesn't say a late choice wasn't saved when only its answer was lost", async () => {
    const toasts = await rejectThenMove({
      ok: false,
      error: { error: "no_connection" },
    });
    assert.deepEqual(toasts, [triageCopy.lateUnsure("Bottling hall")]);
  });

  it("says a late choice's request is gone", async () => {
    const toasts = await rejectThenMove({
      ok: false,
      error: { error: "not_found" },
    });
    assert.deepEqual(toasts, [triageCopy.lateGone("Bottling hall")]);
  });

  it("says a late choice wasn't saved because the person's roles changed", async () => {
    const toasts = await rejectThenMove({
      ok: false,
      error: { error: "role_refused" },
    });
    assert.deepEqual(toasts, [triageCopy.lateRoleChanged("Bottling hall")]);
  });

  it("leaves the open request alone when a late choice is saved", async () => {
    const toasts = await rejectThenMove({
      ok: true,
      value: { request: asked(1, { state: "rejected" }), work_order: null },
    });
    assert.equal(toasts.length, 1);
    assert.match(toasts[0] ?? "", /Bottling hall/);
  });

  for (const [what, cards] of [
    ["its own card again", [1]],
    ["another request and came back", [2, 1]],
  ] as const) {
    it(`answers on the page after the person opened ${what}`, async () => {
      const failed = await rejectLate();
      for (const card of cards) failed.open(card);
      await failed.land({ ok: false, error: { error: "internal" } });
      assert.equal(failed.sheet().request.id, asked(1).id);
      assert.deepEqual(failed.toasts, []);
      assert.equal(
        elements(failed.mounted.tree()).filter((e) => e.props.role === "alert")
          .length,
        1,
      );

      const saved = await rejectLate();
      for (const card of cards) saved.open(card);
      await saved.land({
        ok: true,
        value: { request: asked(1, { state: "rejected" }), work_order: null },
      });
      assert.equal(saved.sheet().request.id, asked(2).id);
      assert.equal(saved.toasts.length, 1);
    });
  }

  it("names the request in a toast when the page is gone before the answer", async () => {
    const { toasts, land } = await rejectLate();
    unmountAll();
    await land({ ok: false, error: { error: "internal" } });
    assert.equal(toasts.length, 1);
    assert.match(toasts[0] ?? "", /Bottling hall/);
  });

  for (const [what, then] of [
    ["was decided", [asked(1, { state: "rejected" }), asked(2)]],
    ["left the list", [asked(2)]],
  ] as const) {
    it(`says why on the page once the request ${what}`, async () => {
      const sheet = await reject("not_found", [...then]);
      assert.equal(sheet.request.id, then[0].id);
      assert.equal(sheet.panel, null);
      assert.equal(sheet.problem, null);
    });
  }
});

/** The buttons that show they are working, by their words. */
const working = (tree: unknown) =>
  elements(tree)
    .filter((e) => e.type === "button" && e.props["aria-busy"])
    .map((e) => [e.props.children].flat(9).filter((w) => typeof w === "string"))
    .map((words) => words.join("").trim());
/** Every button of the form that still answers a press. */
const pressable = (tree: unknown) =>
  elements(tree).filter(
    (e) =>
      e.type === "button" &&
      /hum-btn/.test(e.props.className) &&
      !e.props.disabled,
  );

describe("a clash's form while its choice is sent (#1360)", () => {
  const name = conflictFieldLabel("location", "name");
  /** The inbox and its clash. Its sends get these answers in turn, then none. */
  function clash(...answers: Answer[]) {
    const sent: unknown[] = [];
    const shown = { ...view, review: [late] };
    const { mounted } = inbox(null, {
      conflicts: {
        load: { kind: "loaded", view: shown, at: 0 },
        view: shown,
        reload: noop,
        send: async (change: unknown) => {
          sent.push(change);
          return answers.length > 0 ? answers.shift() : never();
        },
        holdUndo: never,
      },
    });
    const props = () => one(mounted.tree(), "ClashSheet").props;
    const sheet = mount(one(mounted.tree(), "ClashSheet").type, props());
    const tree = () => {
      sheet.update(props());
      return sheet.tree();
    };
    const rows = () => one(mounted.tree(), "InboxRows").props;
    return { sent, props, rows, sheet: { ...sheet, tree } };
  }

  it("stays there, locked, with one button working", () => {
    const { sent, props, sheet } = clash();
    props().setCorrecting(true);
    type(sheet, name, "Pump Room 2");
    send(sheet);
    assert.equal(props().correcting, true);
    assert.equal(field(sheet.tree(), name).props.value, "Pump Room 2");
    assert.deepEqual(open(sheet.tree()), []);
    assert.deepEqual(pressable(sheet.tree()), []);
    assert.deepEqual(working(sheet.tree()), [copy.saveCorrected]);
    send(sheet);
    assert.equal(sent.length, 1);
    one(sheet.tree(), "form").props.onKeyDown({ key: "Escape" });
    assert.equal(props().correcting, true, "Escape waits for the answer too");
  });

  it("sends the same value again when it wasn't saved, and closes once it is", async () => {
    const taken = { outcome: "applied", change_id: "change-2" };
    const { sent, props, sheet } = clash(null, REFUSED, taken);
    props().setCorrecting(true);
    type(sheet, name, "Pump Room 2");
    for (const _ of ["no connection", "a refusal"]) {
      send(sheet);
      assert.deepEqual(said(sheet.tree()), [null], "not while it is sent");
      await settle();
      assert.deepEqual(said(sheet.tree()), [props().unsaved]);
      assert.ok(props().unsaved);
      assert.equal(field(sheet.tree(), name).props.value, "Pump Room 2");
    }
    send(sheet);
    await settle();
    assert.equal(sent.length, 3);
    assert.deepEqual([sent[1], sent[2]], [sent[0], sent[0]]);
    assert.deepEqual([props().correcting, props().unsaved], [false, null]);
  });

  it("says the value it saved, not that it was kept from Hum", async () => {
    const taken = { outcome: "applied", change_id: "change-2" };
    const { props, sheet, rows } = clash(taken);
    props().setCorrecting(true);
    type(sheet, name, "Pump Room 2");
    send(sheet);
    await settle();
    assert.equal(rows().settled.text, "Settled · saved Pump Room 2");
  });

  it("stays, unsaved and as typed, once the person's role no longer allows it", async () => {
    const lost = { outcome: "refused", reason: "not_allowed" };
    const { sent, props, sheet } = clash(lost);
    props().setCorrecting(true);
    type(sheet, name, "Pump Room 2");
    send(sheet);
    await settle();
    assert.equal(sent.length, 1);
    assert.equal(props().correcting, true);
    assert.deepEqual(said(sheet.tree()), [copy.failed]);
    assert.equal(field(sheet.tree(), name).props.value, "Pump Room 2");
  });

  it("closes on Escape before that", () => {
    const { props, sheet } = clash();
    props().setCorrecting(true);
    one(sheet.tree(), "form").props.onKeyDown({ key: "Escape" });
    assert.equal(props().correcting, false);
  });

  it("names a blank value under it, and sends nothing", () => {
    const { sent, props, sheet } = clash();
    props().setCorrecting(true);
    type(sheet, name, " ");
    assert.equal(problem(sheet.tree(), name), undefined);
    send(sheet);
    assert.equal(problem(sheet.tree(), name), copy.correctedProblem);
    assert.equal(sent.length, 0);
    type(sheet, name, "Pump Room 2");
    assert.equal(problem(sheet.tree(), name), undefined);
  });

  it("keeping a value shows on the button that was pressed", () => {
    const { sent, sheet } = clash();
    const cards = () =>
      elements(sheet.tree()).filter((e) => nameOf(e) === "KeepButton");
    const [first, second] = cards().map(({ type, props }) =>
      mount(type, props),
    );
    assert.ok(first && second);
    one(first.tree(), "button").props.onClick(pressed());
    assert.equal(sent.length, 1);
    cards().forEach(({ props }, at) => {
      [first, second][at]?.update(props);
    });
    assert.deepEqual(
      [first, second].map((card) => {
        const { props } = one(card.tree(), "button");
        return [props.disabled, props["aria-busy"]];
      }),
      [
        [true, true],
        [true, undefined],
      ],
    );
  });
});

describe("a change Hum didn't take, sent again (#1360)", () => {
  const HALL = "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
  const ROOM = "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d7";
  /** The sheet, and its page, which is busy from the first send on. */
  async function refused(over: Props) {
    const { RefusalSheet } = await import("../src/conflicts/RefusalSheet.tsx");
    const sent: Props[] = [];
    const props = {
      refusal: {
        change_id: "c-1",
        site_id: SITE,
        table_name: "asset",
        record_id: "44444444-4444-4444-8444-444444444444",
        op: "update",
        base: { name: 2 },
        fields: { name: "Filler 3" },
        reason: "invalid",
        received_at: "2026-12-20T07:08:00.000Z",
        record: {
          code: "AST-0003",
          name: "Filler",
          field_versions: { name: 4 },
        },
        ...over,
      },
      locationTree: buildTree([
        { id: HALL, parent_id: null, name: "Bottling hall", code: "LOC-0002" },
        { id: ROOM, parent_id: null, name: "Pump Room", code: "LOC-0001" },
      ] as never),
      siteName: "North plant",
      today: "2026-12-24",
      online: true,
      busy: false,
      show: String,
      onAction: (change: Props) => {
        sent.push(change);
        sheet.update({ ...props, busy: true });
      },
      onOpenRecord: noop,
    };
    const sheet = mount(RefusalSheet as Drawn["type"], props);
    return { sheet, sent };
  }
  const correct = (sheet: { tree(): unknown }) =>
    button(sheet.tree(), copy.correctAndResend).props.onClick(pressed());

  it("can't be changed or sent twice", async () => {
    const { sheet, sent } = await refused({});
    const name = conflictFieldLabel("asset", "name");
    correct(sheet);
    type(sheet, name, "Filler 3 north");
    send(sheet);
    send(sheet);
    assert.deepEqual(
      sent.map(({ fields, base, resends }) => [fields, base, resends]),
      [[{ name: "Filler 3 north" }, { name: 4 }, "c-1"]],
    );
    assert.equal(field(sheet.tree(), name).props.value, "Filler 3 north");
    assert.deepEqual(open(sheet.tree()), []);
    assert.deepEqual(pressable(sheet.tree()), []);
    assert.deepEqual(working(sheet.tree()), [copy.resend]);
  });

  it("names what can't be sent under it, and sends nothing", async () => {
    for (const [refusal, label, right, says, sends] of [
      [
        { fields: { name: " " } },
        conflictFieldLabel("asset", "name"),
        "Filler 3 north",
        copy.correctedProblem,
        { name: "Filler 3 north" },
      ],
      [
        { fields: { installed_on: "2026-02-31" } },
        conflictFieldLabel("asset", "installed_on"),
        "2026-02-28",
        copy.correctedProblem,
        { installed_on: "2026-02-28" },
      ],
      [
        { table_name: "location", record_id: ROOM, fields: { parent_id: ME } },
        conflictFieldLabel("location", "parent_id"),
        HALL,
        copy.choosePlace,
        { parent_id: HALL },
      ],
    ] as const) {
      const { sheet, sent } = await refused(refusal);
      correct(sheet);
      send(sheet);
      assert.deepEqual(sent, []);
      assert.equal(problem(sheet.tree(), label), says);
      type(sheet, label, right);
      assert.equal(problem(sheet.tree(), label), undefined);
      send(sheet);
      assert.deepEqual(
        sent.map(({ fields }) => fields),
        [sends],
      );
    }
  });

  it("shows Discard working, and nothing else to press", async () => {
    const { sheet, sent } = await refused({});
    button(sheet.tree(), copy.discard).props.onClick(pressed());
    assert.deepEqual(
      sent.map(({ op, fields }) => [op, fields]),
      [["discard", { change_id: "c-1" }]],
    );
    assert.deepEqual(working(sheet.tree()), [copy.discard]);
    assert.deepEqual(pressable(sheet.tree()), []);
  });
});

describe("a choice Hum couldn't take", () => {
  const answerTo = async (error: object) => {
    const asked = {
      api: {
        list: never,
        poll: never,
        holdUndo: never,
        send: async () => ({ ok: false, error }),
      } as unknown as ConflictsApi,
      siteId: SITE,
      online: true,
      onSignedOut: noop,
    };
    const hook = mount(() => useConflicts(asked), {});
    return (hook.tree() as Conflicts).send({} as InboxChange);
  };

  it("tells a server error from no connection", async () => {
    assert.deepEqual(await answerTo({ error: "server_error", status: 500 }), {
      outcome: "failed",
    });
    assert.equal(await answerTo({ error: "no_connection" }), null);
  });

  it("says a rejected entry's decision couldn't be applied", async () => {
    const { mounted } = inbox(
      { outcome: "failed" },
      { opening: late.entry.id },
    );
    one(mounted.tree(), "ReviewSheet").props.onAccept();
    await settle();
    assert.equal(
      one(mounted.tree(), "ReviewSheet").props.problem,
      copy.reviewFailed,
    );
  });
});

describe("an entry that is decided (#1360)", () => {
  const reviewed = (over: Props = {}) => {
    const { mounted } = inbox(null, { opening: late.entry.id });
    const { type: sheet, props } = one(mounted.tree(), "ReviewSheet");
    return mount(sheet, { ...props, ...over });
  };
  /** Its Reject dialog, on an entry whose stock is charged to something. */
  function reject(over: Props = {}) {
    const body = reviewed();
    button(body.tree(), copy.rejectWithReason).props.onClick(pressed());
    const dialog = one(body.tree(), "RejectDialog");
    const sent: unknown[][] = [];
    const onReject = (...what: unknown[]) => {
      sent.push(what);
      return never();
    };
    const page = mount(dialog.type, { ...dialog.props, onReject, ...over });
    const label = `${copy.rejectReason} ${copy.rejectReasonHint(dialog.props.name)}`;
    return { page, sent, label };
  }

  it("shows Accept working, and can't be decided twice", () => {
    const body = reviewed();
    const [accept] = pressable(body.tree());
    accept?.props.onClick(pressed());
    const { props } = one(
      inbox(null, { opening: late.entry.id }).mounted.tree(),
      "ReviewSheet",
    );
    body.update({ ...props, busy: true });
    assert.equal(working(body.tree()).length, 1);
    assert.deepEqual(pressable(body.tree()), []);
  });

  it("says a missing or long reason at the right time", () => {
    const { page, sent, label } = reject();
    leave(page, label, "keyboard");
    assert.equal(problem(page.tree(), label), undefined, "left empty");
    type(page, label, "x".repeat(501));
    assert.equal(problem(page.tree(), label), undefined);
    leave(page, label, "keyboard");
    assert.equal(problem(page.tree(), label), copy.rejectTooLong);
    type(page, label, "");
    send(page);
    assert.equal(problem(page.tree(), label), copy.rejectProblem);
    assert.deepEqual(sent, []);
  });

  it("asks what stock is charged to, and locks while it is sent", () => {
    const network = globalThis.fetch;
    globalThis.fetch = never as unknown as typeof fetch;
    try {
      const { page, sent, label } = reject({ movementSite: SITE });
      const target = t("session.part-issue.rechargeTarget");
      const centre = t("session.part-issue.centre");
      const missing = t("session.part-issue.rechargeRequired");
      type(page, label, "Wrong machine");
      const [submit] = elements(page.tree()).filter(
        (e) => e.props.type === "submit",
      );
      assert.equal(submit?.props.disabled, false, "it says what is missing");
      send(page);
      assert.equal(problem(page.tree(), target), missing);
      type(page, target, "centre");
      assert.equal(problem(page.tree(), target), undefined);
      send(page);
      assert.equal(problem(page.tree(), centre), missing);
      assert.deepEqual(sent, []);
      type(page, centre, "Line 2");
      send(page);
      assert.equal(sent.length, 1);
      assert.deepEqual(open(page.tree()), []);
      assert.deepEqual(working(page.tree()), [copy.rejectEntry]);
      assert.deepEqual(pressable(page.tree()), []);
    } finally {
      globalThis.fetch = network;
    }
  });
});

describe("an agent's proposal while it is edited (#1360)", () => {
  async function editing() {
    const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
    const { ProposalBlock } = await import(
      "../src/conflicts/ProposalBlock.tsx"
    );
    const sent: unknown[][] = [];
    const props = {
      view: proposal,
      offlineSince: "",
      timeZone: "America/Chicago",
      online: true,
      busy: false,
      problem: null,
      options: null,
      onConfirm: (...what: unknown[]) => {
        sent.push(what);
        block.update({ ...props, busy: true });
        return never();
      },
      onReject: never,
    };
    const block = mount(ProposalBlock as unknown as Drawn["type"], props);
    button(block.tree(), proposalsCopy.edit).props.onClick(pressed());
    return { block, sent, proposalsCopy };
  }
  const controls = (block: { tree(): unknown }, over: Props = {}) => {
    const { type: control, props } = one(block.tree(), "FieldControl");
    return mount(control, { ...props, ...over });
  };

  it("is locked while it is sent, with one button working", async () => {
    const { block, sent, proposalsCopy } = await editing();
    one(block.tree(), "FieldControl").props.onChange("2026-12-10");
    assert.equal(open(controls(block).tree()).length, 1);
    const save = () => button(block.tree(), proposalsCopy.saveAndConfirm).props;
    save().onClick(pressed());
    assert.equal(sent.length, 1);
    assert.equal(one(block.tree(), "FieldControl").props.typed, "2026-12-10");
    assert.deepEqual(open(controls(block).tree()), []);
    assert.deepEqual(working(block.tree()), [proposalsCopy.saveAndConfirm]);
    assert.deepEqual(pressable(block.tree()), []);
  });

  it("uses Hum's own date and time", async () => {
    const { block } = await editing();
    for (const [name, control] of [
      ["scheduled_day", "DateField"],
      ["installed_on", "DateField"],
      ["scheduled_start_time", "TimeField"],
    ]) {
      const chosen: unknown[] = [];
      const page = controls(block, {
        field: name,
        typed: "",
        onChange: (next: unknown) => chosen.push(next),
      });
      one(page.tree(), control ?? "").props.onChange({
        target: { value: "entered" },
      });
      assert.deepEqual(chosen, ["entered"]);
    }
  });

  it("says why a value can't be used once it is left", async () => {
    const { block } = await editing();
    const over = { field: "estimated_hours", typed: "many" };
    const page = controls(block, over);
    const says = () =>
      elements(page.tree())
        .filter((e) => e.props.role === "alert")
        .map((e) => e.props.children);
    assert.deepEqual(says(), []);
    one(page.tree(), "input").props.onBlur({ relatedTarget: null });
    assert.equal(says().length, 1);
    assert.equal(one(page.tree(), "input").props["aria-invalid"], true);
    page.update({
      ...one(block.tree(), "FieldControl").props,
      ...over,
      typed: "2",
    });
    assert.deepEqual(says(), []);
  });

  it("says a long reason to reject is too long once it is left", async () => {
    const { block, proposalsCopy } = await editing();
    button(block.tree(), proposalsCopy.cancel).props.onClick(pressed());
    button(block.tree(), proposalsCopy.reject).props.onClick(pressed());
    const dialog = one(block.tree(), "RejectProposalDialog");
    const page = mount(dialog.type, dialog.props);
    const label = proposalsCopy.rejectReason(proposal.agent.name);
    type(page, label, "x".repeat(501));
    assert.equal(problem(page.tree(), label), undefined);
    leave(page, label, "keyboard");
    assert.equal(problem(page.tree(), label), proposalsCopy.rejectTooLong);
  });
});
