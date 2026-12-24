import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type { AgentProposalView, SiteRequest } from "@hum/session";
import { buildTree } from "@hum/session";
import { parseConflictsView } from "../src/conflicts-api.ts";
import { conflictsCopy as copy } from "../src/conflicts-copy.ts";
import { triageCopy } from "../src/triage-copy.ts";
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

// A choice Hum didn't take stays open: what the person typed is still there,
// and the reason sits on the item instead of in a toast that leaves (#1352).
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

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const ME = "11111111-2222-4333-8444-555555555555";
const noop = () => {};
const never = () => new Promise(noop);
/** The event of a pressed button, or of the form it sends. */
const press = () => {
  const by = {
    ownerDocument: { activeElement: null },
    contains: () => false,
    querySelector: () => null,
    querySelectorAll: () => [],
    isConnected: false,
  };
  return { preventDefault: noop, currentTarget: by, target: by };
};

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

function inbox(answer: Answer, over: Props = {}) {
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
        return answer;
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
      one(form.tree(), "form").props.onSubmit(press());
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
      button(body.tree(), copy.rejectWithReason).props.onClick(press());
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

const reasonField = (tree: unknown) =>
  one(one(tree, "Row").props.children({}), "textarea");

/** Types a reason, sends it, and checks the dialog still holds it. */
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
  one(shown.tree(), "Modal").props.onSubmit(press());
  await settle();
  shown.update({ ...next(), onClose });
  assert.equal(closed, false);
  assert.equal(reasonField(shown.tree()).props.value, "Wrong machine");
  assert.equal(reasonField(shown.tree()).props.disabled, false);
  const [text] = said(shown.tree());
  assert.ok(text);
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
    button(block.tree(), proposalsCopy.edit).props.onClick(press());
    one(block.tree(), "FieldControl").props.onChange("2026-12-10");
    button(block.tree(), proposalsCopy.saveAndConfirm).props.onClick(press());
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
    button(block.tree(), proposalsCopy.reject).props.onClick(press());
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
    button(block.tree(), proposalsCopy.reject).props.onClick(press());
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
    button(block.tree(), proposalsCopy.reject).props.onClick(press());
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
      button(block.tree(), proposalsCopy.reject).props.onClick(press());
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
    button(block.tree(), proposalsCopy.reject).props.onClick(press());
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

  /** Two proposals wait; the first is confirmed, and `land` gives the answer. */
  const confirmFirst = async () => {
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
              proposal: id === other.id ? other : proposal,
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
    button(block.tree(), proposalsCopy.confirm).props.onClick(press());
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
          ?.props.onClick(press());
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
      ?.props.onClick(press());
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
    let asks = 0;
    const page = {
      api: {
        // Once refused, the person can't read the record's proposals either.
        onRecord: async () =>
          asks === 0
            ? { ok: true, value: { proposals: [proposal] } }
            : { ok: false, error: { error: "not_found" } },
        reject: async () => {
          asks++;
          return error
            ? { ok: false, error: { error } }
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
    button(block.tree(), proposalsCopy.reject).props.onClick(press());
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
      asks: () => asks,
    };
  };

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

  it("says why in the open form when the connection drops first", async () => {
    const { props, block, dialog, asks } = await onRecord("internal", false);
    await rejectKeepsReason(dialog, () => {
      block.update(props());
      return one(block.tree(), "RejectProposalDialog").props;
    });
    assert.equal(asks(), 0);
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

  /** Rejects the first request; the list read next holds `then`. */
  const reject = async (error: string, then: SiteRequest[]) => {
    let list = [asked(1), asked(2)];
    const mounted = mount(TriagePage as Drawn["type"], {
      api: {
        list: async () => ({ ok: true, value: list }),
        suggest: async () => ({ ok: true, value: null }),
        decide: async () => {
          list = then;
          return { ok: false, error: { error } };
        },
      },
      siteId: SITE,
      siteName: "North plant",
      timeZone: "America/Chicago",
      orders: [],
      setting: null,
      assets: [],
      places: [],
      online: true,
      layout: "wide",
      filterRef: { current: null },
      drawer: { open: false, onOpen: noop, onClose: noop },
      notify: noop,
      onDecided: noop,
      onOpenOrder: noop,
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

  /** Rejects the first request and leaves its answer to `land`. */
  const rejectLate = async () => {
    const toasts: string[] = [];
    let answer: (answer: unknown) => void = noop;
    const mounted = mount(TriagePage as Drawn["type"], {
      api: {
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
      notify: (text: string) => toasts.push(text),
      onDecided: noop,
      onOpenOrder: noop,
    });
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
