import * as session from "@hum/session";
import { inboxCopy } from "../src/inbox/copy.ts";
import * as inboxModel from "../src/inbox/model.ts";
import * as closeOutDraft from "../src/work-orders/close-out-draft-model.ts";
import { dayChoices } from "../src/work-orders/model.ts";
import { edits, NEW, nothing, tap, type } from "./form-cases-1363.ts";
import type { FormCase, Screen } from "./form-exits-1363.ts";
import {
  clash,
  emptyInbox,
  late,
  notApplied,
  phone,
  ZONE,
} from "./inbox-1352.ts";
import { reasonProps, sheetProps } from "./phone-fields-1360-draw.ts";
import { heard } from "./phone-requests-1358-draw.ts";
import { request, suggested } from "./phone-requests-1358-samples.ts";
import {
  order as orderOf,
  planner,
  weekOf,
} from "./phone-week-1359-samples.ts";
import { h } from "./render-bar.ts";

// The work order, downtime and Inbox forms of #1363, in the pages that hold
// them, with invented records.

const order = {
  ...orderOf("wo-1", {
    code: "WO-1042",
    title: "Oil the chain",
    status: "planned",
    crew_id: null,
    scheduled_day: null,
    scheduled_shift_id: null,
    readiness: [],
  } as unknown as Parameters<typeof orderOf>[1]),
  sync: "synced",
  changes: [],
};
/** Presses the first button that starts with each of `words`. */
export const press =
  (...words: string[]) =>
  async (screen: Screen) => {
    for (const word of words) {
      const said = heard(screen.drawn()).find((s) => s.startsWith(`[${word}`));
      await screen.tap(said?.slice(1, said.lastIndexOf("]")) ?? word);
    }
  };
const kept = () => ({ ok: true });
/** A site's work as its pages take it. */
export const jobs = {
  orders: [order],
  assets: [],
  assetTypes: [],
  places: [{ id: "l-1", name: "Packing hall", code: "L-1", path: "" }],
  subTypes: [],
  siteName: "Dallas Plant 02",
  timeZone: "UTC",
  personId: "p-1",
  personName: "Ana Ruiz",
  roles: ["Planner"],
  may: () => true,
  prioritySetting: session.defaultPrioritySetting,
  schedule: {
    shifts: [],
    crews: [],
    people: [
      { id: "p-2", name: "Luis Ortega", roles: ["Technician"], active: true },
    ],
  },
  inviteGuest: { today: "2026-12-15", invite: nothing, share: nothing },
  holds: [],
  holdReasons: [],
  timeCategories: [],
  timeSheetOf: () => session.timeSheet([], [], "2026-12-15T15:00:00Z"),
  otherCost: { currency: "USD", categories: [], add: nothing },
  downtime: {},
  today: null,
  audit: null,
  closeOut: sheetProps([]).closeOut,
  revision: 1,
  eventsOf: () => [],
  review: () => null,
  late: () => null,
  readiness: kept,
  move: kept,
  plan: kept,
  edit: kept,
  create: kept,
  overridePriority: kept,
};
/** Stands in for the card that asks a lead to confirm a finished job. */
const CloseOutBlock = ({
  onConfirmFor,
}: {
  onConfirmFor: (who: unknown) => void;
}) =>
  h("Press", {
    label: "Confirm for Ana",
    onPress: () => onConfirmFor(reasonProps([]).who),
  });
/** The work order's own page, which holds the screens drawn over it. */
export const page = (start: FormCase["start"], record: object = order) =>
  ({
    file: "work-orders/WorkOrdersScreen.tsx",
    name: "WorkOrderPage",
    // Its files share these names with others it draws.
    names: {
      dayChoices,
      CloseOutBlock,
      closeOutViewFor: () => sheetProps([]),
      StatusLine: () => null,
      ServiceBookings: () => null,
    },
    props: (onClose: () => void) => ({
      data: jobs,
      read: sheetProps([]).read,
      order: record,
      ask: null,
      over: null,
      pmVersion: null,
      openHold: false,
      initialStep: null,
      toPickList: false,
      onOpen: nothing,
      onClose,
      onMessage: nothing,
      onSettle: nothing,
    }),
    start,
  }) as const;
const elsewhere = {
  order: { ...order, title: "Oil both chains", priority: 1, lead_id: "p-2" },
};

/** Close out's own sheet, which slides away unless `mayClose` says no. */
const DetentSheet = ({
  ref,
  mayClose,
  onClose,
  children,
}: {
  ref: { current: unknown };
  mayClose?: () => boolean;
  onClose: () => void;
  children: unknown;
}) => {
  const dismiss = (then?: () => void) => {
    if (!(mayClose?.() ?? true)) return;
    onClose();
    then?.();
  };
  ref.current = { dismiss };
  return h("View", {
    testID: "window",
    onRequestClose: () => dismiss(),
    children,
  });
};
export const closeOut = {
  file: "work-orders/CloseOutSheet.tsx",
  name: "CloseOutSheet",
  names: {
    ...closeOutDraft,
    DetentSheet,
    SheetFirstField: ({ children }: { children: unknown }) => children,
    Attachments: () => null,
    CompleteBar: () => null,
  },
  props: (onClose: () => void) => ({ ...sheetProps([]), onClose }),
} as const;
const proposal = {
  file: "work-orders/CloseOutSheet.tsx",
  name: "CloseOutAiProposal",
  names: closeOutDraft,
  props: () => ({
    closeOut: sheetProps([]).closeOut,
    read: sheetProps([]).read,
    order,
    draft: {
      state: "ready",
      failed_reason: null,
      version: 1,
      source_digest: "d-1",
      transcript: "Order a new belt",
      proposal: {
        problem: { key: "other", text: "Belt slips" },
        cause: null,
        remedy: null,
        parts_used: [{ name: "Belt", quantity: 1 }],
        follow_up: { title: "Order a belt" },
      },
    },
    values: null,
    source: { durationMs: null },
    siteName: "Dallas Plant 02",
    timeZone: "UTC",
    online: true,
    mayDecide: true,
    mayKeepFollowUp: true,
    onDraftChanged: nothing,
  }),
} as const;

const interval = {
  id: "dt-1",
  asset_id: "a-1",
  work_order_id: "wo-1",
  stopped_at: "2026-12-14T10:00:00Z",
  restarted_at: "2026-12-14T11:00:00Z",
  version: 1,
};
const downtime = (stopped: object | null) =>
  ({
    file: "assets/DowntimePanel.tsx",
    name: "AssetDowntimePanel",
    props: () => ({
      asset: { id: "a-1", name: "Rinse pump" },
      interval: stopped,
      timeZone: "UTC",
      orderId: "wo-1",
      mayRecord: true,
      mayCorrect: true,
      actions: { record: nothing, change: nothing },
    }),
  }) as const;

const inbox = (over: object, openId: string | null) =>
  ({
    file: "../test/inbox-page-probe.tsx",
    name: "InboxPage",
    cancel: "Back to Inbox",
    names: {
      ...inboxModel,
      copy: inboxCopy,
      PushIn: phone.PushIn,
      FieldWithButton: phone.PushIn,
      requestItemId: phone.requestItemId,
      RequestPhotos: () => null,
      PinnedBarScope: ({
        bar,
        children,
      }: {
        bar: unknown;
        children: (clearance: number | null) => unknown;
      }) => [children(null), bar],
      offlineNoteCopy: phone.offlineNoteCopy,
    },
    props: (onClose: () => void) => ({
      inbox: { ...emptyInbox, ...over },
      openId,
      onOpen: nothing,
      deviceId: "d1",
      timeZone: ZONE,
      locationTree: { nodes: new Map() },
      siteName: "North site",
      nameOf: nothing,
      actions: { decide: nothing, settle: nothing, resend: nothing },
      held: [],
      list: "conflicts",
      onList: nothing,
      onTarget: nothing,
      onClose,
    }),
  }) as const;
const note = {
  noteId: "n-1",
  note: "Page 4 is wrong",
  versionNumber: 2,
  refusal: { error: "forbidden", reason: "You can’t add notes here.", at: "" },
};

/**
 * A close-out Hum refused for its failed component (#1725), open in the
 * Inbox. `job.completes` is what sending it again does now, null once it
 * can't go; `job.onSend` runs as a send looks at the job again.
 */
export const refusedComponent = (
  job: { completes: boolean | null; onSend?: () => void } = {
    completes: true,
  },
  did: unknown[][] = [],
): FormCase => {
  const form = inbox(
    {
      items: [
        notApplied(
          { reason: "invalid", detail: "work_order_closeout_entry_invalid" },
          {
            table: "work_order_closeout",
            record_id: "5a1e0000-0000-4000-8000-000000001725",
            site_id: "5a1e0000-0000-4000-8000-000000000001",
            op: "create",
            fields: {
              component: {
                kind: "asset",
                asset_id: "5a1e0000-0000-4000-8000-0000000000a2",
                text: "Seal jaw",
              },
              note: "Seal split along the jaw.",
            },
          },
        ),
      ],
    },
    "r1",
  );
  const heater = {
    kind: "asset",
    asset_id: "5a1e0000-0000-4000-8000-0000000000a4",
    text: "Jaw heater",
  };
  return {
    ...form,
    props: (onClose) => ({
      ...form.props(onClose),
      onOpen: (id: string | null) => did.push(["open", id]),
      actions: {
        discard: () => did.push(["discard"]),
        openRecord: nothing,
        componentCorrection: () =>
          job.completes === null
            ? null
            : {
                options: [
                  {
                    key: "asset:5a1e0000-0000-4000-8000-0000000000a4",
                    name: "Jaw heater",
                    value: heater,
                  },
                ],
                intro: "",
                known: {},
                completes: job.completes,
              },
        correctComponent: (
          _: unknown,
          component: { text: string } | null,
          agreed: { completes: boolean },
        ) => {
          job.onSend?.();
          if (job.completes !== agreed.completes) return { moved: true };
          did.push(["sent", component?.text ?? null, agreed.completes]);
          return null;
        },
      },
    }),
    start: tap("Correct and resend"),
    change: tap("Leave out"),
    body: NEW,
  };
};

export const workForms: Record<string, FormCase> = {
  "Cancel a work order": {
    ...page(press("Change status", "Cancel work order")),
    field: "Why is this work order cancelled?",
    cancel: "Keep work order",
    change: type("Why is this work order cancelled?", "Raised twice"),
    body: NEW,
    elsewhere,
  },
  "Change a work order's priority": {
    ...page(tap("Priority 3")),
    field: "Reason",
    cancel: "Keep Priority",
    change: tap("1"),
    body: edits("WO-1042"),
    elsewhere,
  },
  "Say why a priority changes": {
    ...page(tap("Priority 3")),
    field: "Reason",
    cancel: "Keep Priority",
    change: type("Reason", "Line is down"),
    body: edits("WO-1042"),
  },
  "Plan a work order": {
    ...page(tap("Lead, No lead yet")),
    field: "Or type a day (YYYY-MM-DD)",
    cancel: "Keep as it was",
    change: type("Or type a day (YYYY-MM-DD)", "2026-12-16"),
    body: edits("WO-1042"),
    elsewhere,
  },
  "Invite a guest to a work order": {
    ...page(tap("Lead, No lead yet", "+ Invite a contractor as a guest")),
    field: "Or type a day (YYYY-MM-DD)",
    cancel: "Keep as it was",
    change: type("Name", "Grace Mensah"),
    body: edits("WO-1042"),
  },
  "Choose a work order's checks": {
    ...page(tap("Choose checks")),
    field: "Parts kitted",
    change: tap("Parts kitted"),
    body: edits("WO-1042"),
  },
  "Edit a work order": {
    file: "work-orders/WorkOrdersScreen.tsx",
    name: "WorkOrderForm",
    names: { draftOf: session.draftOf },
    props: (onCancel) => ({ data: jobs, order, onCancel, onSaved: nothing }),
    change: type("Title", "Oil both chains"),
    body: edits("WO-1042"),
    elsewhere,
  },
  "New work order": {
    file: "work-orders/WorkOrdersScreen.tsx",
    name: "WorkOrderForm",
    names: { draftOf: session.draftOf },
    props: (onCancel) => ({
      data: jobs,
      order: null,
      onCancel,
      onSaved: nothing,
    }),
    change: type("Title", "Oil the chain"),
    body: NEW,
  },
  "Skip a checkpoint": {
    file: "work-orders/RouteRun.tsx",
    name: "SkipCheckpointSheet",
    props: (onClose) => ({ asset: "Pump 1", onSkip: nothing, onClose }),
    change: type("Reason", "Guard locked"),
    body: NEW,
  },
  "Say a failed step needs no action": {
    file: "work-orders/FindingSheet.tsx",
    name: "FindingSheet",
    props: (onClose) => ({
      kind: "no_action",
      number: 4,
      work: [],
      onSave: nothing,
      onClose,
    }),
    names: { words: session.findingWords },
    change: type("Why no action is needed", "Guard was off for the check"),
    body: NEW,
  },
  "Confirm a close-out for someone": {
    ...page(tap("Confirm for Ana"), { ...order, status: "in_progress" }),
    field: "Reason (optional)",
    change: type("Reason (optional)", "Off shift"),
    body: NEW,
  },
  "Set a check back": {
    ...page(press("Set back"), {
      ...order,
      readiness: [
        { check: "machine_available", met: true },
        { check: "tools_or_contractor_booked", met: false },
      ],
    }),
    field: "Note (optional)",
    change: type("Note (optional)", "Line still running"),
    body: NEW,
  },
  "Change Hum's follow-up": {
    ...proposal,
    start: press("Follow-up"),
    field: "Follow-up",
    change: type("Follow-up", "Order two belts"),
    body: NEW,
  },
  "Add a close-out part": {
    ...closeOut,
    start: tap("Add a part"),
    change: type("Add a part", "Belt"),
    body: NEW,
  },
  "Go to a job's step from a close-out part": {
    ...closeOut,
    props: (onClose) => ({
      ...sheetProps([]),
      onClose,
      onGoToChecklist: onClose,
      checklist: {
        known: true,
        state: {
          total: 4,
          required_left: 1,
          sections: [
            { steps: [{ missing: true, number: 3, step: { id: "s-3" } }] },
          ],
        },
      },
    }),
    cancel: "Go to step",
    start: tap("Add a part"),
    change: type("Add a part", "Belt"),
    body: NEW,
  },
  "Answer a close-out with more than Hum keeps": {
    ...closeOut,
    change: async (screen) => {
      await press("Problem", "Other")(screen);
      await type("Problem, Other", "x".repeat(201))(screen);
      await tap("Done")(screen);
    },
    body: NEW,
  },
  "Type a close-out problem": {
    ...closeOut,
    start: press("Problem", "Other"),
    field: "Done",
    change: type("Problem, Other", "Belt slips"),
    body: NEW,
  },
  "Move a group back to the backlog": {
    file: "work-orders/PlannerWeekScreen.tsx",
    name: "PlannerWeekScreen",
    names: { ...weekOf({ may: planner }).names, WeekOptionsMenu: null },
    props: (onClose) => ({ ...weekOf({ may: planner }).props, onClose }),
    start: press("Wed 16 Dec", "2 PMs on one asset", "Back to backlog"),
    field: "Reason",
    change: type("Reason", "Parts late"),
    body: NEW,
  },
  "Record downtime": {
    ...downtime(null),
    start: tap("Record downtime"),
    field: "Restarted",
    change: type("Restarted", "2026-12-15 16:00"),
    body: NEW,
  },
  "Correct downtime": {
    ...downtime(interval),
    start: tap("Correct downtime"),
    field: "Reason for correction",
    change: type("Reason for correction", "Read the clock wrong"),
    body: edits("Rinse pump"),
    elsewhere: {
      interval: {
        ...interval,
        stopped_at: "2026-12-14T09:00:00Z",
        restarted_at: null,
        version: 2,
      },
    },
  },
  "Change a request before it is decided": {
    ...inbox({}, request(1).id),
    given: { requests: suggested(), list: "requests" },
    // Its own Cancel closes the decision and keeps what was typed.
    change: async (screen) => {
      await press("Reject")(screen);
      await type("Reason the requester sees", "Raised twice")(screen);
      await tap("Cancel")(screen);
    },
    body: NEW,
  },
  "Reject a late entry": {
    ...inbox({ review: [late()] }, "l1"),
    start: tap("Reject with reason"),
    field: "Reject entry",
    change: type("Reason, required, Marta Reyes sees this", "Not needed"),
    body: NEW,
  },
  "Correct a clash": {
    ...inbox({ items: [clash()] }, "c1"),
    start: tap("Neither is right? Enter corrected value"),
    field: "Name",
    change: type("Name", "Main pump"),
    body: NEW,
    elsewhere: {
      inbox: {
        ...emptyInbox,
        items: [{ ...clash(), now: { value: "East pump", version: 4 } }],
      },
    },
  },
  "Correct what Hum didn't apply": {
    ...inbox({ items: [notApplied({ reason: "invalid" })] }, "r1"),
    start: tap("Correct and resend"),
    field: "Send again",
    change: type("Name", "North pump"),
    body: NEW,
  },
  "Change a refused note": {
    ...inbox({ documentNotes: [note] }, null),
    change: type("Needs update, Version 2", "Pages 4 and 5 are wrong"),
    body: NEW,
  },
};
