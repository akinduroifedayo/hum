import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type {
  AgentProposalQueueRow,
  AgentProposalRow,
  AgentProposalView,
  SitePerson,
  WorkOrderAgentField,
} from "@hum/session";
import { mobile } from "../../../packages/i18n/src/messages/en/mobile.ts";
import { assertNoBannedTerms } from "../../web/test/glossary.ts";
import type { AgentProposalsApi } from "../src/agent-proposals/api.ts";
import { agentProposalsApi } from "../src/agent-proposals/api.ts";
import {
  blockFooter,
  blockHeader,
  changeCount,
  changedEdits,
  confirmBody,
  confirmedToast,
  confirmLabel,
  createTitle,
  decisionOutcome,
  editControl,
  editedValue,
  editingLine,
  editOptions,
  editStart,
  editsOf,
  emptyQueue,
  heldAfterLoad,
  noPick,
  noSources,
  placeLine,
  priorityRow,
  proposalsWaiting,
  provenanceByFact,
  provenanceLine,
  type QueueState,
  queueRowView,
  REJECT_COUNTER_FROM,
  refreshAfterUndo,
  rowViews,
  shownQueue,
  sourcesLine,
  staleNote,
  suggestsLine,
  urgencyOption,
  valueText,
  withDecision,
} from "../src/agent-proposals/model.ts";
import {
  proposalItemId,
  proposalOfItem,
} from "../src/agent-proposals/phone.ts";
import { proposalQueue } from "../src/agent-proposals/queue-store.ts";
import type { Inbox } from "../src/inbox/model.ts";
import { inboxBadge, waitingRows } from "../src/inbox/notifications.ts";

// #572: outside agents' proposals on a phone: the Inbox row and badge, the
// pushed list, the block on a work order and a create's preview. The screens
// draw these values; a decision always goes to Hum at once.

const SERVER = "https://hum.example";
const TZ = "UTC";
const NOW = Date.parse("2026-12-11T09:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const later = (minutes: number) =>
  new Date(NOW + minutes * 60_000).toISOString();

const agent: AgentProposalView["agent"] = {
  id: "ag-1",
  name: "Plant Copilot",
  acting_role: "Planner",
  acting_company: false,
  site_code: "D02",
  key_ending: "",
  key_revoked_at: null,
};

function row(over: Partial<AgentProposalRow> = {}): AgentProposalRow {
  return {
    field: "scheduled_day",
    base: { value: "2026-12-09", names: [] },
    now: { value: "2026-12-09", names: [] },
    proposed: { value: "2026-12-10", names: [] },
    changed_since: null,
    saved: null,
    outcome: null,
    ...over,
  };
}

function view(over: Partial<AgentProposalView> = {}): AgentProposalView {
  return {
    id: "p-1",
    kind: "change",
    site_id: "s-d02",
    agent,
    record: {
      id: "wo-1",
      code: "WO-1042",
      title: "Filler 2 seal leak",
      status: "scheduled",
    },
    place: null,
    rows: [
      row(),
      row({
        field: "scheduled_shift_id",
        base: { value: "sh-n", names: ["Night"] },
        now: { value: "sh-n", names: ["Night"] },
        proposed: { value: "sh-d", names: ["Day"] },
      }),
      row({
        field: "estimated_hours",
        base: { value: 2, names: [] },
        now: { value: 2, names: [] },
        proposed: { value: 2.5, names: [] },
      }),
    ],
    reason: "The seal kit arrives Thursday morning.",
    sources: [
      { kind: "work_order", id: "wo-9", code: "WO-1031", title: "Seal swap" },
      { kind: "asset", id: "as-1", code: null, title: "Line 3 PLC" },
      { kind: "document", id: "d-1", code: null, title: "Seal manual" },
    ],
    cited: true,
    created_at: ago(180),
    may_decide: true,
    needs: { roles: ["Planner"], site_code: "D02" },
    waits_for: { names: ["Priya Nair"], more: 0 },
    state: "waiting",
    final: false,
    decided: null,
    undo_until: null,
    reject_reason: null,
    closed_as: null,
    seen: { scheduled_day: 3, scheduled_shift_id: 1, estimated_hours: 2 },
    urgency: null,
    ...over,
  };
}

function createView(over: Partial<AgentProposalView> = {}): AgentProposalView {
  return view({
    id: "p-2",
    kind: "create",
    record: null,
    place: {
      asset: { id: "as-3", code: "AST-0304", name: "Capper 3" },
      location: { id: "l-1", code: null, name: "Line 3" },
      path: ["Riverside Plant", "Line 3"],
    },
    rows: [
      row({
        field: "title",
        base: null,
        now: null,
        proposed: { value: "Capper 3 torque drift", names: [] },
      }),
    ],
    urgency: {
      suggested: "high",
      options: [
        { urgency: "high", priority: 2, finish_by: later(60 * 24) },
        { urgency: "low", priority: 4, finish_by: later(60 * 24 * 14) },
      ],
      rescored: null,
    },
    seen: {},
    ...over,
  });
}

function queueRow(
  over: Partial<AgentProposalQueueRow> = {},
): AgentProposalQueueRow {
  return {
    id: "p-1",
    kind: "change",
    record: { id: "wo-1", code: "WO-1042", title: "Filler 2 seal leak" },
    place_name: null,
    fields: ["scheduled_day", "scheduled_shift_id"],
    agent: { id: "ag-1", name: "Plant Copilot" },
    created_at: ago(180),
    ...over,
  };
}

const loaded = (
  rows: AgentProposalQueueRow[],
  over: Partial<QueueState> = {},
): QueueState => ({ ...emptyQueue, rows, loadedAt: NOW, ...over });

const emptyInbox = (): Inbox => ({
  items: [],
  needsReview: 0,
  review: [],
  sent: [],
  discardOnly: false,
});

describe("Inbox row and badge (#572)", () => {
  it("adds `Agent proposals` after Conflicts and review with a neutral count", () => {
    const state = loaded([
      queueRow({ id: "p-1", created_at: ago(180) }),
      queueRow({ id: "p-2", created_at: ago(60) }),
      queueRow({ id: "p-3", created_at: ago(30) }),
      queueRow({ id: "p-4", created_at: ago(5) }),
    ]);
    const rows = waitingRows({
      held: ["Planner"],
      inbox: emptyInbox(),
      requests: null,
      agentProposals: proposalsWaiting(state),
      now: NOW,
    });
    assert.deepEqual(
      rows.map((r) => r.id),
      ["conflicts", "agent_proposals"],
    );
    const proposals = rows[1];
    assert.equal(proposals?.label, "Agent proposals");
    assert.equal(proposals?.sub, "4 waiting · oldest 3 h");
    assert.equal(proposals?.count, 4);
    assert.equal(proposals?.tone, "neutral");
    assert.equal(proposals?.icon, "source-agent");
  });

  it("reads `Nothing to review` with no count when empty", () => {
    const [r] = waitingRows({
      held: ["Requester"],
      inbox: emptyInbox(),
      requests: null,
      agentProposals: proposalsWaiting(loaded([])),
      now: NOW,
    });
    assert.equal(r?.sub, "Nothing to review");
    assert.equal(r?.count, 0);
  });

  it("hides the row on a 403 and before Hum has answered", () => {
    assert.equal(proposalsWaiting({ ...emptyQueue, hidden: true }), null);
    assert.equal(proposalsWaiting(emptyQueue), null);
    const rows = waitingRows({
      held: ["Requester"],
      inbox: emptyInbox(),
      requests: null,
      agentProposals: null,
      now: NOW,
    });
    assert.deepEqual(rows, []);
  });

  it("joins the neutral badge; crimson stays only for Needs review", () => {
    assert.deepEqual(
      inboxBadge({
        needsReview: 0,
        unread: 1,
        requestsWaiting: 2,
        agentProposals: 4,
      }),
      { count: 7, tone: "neutral" },
    );
    assert.deepEqual(
      inboxBadge({
        needsReview: 2,
        unread: 1,
        requestsWaiting: 0,
        agentProposals: 4,
      }),
      { count: 2, tone: "crimson" },
    );
    assert.equal(
      inboxBadge({
        needsReview: 0,
        unread: 0,
        requestsWaiting: 0,
        agentProposals: 0,
      }),
      null,
    );
  });

  it("drops a proposal I decided here from every count until Hum catches up", () => {
    const state = loaded([queueRow({ id: "p-1" }), queueRow({ id: "p-2" })], {
      held: { "p-1": NOW + 10_000 },
    });
    assert.deepEqual(
      shownQueue(state).map((r) => r.id),
      ["p-2"],
    );
    assert.equal(proposalsWaiting(state)?.count, 1);
    assert.deepEqual(
      heldAfterLoad({ "p-1": NOW - 1, "p-2": NOW + 5_000 }, NOW),
      { "p-2": NOW + 5_000 },
    );
  });
});

describe("the pushed list (#572)", () => {
  it("shows a change row: tag chip, title, what changes, agent and age", () => {
    const r = queueRowView(queueRow(), NOW);
    assert.equal(r.code, "WO-1042");
    assert.equal(r.title, "Filler 2 seal leak");
    assert.match(r.what, /^Scheduled/);
    assert.equal(r.meta, "Plant Copilot · 3 h");
    assert.deepEqual(r.target, {
      kind: "work_order",
      proposalId: "p-1",
      workOrderId: "wo-1",
      code: "WO-1042",
    });
    assert.match(r.label, /^WO-1042, Filler 2 seal leak, /);
  });

  it("speaks an integration's kind, as the row shows only its glyph (#1464)", () => {
    const agent = {
      id: "ag-2",
      name: "Line Watch",
      kind: "integration",
    } as const;
    const r = queueRowView(queueRow({ agent }), NOW);
    assert.equal(r.kind, "integration");
    assert.equal(r.meta, "Line Watch · 3 h");
    assert.match(r.label, /, Integration Line Watch · 3 h$/);
  });

  it("shows a create row with the neutral `New` chip and the place", () => {
    const r = queueRowView(
      queueRow({
        id: "p-2",
        kind: "create",
        record: null,
        place_name: "Capper 3",
        fields: ["title"],
      }),
      NOW,
    );
    assert.equal(r.code, null);
    assert.equal(r.title, "New work order · Capper 3");
    assert.deepEqual(r.target, { kind: "create", proposalId: "p-2" });
    assert.match(r.label, /^New, New work order · Capper 3/);
  });

  it("keeps a create preview in the Inbox's detail slot by its own id", () => {
    assert.equal(proposalOfItem(proposalItemId("p-2")), "p-2");
    assert.equal(proposalOfItem("n-17"), null);
    assert.equal(proposalOfItem(null), null);
  });
});

describe("queue store (#572)", () => {
  const api = (
    answers: Awaited<ReturnType<AgentProposalsApi["queue"]>>[],
  ): AgentProposalsApi & { calls: number } => {
    const fake = {
      calls: 0,
      queue: async () => {
        fake.calls++;
        const next = answers.shift();
        assert.ok(next, "no answer left");
        return next;
      },
    };
    return fake as unknown as AgentProposalsApi & { calls: number };
  };

  it("loads the list and asks once while a load is running", async () => {
    const fake = api([{ kind: "ok", value: { proposals: [queueRow()] } }]);
    const store = proposalQueue({ api: fake, siteId: "s-d02", now: () => NOW });
    await Promise.all([store.refresh(), store.refresh()]);
    assert.equal(fake.calls, 1);
    assert.equal(store.state().rows?.length, 1);
    assert.equal(store.state().loadedAt, NOW);
  });

  it("hides everything on `role_refused`", async () => {
    const store = proposalQueue({
      api: api([{ kind: "refused", error: { error: "role_refused" } }]),
      siteId: "s-d02",
    });
    await store.refresh();
    assert.equal(store.state().hidden, true);
    assert.equal(proposalsWaiting(store.state()), null);
  });

  it("keeps the list in hand and counts each failure for the Snackbar", async () => {
    const store = proposalQueue({
      api: api([
        { kind: "ok", value: { proposals: [queueRow()] } },
        { kind: "unreachable" },
        { kind: "unreachable" },
      ]),
      siteId: "s-d02",
    });
    await store.refresh();
    await store.refresh();
    await store.refresh();
    assert.equal(store.state().failed, true);
    assert.equal(store.state().failures, 2);
    assert.equal(store.state().rows?.length, 1);
  });

  it("holds a decided proposal, and lets it back on Undo", async () => {
    const store = proposalQueue({
      api: api([{ kind: "ok", value: { proposals: [queueRow()] } }]),
      siteId: "s-d02",
      now: () => NOW,
    });
    await store.refresh();
    store.decided("p-1", NOW + 10_000);
    assert.equal(proposalsWaiting(store.state())?.count, 0);
    store.undone("p-1");
    assert.equal(proposalsWaiting(store.state())?.count, 1);
  });
});

describe("the proposal block (#572)", () => {
  const input = { online: true, offlineSince: null, timeZone: TZ, now: NOW };

  it("heads with the agent and the meta line, time apart for mono", () => {
    const h = blockHeader(view(), TZ);
    assert.equal(h.agent, "Plant Copilot");
    assert.equal(h.time, "06:00");
    assert.equal(h.meta, "proposed 06:00 · acting as Planner at D02");
    assert.equal(h.revoked, null);
    assert.equal(h.keyOff, null);
  });

  it("keeps the buttons with a neutral note while the person it acts for has no access (#1008)", () => {
    const key_off = {
      person_name: "Lena Okafor",
      ended_at: "2026-12-10T15:00:00Z",
      many_keys: false,
    };
    const v = view({ agent: { ...agent, key_off } });
    assert.equal(
      blockHeader(v, TZ).keyOff,
      "Plant Copilot’s key is off because Lena Okafor’s access ended 10 Dec. This proposal came before, so it waits for you.",
    );
    assert.equal(
      blockHeader(
        view({
          agent: { ...agent, key_off: { ...key_off, many_keys: true } },
          may_decide: false,
        }),
        TZ,
      ).keyOff,
      "Plant Copilot’s keys are off because Lena Okafor’s access ended 10 Dec. This proposal came before.",
    );
    assert.equal(
      blockHeader(
        view({ agent: { ...agent, key_off, key_revoked_at: ago(30) } }),
        TZ,
      ).keyOff,
      null,
    );
    assert.deepEqual(blockFooter(v, input), { kind: "buttons" });
  });

  it("keeps the buttons with a neutral note when the key was revoked", () => {
    const v = view({ agent: { ...agent, key_revoked_at: ago(30) } });
    assert.match(
      blockHeader(v, TZ).revoked ?? "",
      /08:30.*so it waits for you\.$/,
    );
    assert.match(
      blockHeader({ ...v, may_decide: false }, TZ).revoked ?? "",
      /08:30\. This proposal came before\.$/,
    );
    assert.deepEqual(blockFooter(v, input), { kind: "buttons" });
  });

  it("shows the buttons only while the proposal waits for this person, online", () => {
    assert.deepEqual(blockFooter(view(), input), { kind: "buttons" });
  });

  it("puts the waits-for line where the buttons go without permission", () => {
    const f = blockFooter(view({ may_decide: false }), input);
    assert.equal(f.kind, "waits");
    assert.equal(
      f.kind === "waits" && f.line,
      "Only a Planner at D02 can confirm this. It waits for Priya Nair.",
    );
  });

  it("drops the buttons offline: a decision is never queued", () => {
    const f = blockFooter(view(), {
      ...input,
      online: false,
      offlineSince: NOW - 20 * 60_000,
    });
    assert.equal(f.kind, "offline");
    assert.match(
      f.kind === "offline" ? f.line : "",
      /^No connection since 08:40\./,
    );
  });

  it("reads the decided line, mine while my Undo runs, elsewhere after", () => {
    const decided = { by_name: "Lena Okafor", at: ago(1) };
    const mine = blockFooter(
      view({ state: "confirmed", decided, undo_until: later(0.1) }),
      input,
    );
    assert.deepEqual(mine, {
      kind: "decided",
      line: "Lena Okafor confirmed this at 08:59.",
      mine: true,
    });
    const elsewhere = blockFooter(
      view({ state: "rejected", decided, undo_until: null }),
      input,
    );
    assert.equal(elsewhere.kind === "decided" && elsewhere.mine, false);
    assert.match(
      elsewhere.kind === "decided" ? elsewhere.line : "",
      /rejected/,
    );
  });

  it("reads the closed line once the record is Closed", () => {
    const f = blockFooter(
      view({ closed_as: "closed", state: "closed" }),
      input,
    );
    assert.equal(f.kind, "closed");
    assert.match(f.kind === "closed" ? f.line : "", /^WO-1042 is Closed/);
  });

  it("asks Hum again a second after the Undo closes", () => {
    assert.equal(refreshAfterUndo(view({ undo_until: later(0.1) }), NOW), 7000);
    assert.equal(refreshAfterUndo(view(), NOW), null);
  });

  it("stacks each field: Now struck, then Proposed, in the record's words", () => {
    const [day, shift, hours] = rowViews(view());
    assert.equal(day?.now, "Wed 9 Dec");
    assert.equal(day?.proposed, "Thu 10 Dec");
    assert.equal(day?.base, null);
    assert.equal(day?.choice, null);
    assert.equal(shift?.proposed, "Day");
    assert.equal(hours?.proposed, "2.5 h");
    assert.equal(hours?.mono, true);
    assert.equal(day?.mono, false);
    assert.equal(valueText("priority", { value: 1, names: [] }), "Priority 1");
    assert.equal(valueText("crew_id", { value: null, names: [] }), "—");
  });

  it("collapses sources to one row, and says when none was given", () => {
    assert.equal(
      sourcesLine(view().sources),
      "3 sources · WO-1031, Line 3 PLC, …",
    );
    assert.equal(sourcesLine([]), null);
    // A program's words keep its name; a source shown by its code quotes none (#1475).
    const title_by = { agent_name: "Line Watch", kind: "integration" } as const;
    const by = (code: string | null) =>
      sourcesLine([
        { kind: "request", id: "r-1", code, title: "Bearing is hot", title_by },
      ]);
    assert.equal(
      by(null),
      "1 source · Bearing is hot · by Integration Line Watch",
    );
    assert.equal(by("WO-1031"), "1 source · WO-1031");
    assert.equal(noSources(view({ sources: [], cited: false })), true);
    // A source the reader can't read still counts as cited.
    assert.equal(noSources(view({ sources: [], cited: true })), false);
  });
});

describe("a stale proposal (#572)", () => {
  const stale = view({
    rows: [
      row({
        now: { value: "2026-12-11", names: [] },
        changed_since: { by_name: "Sam Kim", at: ago(140) },
      }),
      row({
        field: "scheduled_shift_id",
        base: { value: "sh-n", names: ["Night"] },
        now: { value: "sh-n", names: ["Night"] },
        proposed: { value: "sh-d", names: ["Day"] },
      }),
    ],
  });

  it("shows based-on, now and proposed, and offers a choice per changed field", () => {
    const [day, shift] = rowViews(stale);
    assert.equal(day?.base, "Wed 9 Dec");
    assert.equal(day?.now, "Fri 11 Dec");
    assert.equal(day?.changed, true);
    assert.deepEqual(day?.choice, {
      title: "For Scheduled keep:",
      now: "Fri 11 Dec (now)",
      proposed: "Thu 10 Dec (proposed)",
    });
    assert.equal(shift?.changed, false);
    assert.equal(shift?.choice, null);
    assert.match(staleNote(stale, TZ) ?? "", /Sam Kim .* 06:40.* 06:00/);
    assert.equal(staleNote(view(), TZ), null);
  });

  it("tells a field that already matches from one nobody touched", () => {
    const hours = (now: number) =>
      row({
        field: "estimated_hours",
        base: { value: 2, names: [] },
        now: { value: now, names: [] },
        proposed: { value: 3.5, names: [] },
      });
    const [day] = stale.rows as [AgentProposalRow];
    const [moved, matches, untouched] = rowViews(
      view({
        rows: [day, hours(3.5), hours(2)],
      }),
    );
    assert.equal(
      moved?.spoken,
      "Scheduled, now Fri 11 Dec, proposed Thu 10 Dec, Changed",
    );
    assert.equal(matches?.settled, "Already matches the proposal");
    assert.equal(matches?.choice, null);
    assert.equal(
      matches?.spoken,
      "Estimate, now 3.5 h, proposed 3.5 h, Already matches the proposal",
    );
    assert.equal(untouched?.settled, "Not changed since the proposal");
    assert.equal(
      untouched?.spoken,
      "Estimate, now 2 h, proposed 3.5 h, Not changed since the proposal",
    );
    const [plain] = rowViews(view());
    assert.equal(plain?.settled, null);
    assert.equal(
      plain?.spoken,
      "Scheduled, now Wed 9 Dec, proposed Thu 10 Dec",
    );
  });

  it("labels Confirm `Confirm with my choices` and sends only what was picked", () => {
    assert.equal(confirmLabel(stale), "Confirm with my choices");
    assert.equal(confirmLabel(view()), "Confirm");
    assert.deepEqual(
      confirmBody(stale, { ...noPick, choices: { scheduled_day: "now" } }),
      { seen: stale.seen, choices: { scheduled_day: "now" } },
    );
  });

  it("counts kept-as-now fields out of the confirmed toast", () => {
    const pick = { ...noPick, choices: { scheduled_day: "now" as const } };
    assert.equal(changeCount(stale, pick), 1);
    assert.equal(confirmedToast(stale, pick), "Confirmed 1 change to WO-1042");
    assert.equal(
      confirmedToast(view(), noPick),
      "Confirmed 3 changes to WO-1042",
    );
  });
});

describe("Edit (#572)", () => {
  const lists = {
    shifts: [],
    crews: [],
    people: [],
    subTypes: [],
    today: "2026-12-11",
  };

  it("gives each field its own control", () => {
    assert.equal(editControl("title"), "text");
    assert.equal(editControl("estimated_hours"), "hours");
    assert.equal(editControl("scheduled_day"), "day");
    assert.equal(editControl("priority"), "priority");
    assert.equal(editControl("assignee_ids"), "people");
  });

  it("lists workers, contractors and the proposed people to tick", () => {
    const row: AgentProposalRow = {
      ...(view().rows[0] as AgentProposalRow),
      field: "assignee_ids",
      proposed: { value: ["p-left"], names: ["Lee Park"] },
    };
    const people: SitePerson[] = [
      { id: "p-sam", name: "Sam Kim", roles: ["Technician"], active: true },
      { id: "g-rio", name: "Rio Cruz", roles: [], active: true, guest: true },
    ];
    assert.deepEqual(editOptions("people", { ...lists, people }, row), [
      { value: "p-sam", label: "Sam Kim" },
      { value: "g-rio", label: "Rio Cruz" },
      { value: "p-left", label: "Lee Park" },
    ]);
    const proposal = view({ rows: [row] });
    assert.deepEqual(editStart("people", row), ["p-left"]);
    const sent = (assignee_ids: string[]) =>
      changedEdits(proposal, editsOf(proposal, { assignee_ids }) ?? {});
    assert.deepEqual(sent(["p-left"]), {});
    assert.deepEqual(sent(["p-sam"]), { assignee_ids: ["p-sam"] });
  });

  it("starts at the agent's value and keeps it a choice off the list", () => {
    const shift = view().rows[1] as AgentProposalRow;
    assert.equal(editStart("shift", shift), "sh-d");
    const options = editOptions("shift", lists, shift);
    assert.deepEqual(options.at(0), { value: null, label: "—" });
    assert.deepEqual(options.at(-1), { value: "sh-d", label: "Day" });
    const days = editOptions("day", lists, view().rows[0] as AgentProposalRow);
    assert.ok(days.some((d) => d.value === "2026-12-09"));
    assert.equal(days.length, 30);
  });

  it("refuses a value Hum can't store, and sends back only changed values", () => {
    assert.equal(editedValue("hours", "abc"), undefined);
    assert.equal(editedValue("hours", "3,5"), 3.5);
    assert.deepEqual(
      ["1e2", "1.234", "0x10"].map((typed) => editedValue("hours", typed)),
      [undefined, undefined, undefined],
    );
    const titled = view({
      rows: [row({ field: "title", proposed: { value: "Seal", names: [] } })],
    });
    assert.equal(editsOf(titled, { title: "  " }), null);
    assert.equal(editsOf(view(), { estimated_hours: "-1" }), null);
    const edits = editsOf(view(), {
      estimated_hours: "3",
      scheduled_day: "2026-12-10",
    });
    assert.deepEqual(edits, {
      estimated_hours: 3,
      scheduled_day: "2026-12-10",
    });
    assert.deepEqual(changedEdits(view(), edits ?? {}), { estimated_hours: 3 });
    assert.deepEqual(confirmBody(view(), { ...noPick, edits: edits ?? {} }), {
      seen: view().seen,
      edits: { estimated_hours: 3 },
    });
  });

  it("shows the edited line once the value differs from the agent's", () => {
    const hours = view().rows[2] as AgentProposalRow;
    assert.equal(
      editingLine(view(), hours, 3),
      "Edited · Plant Copilot proposed 2.5 h",
    );
    assert.equal(editingLine(view(), hours, 2.5), null);
    const [kept] = rowViews(
      view({
        rows: [{ ...hours, outcome: "edited", saved: { value: 3, names: [] } }],
      }),
    );
    assert.equal(kept?.proposed, "3 h");
    assert.equal(kept?.edited, "Edited · Plant Copilot proposed 2.5 h");
  });

  it("counts the reject reason from 450 characters", () => {
    assert.equal(REJECT_COUNTER_FROM, 450);
  });
});

describe("create preview (#572)", () => {
  it("heads with the proposed title and the place path", () => {
    const v = createView();
    assert.equal(createTitle(v), "Capper 3 torque drift");
    assert.equal(placeLine(v), "Riverside Plant › Line 3 › Capper 3");
    assert.equal(
      createTitle(createView({ rows: [] })),
      "New work order · Capper 3",
    );
  });

  it("preselects no urgency; suggests one; priority set from it once picked", () => {
    const v = createView();
    assert.equal(
      suggestsLine(v),
      "Plant Copilot suggests High. A person always sets urgency.",
    );
    assert.equal(confirmLabel(v), "Confirm with my choices");
    assert.deepEqual(priorityRow(v, null, null, TZ), {
      value: "Set from urgency and criticality",
      line: null,
      changed: null,
    });
    assert.deepEqual(priorityRow(v, "high", null, TZ), {
      value: "Priority 2",
      line: "This is the priority saved.",
      changed: null,
    });
    assert.equal(urgencyOption(v, "low")?.priority, 4);
    assert.deepEqual(confirmBody(v, { ...noPick, urgency: "high" }), {
      seen: {},
      urgency: "high",
      priority: 2,
    });
  });

  it("marks a moved priority as Changed and says why", () => {
    const v = createView({
      urgency: {
        suggested: "high",
        options: [{ urgency: "high", priority: 1, finish_by: later(60) }],
        rescored: { asset_code: "AST-0304", at: ago(10) },
      },
    });
    const changed = priorityRow(v, "high", 2, TZ).changed ?? "";
    assert.match(changed, /2 to 1/);
    assert.match(changed, /AST-0304/);
    assert.match(changed, /08:50/);
    assert.equal(priorityRow(v, "high", 1, TZ).changed, null);
  });
});

describe("decisions and refusals (#572)", () => {
  it("passes on the decision and a create's new work order", () => {
    const decided = view({ state: "confirmed", undo_until: later(0.1) });
    assert.deepEqual(
      decisionOutcome({ kind: "ok", value: { proposal: decided } }),
      { kind: "done", view: decided, created: null },
    );
    const made = { id: "wo-63", code: "WO-1063" };
    const outcome = decisionOutcome({
      kind: "ok",
      value: { proposal: decided, work_order: made },
    });
    assert.deepEqual(outcome.kind === "done" && outcome.created, made);
  });

  it("shows another person's decision with the state Hum sent", () => {
    const decided = { by_name: "Lena Okafor", at: ago(2) };
    const outcome = decisionOutcome({
      kind: "refused",
      error: { error: "already_decided", state: "rejected", decided },
    });
    assert.deepEqual(outcome, { kind: "decided", state: "rejected", decided });
    const shown = withDecision(
      view({ undo_until: later(1) }),
      "rejected",
      decided,
    );
    assert.equal(shown.undo_until, null);
    assert.equal(
      blockFooter(shown, {
        online: true,
        offlineSince: null,
        timeZone: TZ,
        now: NOW,
      }).kind,
      "decided",
    );
  });

  it("shows a moved record again for the person to choose", () => {
    const moved = view({ seen: { scheduled_day: 4 } });
    assert.deepEqual(
      decisionOutcome({
        kind: "refused",
        error: { error: "proposal_changed", proposal: moved },
      }),
      { kind: "changed", view: moved },
    );
  });

  it("says why the work order's own rules refused, and keeps the proposal", () => {
    for (const [error, line] of [
      [
        "work_order_lead_twice",
        "The lead was also picked as another technician.",
      ],
      ["work_order_person_invalid", null],
    ] as const) {
      const outcome = decisionOutcome({ kind: "refused", error: { error } });
      assert.equal(outcome.kind, "refused", error);
      if (line) assert.deepEqual(outcome, { kind: "refused", line });
    }
  });

  it("closes the proposal on a locked record, and reloads on any other refusal", () => {
    const closed = view({ closed_as: "cancelled", state: "closed" });
    const outcome = decisionOutcome({
      kind: "refused",
      error: { error: "work_order_locked", proposal: closed },
    });
    assert.equal(outcome.kind, "closed");
    assert.match(outcome.kind === "closed" ? outcome.line : "", /Cancelled/);
    assert.deepEqual(
      decisionOutcome({ kind: "refused", error: { error: "undo_too_late" } }),
      { kind: "reload" },
    );
    assert.deepEqual(decisionOutcome({ kind: "unreachable" }), {
      kind: "failed",
    });
  });
});

describe("provenance on the record (#572)", () => {
  const field = (over: Partial<WorkOrderAgentField>): WorkOrderAgentField => ({
    field: "scheduled_day",
    proposal_id: "p-1",
    agent_name: "Plant Copilot",
    by_name: "Priya Nair",
    edited: false,
    proposed: { value: "2026-12-10", names: [] },
    ...over,
  });

  it("reads confirmed or edited by, once per fact", () => {
    assert.equal(
      provenanceLine(field({})),
      "Proposed by Plant Copilot · confirmed by Priya Nair",
    );
    assert.equal(
      provenanceLine(field({ edited: true })),
      "Proposed by Plant Copilot · edited by Priya Nair",
    );
    assert.deepEqual(
      provenanceByFact([
        field({}),
        field({ field: "scheduled_shift_id" }),
        field({ field: "estimated_hours", edited: true }),
      ]),
      {
        day: ["Proposed by Plant Copilot · confirmed by Priya Nair"],
        duration: ["Proposed by Plant Copilot · edited by Priya Nair"],
      },
    );
  });
});

describe("API client (#572)", () => {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const answer = (status: number, body: unknown) => ({
    fetch: async (url: string, init: RequestInit) => {
      calls.push({
        url,
        method: init.method ?? "GET",
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    },
  });

  it("reads the queue and posts each decision on its own route", async () => {
    calls.length = 0;
    const queue = { proposals: [queueRow()] };
    assert.deepEqual(
      await agentProposalsApi(SERVER, "t-1", answer(200, queue)).queue("s-d02"),
      { kind: "ok", value: queue },
    );
    const decided = { proposal: view({ state: "rejected" }) };
    const api = agentProposalsApi(SERVER, "t-1", answer(200, decided));
    await api.reject("p-1", "Seal kit is not in stock.");
    await api.confirm("p-1", { seen: { scheduled_day: 3 } });
    await api.undo("p-1");
    assert.deepEqual(
      calls.map((c) => [c.method, new URL(c.url).pathname, c.body]),
      [
        ["GET", "/api/sites/s-d02/agent-proposals", null],
        [
          "POST",
          "/api/agent-proposals/p-1/reject",
          { reason: "Seal kit is not in stock." },
        ],
        [
          "POST",
          "/api/agent-proposals/p-1/confirm",
          { seen: { scheduled_day: 3 } },
        ],
        ["POST", "/api/agent-proposals/p-1/undo", {}],
      ],
    );
  });

  it("reads a refusal as Hum sent it", async () => {
    const decided = { by_name: "Lena Okafor", at: ago(1) };
    const refused = await agentProposalsApi(
      SERVER,
      "t-1",
      answer(409, { error: "already_decided", state: "confirmed", decided }),
    ).confirm("p-1", { seen: {} });
    assert.deepEqual(refused, {
      kind: "refused",
      error: { error: "already_decided", state: "confirmed", decided },
    });
  });
});

describe("words (#572)", () => {
  const texts = Object.entries(mobile)
    .filter(([key]) => key.startsWith("mobile.agent-proposals."))
    .flatMap(([, value]) =>
      typeof value === "string" ? [value] : Object.values(value),
    );

  it("uses the glossary's words", () => {
    assert.ok(texts.length > 40);
    assertNoBannedTerms(texts);
  });

  it("leaves out what this slice doesn't ship", () => {
    for (const text of texts)
      assert.doesNotMatch(
        text,
        /read-only|send back|audit trail|last change|recent|grant|MCP|revoked \d/i,
      );
  });

  it("never queues a decision: no screen or module reaches the phone's outbox", () => {
    const dir = new URL("../src/agent-proposals/", import.meta.url);
    for (const file of readdirSync(dir)) {
      const source = readFileSync(new URL(file, dir), "utf8");
      assert.doesNotMatch(source, /outbox|enqueue|pendingWrite/i, file);
    }
  });
});
