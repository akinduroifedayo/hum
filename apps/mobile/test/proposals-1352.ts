import type {
  AgentProposalQueueRow,
  AgentProposalRow,
  AgentProposalView,
} from "@hum/session";
import { humTheme, phoneType } from "@hum/tokens";
import { emptyQueue } from "../src/agent-proposals/model.ts";
import { agentRow } from "../src/agents/copy.ts";
import { programIcon } from "../src/agents/model.ts";
import * as states from "../src/shell/states-model.ts";
import { correctsWork } from "../src/work-orders/approval.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { files as inboxFiles, NOW, phone, ZONE } from "./inbox-1352.ts";
import { button, press, slot, tap } from "./inbox-screen.ts";
import { asShipped, type Drawn, h, mount } from "./render-bar.ts";

// Agent proposals as the phone's screens meet them: an invented agent, work
// order and sources.

const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

export const agent: AgentProposalView["agent"] = {
  id: "ag-1",
  name: "Plant Copilot",
  acting_role: "Planner",
  acting_company: false,
  site_code: "D02",
  key_ending: "7F2A",
  key_revoked_at: null,
};

const fieldRow = (over: Partial<AgentProposalRow> = {}): AgentProposalRow => ({
  field: "scheduled_day",
  base: { value: "2026-12-09", names: [] },
  now: { value: "2026-12-09", names: [] },
  proposed: { value: "2026-12-10", names: [] },
  changed_since: null,
  saved: null,
  outcome: null,
  ...over,
});
const hours = fieldRow({
  field: "estimated_hours",
  base: { value: 2, names: [] },
  now: { value: 2, names: [] },
  proposed: { value: 2.5, names: [] },
});

/** A change to a scheduled work order that this person may decide. */
export const change = (
  over: Partial<AgentProposalView> = {},
): AgentProposalView => ({
  id: "p-1",
  kind: "change",
  site_id: "s-1",
  agent,
  record: {
    id: "wo-1",
    code: "WO-1042",
    title: "Filler 2 seal leak",
    status: "scheduled",
  },
  place: null,
  rows: [fieldRow(), hours],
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
  seen: { scheduled_day: 3, estimated_hours: 2 },
  urgency: null,
  ...over,
});

/** The day moved after the agent proposed. */
export const stale = (over: Partial<AgentProposalView> = {}) =>
  change({
    rows: [
      fieldRow({
        now: { value: "2026-12-11", names: [] },
        changed_since: { by_name: "Lena Okafor", at: ago(30) },
      }),
      hours,
    ],
    ...over,
  });

/** A new work order, which needs an urgency first. */
export const create = (
  over: Partial<AgentProposalView> = {},
): AgentProposalView =>
  change({
    id: "p-2",
    kind: "create",
    record: null,
    place: {
      asset: { id: "as-3", code: "AST-0304", name: "Capper 3" },
      location: { id: "l-1", code: null, name: "Line 3" },
      path: ["Riverside Plant", "Line 3"],
    },
    rows: [
      fieldRow({
        field: "title",
        base: null,
        now: null,
        proposed: { value: "Capper 3 torque drift", names: [] },
      }),
    ],
    urgency: {
      suggested: "high",
      options: [
        { urgency: "high", priority: 2, finish_by: ago(-60 * 24) },
        { urgency: "low", priority: 4, finish_by: ago(-60 * 24 * 14) },
      ],
      rescored: null,
    },
    seen: {},
    ...over,
  });

export const queueRow = (
  over: Partial<AgentProposalQueueRow> = {},
): AgentProposalQueueRow => ({
  id: "p-1",
  kind: "change",
  record: { id: "wo-1", code: "WO-1042", title: "Filler 2 seal leak" },
  place_name: null,
  fields: ["scheduled_day", "estimated_hours"],
  agent: { id: "ag-1", name: "Plant Copilot" },
  created_at: ago(180),
  ...over,
});

export const queue = (
  rows: AgentProposalQueueRow[] | null,
  over: Record<string, unknown> = {},
) => ({
  state: { ...emptyQueue, rows, loadedAt: rows ? NOW : null, ...over },
  waitedPastDelay: true,
  online: true,
  refresh: press,
});

export const lists = {
  shifts: [],
  crews: [],
  people: [],
  subTypes: [],
  today: "2026-12-02",
};

export const block = {
  timeZone: ZONE,
  online: true,
  offlineSince: null,
  busy: false,
  lists,
  problem: null,
  onConfirm: press,
  onReject: press,
};

export const stands = {
  ...phone,
  ...states,
  agentRow,
  correctsWork,
  programIcon,
  WordsBy: asShipped,
  words: workOrderCopy,
  useBack: press,
  typePage: { cancel: "Cancel" },
  fieldForm: { close: "Close" },
  Modal: slot({ width: 390, height: 800 }),
  KeyboardAvoidingView: slot(),
  KeyboardRoom: slot(),
  SafeAreaProvider: slot({ flex: 1 }),
  SafeAreaView: slot(),
  SkeletonBars: function SkeletonBars() {
    return h("View", {});
  },
};
export const files = [
  ...inboxFiles,
  "shell/states.tsx",
  "agents/ui.tsx",
  "agents/WordsBy.tsx",
  "work-orders/step-blocks.tsx",
  "work-orders/WorkOrdersScreen.tsx",
  "work-orders/HoldSection.tsx",
  "work-orders/blocks.tsx",
  "work-orders/StatusChip.tsx",
  "comments/Thread.tsx",
  "agent-proposals/RejectSheet.tsx",
  "agent-proposals/ProposalsList.tsx",
  "agent-proposals/WorkOrderProposals.tsx",
  "agent-proposals/CreatePreview.tsx",
  "agent-proposals/ProposalBlock.tsx",
  "agent-proposals/CommentEdit.tsx",
  "agent-proposals/MoveEdit.tsx",
];

/** The lost choices a record's page keeps, on a list a test holds itself. */
export function withLost<T extends object>(state: T) {
  const held = Object.assign(state, {
    lost: [] as unknown[],
    setLost: (update: (lost: unknown[]) => unknown[]) => {
      held.lost = update(held.lost);
    },
  });
  return held;
}

/**
 * A page of proposals that a person can leave, on a phone whose Hum answers
 * as `api` does. `said` is what the phone told them, in order.
 */
export function proposalPage(
  file: string,
  name: string,
  api: Record<string, unknown>,
  props: Record<string, unknown>,
  platform: "ios" | "android" = "ios",
  width = 390,
) {
  const colors = humTheme.light;
  const told: { text: string; action?: { onPress: () => void } }[] = [];
  const calls: string[] = [];
  const proposals = {
    api,
    online: true,
    offlineSince: null,
    sync: () => calls.push("sync"),
    decided: () => calls.push("decided"),
    undone: () => calls.push("undone"),
  };
  const mounted = mount(
    {
      platform,
      fontScale: 1,
      width,
      sync: { kind: "synced", ago: "just-now" },
      mayBeEmpty: true,
    },
    file,
    name,
    {
      ...stands,
      useShell: () => ({
        platform,
        scheme: "light",
        fontScale: 1,
        motion: { pressScale: 0.97 },
        colors,
        type: phoneType[platform],
      }),
    },
    files,
  );
  const given = {
    proposals,
    timeZone: ZONE,
    lists,
    toast: (toast: (typeof told)[number] | null) => {
      if (toast) told.push(toast);
    },
    ...props,
  };
  const page = {
    told,
    calls,
    show: () => mounted.show(() => ({ ...given, ...props })).at(-1) as Drawn,
    /** Lets an answer from Hum arrive. */
    settle: () => new Promise((done) => setImmediate(done)),
    press: (label: string) => tap(button(page.show(), label)),
    leave: () => mounted.unmount(),
  };
  return page;
}
