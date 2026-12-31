import { t } from "@hum/i18n/mobile";
import { t as partText } from "@hum/i18n/session";
import * as session from "@hum/session";
import * as tokens from "@hum/tokens";
import * as proposalCopy from "../src/agent-proposals/copy.ts";
import * as proposalModel from "../src/agent-proposals/model.ts";
import * as proposalPhone from "../src/agent-proposals/phone.ts";
import { timeText } from "../src/audit/model.ts";
import * as inboxCopies from "../src/inbox/copy.ts";
import * as inboxModel from "../src/inbox/model.ts";
import * as inboxNotifications from "../src/inbox/notifications.ts";
import * as closeOutModel from "../src/work-orders/close-out-model.ts";
import { device, press } from "./inbox-screen.ts";
import { h } from "./render-bar.ts";

// The Inbox of #1352 as its screens meet it: invented records, people and
// changes, and stand-ins for what lies outside the Inbox.

export const ZONE = "America/Chicago";
export const NOW = Date.parse("2026-12-02T20:30:00.000Z");
export const copy = inboxCopies.inboxCopy;

export const pump = {
  table: "asset",
  id: "a1",
  code: "AST-0304",
  name: "Main pump",
};

const conflict = (
  over: Partial<session.ConflictDetail> = {},
): session.ConflictDetail =>
  ({
    id: "c1",
    site_id: "s1",
    table_name: "asset",
    record_id: "a1",
    field: "name",
    status: "open",
    version: 1,
    detail: true,
    base_value: "Pump",
    server_value: "Main pump east",
    client_value: "Main pump west",
    base_field_version: 1,
    server_field_version: 3,
    server_updated_by: "p2",
    client_person_id: "p1",
    client_device_id: "d1",
    client_name: "Marta Reyes",
    client_device: "phone",
    client_made_at: "2026-12-02T19:12:00.000Z",
    client_made_offline: true,
    client_received_at: "2026-12-02T19:40:00.000Z",
    created_at: "2026-12-02T19:40:00.000Z",
    server_steps: [
      {
        value: "Main pump east",
        at: "2026-12-02T19:20:00.000Z",
        made_at: "2026-12-02T19:20:00.000Z",
        name: "Ola Berg",
        device: "web",
      },
    ],
    resolution: null,
    resolved_value: null,
    resolved_by: null,
    resolved_name: null,
    resolved_device: null,
    resolved_at: null,
    resolved_change_id: null,
    ...over,
  }) as unknown as session.ConflictDetail;

export const clash = (
  over: Partial<session.ConflictDetail> = {},
  choice: inboxModel.Choice | null = null,
) => {
  const c = conflict(over);
  return {
    kind: "clash" as const,
    id: c.id,
    conflict: c,
    record: pump,
    now: { value: c.server_value, version: 3 },
    choice,
  };
};

export const choice = (
  over: Partial<inboxModel.Choice> = {},
): inboxModel.Choice => ({
  change_id: "ch1",
  conflict_id: "c1",
  keep: "device",
  value: undefined,
  state: "queued",
  made_at: new Date(NOW - 2000).toISOString(),
  ...over,
});

export const refusal = (over: object = {}, change: object = {}) =>
  ({
    reason: "role_refused",
    refused_at: "2026-12-02T19:45:00.000Z",
    change: {
      change_id: "r1",
      table: "asset",
      record_id: "a1",
      op: "update",
      fields: { name: "Main pump, north side" },
      made_at: "2026-12-02T19:10:00.000Z",
      made_offline: true,
      ...change,
    },
    ...over,
  }) as unknown as Extract<
    inboxModel.InboxItem,
    { kind: "not_applied" }
  >["refusal"];

export const notApplied = (over: object = {}, change: object = {}) =>
  ({
    kind: "not_applied",
    id: "r1",
    refusal: refusal(over, change),
    record: pump,
  }) as inboxModel.InboxItem;

export const settledFirst = () =>
  ({
    kind: "settled_first",
    id: "f1",
    attempt: refusal(
      { reason: "conflict_settled" },
      {
        table: "sync_conflict",
        op: "command",
        record_id: "c1",
        fields: { kind: "settle", keep: "device", seen: 3 },
      },
    ),
    conflict: conflict({
      status: "resolved",
      resolution: "server",
      resolved_value: "Main pump east",
      resolved_by: "p2",
      resolved_name: "Ola Berg",
      resolved_device: "web",
      resolved_at: "2026-12-02T20:00:00.000Z",
      resolved_change_id: "x9",
    } as Partial<session.ConflictDetail>),
    record: pump,
  }) as inboxModel.InboxItem;

const lateEntry = (over: object = {}) =>
  ({
    id: "l1",
    site_id: "s1",
    table_name: "work_order",
    record_id: "w1",
    route: "review_queue",
    status: "open",
    version: 1,
    detail: true,
    late_reason: "closed",
    late_at: "2026-12-02T18:00:00.000Z",
    late_was: { title: "Replace the belt" },
    op: "update",
    fields: { title: "Replace the belt and pulley" },
    change_id: "late-1",
    client_person_id: "p1",
    client_name: "Marta Reyes",
    client_device: "phone",
    client_made_at: "2026-12-02T17:30:00.000Z",
    client_made_offline: true,
    client_received_at: "2026-12-02T18:20:00.000Z",
    resolution: null,
    resolved_by: null,
    resolved_name: null,
    resolved_at: null,
    reject_reason: null,
    pending: false,
    ...over,
  }) as unknown as session.ReviewDetail;

export const late = (
  over: object = {},
  item: Partial<inboxModel.LateItem> = {},
): inboxModel.LateItem => ({
  id: "l1",
  entry: lateEntry(over),
  record: {
    table: "work_order",
    id: "w1",
    code: "WO-0088",
    name: "Replace the belt",
  },
  now: { state: "closed", version: 4, fields: { title: "Replace the belt" } },
  decision: null,
  ...item,
});

export const decision = (
  over: Partial<inboxModel.Decision> = {},
): inboxModel.Decision => ({
  change_id: "d1",
  review_id: "l1",
  kind: "accept",
  reason: null,
  state: "queued",
  made_at: new Date(NOW - 2000).toISOString(),
  ...over,
});

export const emptyInbox: inboxModel.Inbox = {
  documentNotes: [],
  items: [],
  needsReview: 0,
  review: [],
  sent: [],
  discardOnly: false,
} as inboxModel.Inbox;

/** What the Inbox's files import that the tests have no phone for. */
export const phone = {
  ...session,
  ...tokens,
  ...inboxModel,
  ...inboxCopies,
  ...inboxNotifications,
  componentEntered: closeOutModel.componentEntered,
  ...proposalModel,
  ...proposalPhone,
  ...proposalCopy,
  ...device,
  copy,
  t,
  partText,
  timeText,
  newDeviceId: () => "new-1",
  useDelayed: (on: boolean) => on,
  // What another part of the app draws: its name and what it was given.
  MovePicker: () => h("View", {}),
  RequestSheet: () => h("View", {}),
  RequestsSection: () => h("View", {}),
  requestItemId: (id: string) => id,
  RequestProposals: () => h("View", {}),
  PushIn: ({ children }: { children: unknown }) => children,
  offlineNoteCopy: {
    editRetry: t("mobile.documents.offlineNoteEditRetry"),
    discard: t("mobile.documents.offlineNoteDiscard"),
  },
  discardOfflineDocumentNote: async () => {},
  replaceRefusedDocumentNote: async () => {},
  Alert: { alert: press },
  // The link sheet and what it needs (#1701).
  words: session.findingWords,
  largeTextScale: 1.6,
  useLeaveForm: () => (leave: () => void) => leave(),
  afterKeyboard: (_: boolean, then: (wasUp: boolean) => void) => then(false),
};
export const files = [
  "auth/ui.tsx",
  "asset-types/ui.tsx",
  "shell/SiteSheet.tsx",
  "locations/LocationRow.tsx",
  "inbox/ItemButton.tsx",
  "inbox/InboxTab.tsx",
  "work-orders/FindingSheet.tsx",
];
