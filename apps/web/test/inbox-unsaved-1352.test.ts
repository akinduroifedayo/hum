import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type { AgentProposalView, SiteRequest } from "@hum/session";
import { buildTree } from "@hum/session";
import { parseConflictsView } from "../src/conflicts-api.ts";
import { conflictsCopy as copy } from "../src/conflicts-copy.ts";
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
const press = () => ({ preventDefault: noop });

const page = globalThis as { document?: unknown };
before(() => {
  page.document = {
    visibilityState: "visible",
    addEventListener: noop,
    removeEventListener: noop,
  };
});
afterEach(unmountAll);
after(() => {
  delete page.document;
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
      button(body.tree(), copy.rejectWithReason).props.onClick();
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
  waits_for: { names: [], more: 0 },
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
  const open = async (error = "no_connection") => {
    const failed = { ok: false, error: { error } };
    const asked: unknown[][] = [];
    const toasts: string[] = [];
    const answer = async (...args: unknown[]) => {
      asked.push(args);
      return failed;
    };
    const mounted = mount(AgentProposalsInbox as Drawn["type"], {
      api: {
        queue: async () => ({ ok: true, value: { proposals: [queued] } }),
        detail: async () => ({ ok: true, value: { proposal, activity: [] } }),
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
    });
    mounted.tree();
    await settle();
    mounted.tree();
    await settle();
    const props = () => one(mounted.tree(), "ProposalBlock").props;
    const block = mount(one(mounted.tree(), "ProposalBlock").type, props());
    return { asked, toasts, block, props };
  };

  it("keeps an edited value typed after Save and confirm", async () => {
    const { asked, toasts, block, props } = await open();
    const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
    button(block.tree(), proposalsCopy.edit).props.onClick();
    one(block.tree(), "FieldControl").props.onChange("2026-12-10");
    button(block.tree(), proposalsCopy.saveAndConfirm).props.onClick();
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
    button(block.tree(), proposalsCopy.reject).props.onClick();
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
    button(block.tree(), proposalsCopy.reject).props.onClick();
    await rejectKeepsReason(one(block.tree(), "RejectProposalDialog"), () => {
      block.update(props());
      return one(block.tree(), "RejectProposalDialog").props;
    });
    assert.equal(props().problem, proposalsCopy.rejectFailed);
    assert.deepEqual(toasts, []);
  });
});

describe("an agent proposal on its record's page", () => {
  it("keeps a failed Reject open, with why inside it", async () => {
    const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");
    const toasts: string[] = [];
    const mounted = mount(RecordProposals as Drawn["type"], {
      api: {
        onRecord: async () => ({ ok: true, value: { proposals: [proposal] } }),
        reject: async () => ({ ok: false, error: { error: "internal" } }),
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
    });
    mounted.tree();
    await settle();
    const props = () => one(mounted.tree(), "ProposalBlock").props;
    const block = mount(one(mounted.tree(), "ProposalBlock").type, props());
    button(block.tree(), proposalsCopy.reject).props.onClick();
    await rejectKeepsReason(one(block.tree(), "RejectProposalDialog"), () => {
      block.update(props());
      return one(block.tree(), "RejectProposalDialog").props;
    });
    assert.equal(props().problem, proposalsCopy.rejectFailed);
    assert.deepEqual(toasts, []);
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
