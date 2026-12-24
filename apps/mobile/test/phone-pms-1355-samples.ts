import type {
  ChecklistStepFields,
  IntervalProposalView,
  PmOutcome,
  PmRow,
  WorkOrder,
} from "@hum/session";
import { pmStaleRows } from "@hum/session";
import { humTheme, nativeFontFamilies } from "@hum/tokens";
import * as draftCopy from "../src/pms/drafts/copy.ts";
import * as model from "../src/pms/model.ts";
import { type RouteEntry, routeEntries } from "../src/pms/route-model.ts";
import type { PmNode } from "../src/pms/store.ts";
import { barShowsTitle } from "../src/shell/layout.ts";
import { offlineGlyph } from "../src/shell/states-model.ts";
import type { Look } from "./draw-part.ts";
import type { at as At } from "./phone-pms-1355-draw.ts";
import { view as draftView } from "./pm-draft-samples.ts";
import {
  ASSET,
  info,
  motorStarts,
  noTime,
  PM,
  pmRow,
  RUN_HOURS,
  runHours,
  today,
} from "./pm-meter-519-samples.ts";
import { h } from "./render-bar.ts";
import {
  checkpointRows,
  openStore,
  orderRow,
  outcomeRow,
  pmRow as pmRow_,
  routesOf,
} from "./route-phone-522-samples.ts";

const press = () => {};

/** As a synced row reads: the scheduler's facts come from this phone. */
export const synced = (over: Partial<PmRow> = {}): PmRow => {
  const {
    meter: _m,
    triggers: _t,
    opens_at: _o,
    state: _s,
    ...pm
  } = pmRow(over);
  return pm;
};
const noMeter = {
  meter_id: null,
  meter_interval: null,
  start_reading: null,
  next_due_reading: null,
};
export const dated = (over: Partial<PmRow> = {}): PmRow =>
  synced({ ...noMeter, ...over });
export const metered = (over: Partial<PmRow> = {}): PmRow =>
  synced({ ...noTime, ...over });

export const ORDER = "e0000000-0000-4000-8000-000000000001";
/** The open work order of the PM's current cycle, as this phone holds it. */
export const order = (over: Record<string, unknown> = {}) =>
  ({
    id: ORDER,
    code: "WO-1240",
    status: "scheduled",
    pm: {
      id: PM,
      code: "PM-0042",
      title: "Compressor service",
      cycle_index: 1,
      version: 3,
      group_key: null,
      due_on: "2026-12-10",
      tolerance_days: 9,
    },
    ...over,
  }) as unknown as WorkOrder;

export const outcome = (over: Partial<PmOutcome> = {}): PmOutcome => ({
  id: "f0000000-0000-4000-8000-000000000001",
  pm_id: PM,
  cycle_index: 0,
  due_on: "2026-11-14",
  outcome: "on_time",
  ended_on: "2026-11-14",
  work_order_id: "e0000000-0000-4000-8000-000000000009",
  work_order_code: "WO-1101",
  reason: null,
  ...over,
});

export function entryOf(
  pm: PmRow,
  more: {
    orders?: WorkOrder[];
    outcomes?: PmOutcome[];
    node?: Partial<PmNode>;
    asset?: "in_service" | "out_of_service" | "retired";
  } = {},
) {
  const [entry] = model.pmEntries({
    nodes: [
      {
        pm,
        firstMeter: true,
        sync: "synced",
        skip: null,
        refusal: null,
        ...more.node,
      } as PmNode,
    ],
    outcomes: more.outcomes ?? [],
    orders: more.orders ?? [],
    assets: [
      {
        id: ASSET,
        name: "Air Compressor AC-2",
        code: "AC-2",
        location: null,
        state: more.asset ?? "in_service",
      },
    ],
    siteShare: 0.1,
    meters: new Map([[RUN_HOURS, info(14_280, 11.3)]]),
    today,
  });
  if (!entry) throw new Error("no entry");
  return entry;
}

export const data = (over: Record<string, unknown> = {}) => ({
  subTypes: [],
  crews: [],
  may: { build: true, skip: true, apply: true, editTolerance: false },
  online: true,
  timeZone: "America/Chicago",
  facts: { siteShare: 0.1 },
  meters: { of: () => [runHours, motorStarts] },
  reads: { get: () => null, put: press },
  api: {},
  discard: press,
  ...over,
});

type Draw = typeof At;

export const row =
  (entry: model.PmEntry) =>
  (at: Draw, look = {}) =>
    at(
      "PmsScreen.tsx",
      "PmRow",
      look,
    )({
      view: entry.view,
      entry,
      onPress: press,
    });

export const page =
  (
    entry: model.PmEntry,
    over: {
      data?: Record<string, unknown>;
      detail?: unknown;
      offer?: string;
      onOpenWorkOrder?: (id: string) => void;
    } = {},
  ) =>
  (at: Draw, look = {}) =>
    at("PmsScreen.tsx", "PageBody", look, {
      useRemote: () => ({
        view: over.detail
          ? { kind: "ready", value: over.detail }
          : { kind: "needs_connection" },
      }),
      SavedProvenance: () => null,
    })({
      data: data(over.data),
      entry,
      synced: false,
      onOpenWorkOrder: over.onOpenWorkOrder ?? press,
      onSkip: press,
      onEdit: press,
      onUndo: press,
      onPush: press,
      onSwitch: press,
      offer: over.offer ?? null,
      proposal: null,
    });

/** The page's frame, as plain parts: its bars keep their words and order. */
const pageFrame = {
  ScreenBar: (p: { title: string | null; back?: { label: string } }) => [
    h("Press", { label: `Back, ${p.back?.label}` }),
    p.title === null
      ? null
      : h("HumText", { type: "body", accessibilityLabel: `bar: ${p.title}` }),
  ],
  PinnedActionBar: "View",
  PinnedBarScope: (p: {
    bar: unknown;
    children: (clearance: number | null) => unknown;
  }) => [p.children(null), p.bar],
  ActivityLink: (p: { label: string; iconOnly?: boolean }) =>
    h("Press", { label: p.label, iconOnly: p.iconOnly }),
  BarPrimary: (p: { label: string; spoken?: string }) =>
    h("Press", { label: p.spoken ?? p.label }),
  ActivityPanel: "ActivityPanel",
  useBack: press,
  useBottomInset: () => 0,
  offlineGlyph,
  // A page fills the phone from side to side.
  StyleSheet: {
    absoluteFill: { position: "absolute", left: 0, right: 0, top: 0 },
    hairlineWidth: 0.5,
  },
  useRecordActivity: () => ({ items: [] }),
  activityTabLabel: () => "Activity",
};

const canvas = (look: Look) => () => humTheme[look.scheme ?? "light"].canvas;

/** The PM's whole page: its bar, its head and what stands under them. */
export const wholePage =
  (entry: model.PmEntry | null, over: Record<string, unknown> = {}) =>
  (at: Draw, look: Look = {}) =>
    at("PmsScreen.tsx", "PmPage", look, {
      useRemote: () => ({ view: { kind: "needs_connection" } }),
      useBackground: canvas(look),
      IntervalProposal: () => null,
      ...pageFrame,
    })({
      ask: null,
      data: data({ audit: null, ...over }),
      entry,
      synced: false,
      backLabel: "PMs",
      onBack: press,
      onOpenWorkOrder: press,
      coveredByOrder: false,
      onEdit: press,
      onUndo: press,
      onServerCopy: press,
      onIntervalApproved: press,
      onMessage: press,
    });

export const routeRow =
  (entry: RouteEntry) =>
  (at: Draw, look = {}) =>
    at("RouteParts.tsx", "RouteListRow", look)({ entry, onPress: press });

export const routePage =
  (entry: RouteEntry, over: Record<string, unknown> = {}) =>
  (at: Draw, look: Look = {}) =>
    at("RouteParts.tsx", "RoutePage", look, {
      useBackground: canvas(look),
      ...pageFrame,
    })({
      data: { ...data(), today, audit: null, skip: press, ...over },
      entry,
      synced: false,
      backLabel: "PMs",
      onBack: press,
      onOpenWorkOrder: press,
      onUndo: press,
      onMessage: press,
    });

const routeOf = (...rows: Parameters<typeof openStore>[0]) => {
  const [entry] = routeEntries(
    routesOf(openStore([...rows, ...checkpointRows()])),
    0.1,
  );
  if (!entry) throw new Error("no route");
  return entry;
};

export const steps = [
  {
    section: "Before you start",
    kind: "pass_fail",
    title: "Lock out the drive",
    required: true,
  },
  {
    section: "Before you start",
    kind: "photo",
    title: "Photograph the tag",
    required: false,
  },
  {
    section: "Service",
    kind: "reading",
    title: "Oil temperature",
    required: true,
    reading_min: 40,
    reading_max: 80,
    reading_unit: "°C",
  },
].map((step) => ({
  reading_min: null,
  reading_max: null,
  reading_unit: null,
  ...step,
})) as unknown as readonly ChecklistStepFields[];

const result = (n: number) => ({
  work_order_id: `order-${n}`,
  code: `WO-${n}`,
  on: "2026-11-03",
});
export const proposal: IntervalProposalView = {
  id: ORDER,
  pm_id: PM,
  from_interval_days: 90,
  to_interval_days: 60,
  from_meter_interval: null,
  to_meter_interval: null,
  direction: "shorter",
  evidence: {
    cycles: 4,
    since: "2026-02-06",
    until: "2026-11-03",
    asset: { id: ASSET, name: "Air Compressor AC-2", code: "AST-0001" },
    meter: null,
    check: {
      title: "Inlet filter condition",
      section: null,
      bad: 3,
      total: 4,
      results: [1, 2, 3, 4].map((n) => ({
        ...result(n),
        outcome: n < 4 ? "fail" : "pass",
      })),
    },
    reading: null,
    work_orders: [
      {
        id: ORDER,
        code: "WO-2311",
        title: "High discharge temperature",
        reported_on: "2026-11-12",
        problem: null,
      },
      {
        id: "order-9",
        code: null,
        title: "Compressor tripped",
        reported_on: "2026-08-02",
        problem: null,
      },
    ],
    breakdowns: 2,
  },
  evidence_count: 6,
  visits_saved: null,
  proposed_at: "2026-12-12T10:34:22.003Z",
  time_zone: "Europe/Berlin",
  version: 3,
  next_version: 4,
  may_decide: true,
};

const stale =
  (over: Partial<PmRow> = {}) =>
  (at: Draw, look = {}) => {
    const [first] = pmStaleRows(
      [
        {
          ...pmRow(over),
          ...noMeter,
          asset_name: "Air Compressor AC-2",
          asset_state: "in_service",
          needs_attention: true,
          last_completed_on: "2026-08-25",
          open_work_order: null,
          ...over,
        },
      ],
      { may: { apply: true }, online: true },
    );
    if (!first) throw new Error("no stale row");
    return at(
      "PmStaleList.tsx",
      "StaleRow",
      look,
    )({
      row: first,
      today,
      onOpen: press,
      onOpenWorkOrder: press,
      onRaise: press,
    });
  };

const draftRow =
  (over: Record<string, unknown>) =>
  (at: Draw, look = {}) =>
    at(
      "drafts/DraftReview.tsx",
      "DraftRow",
      look,
    )({
      row: {
        key: "interval",
        label: "Interval",
        accessibleName: "Interval, AI suggestion, not confirmed",
        state: "ai",
        shown: "Every 90 days",
        drafted: "Every 90 days",
        why: "Suggested because the manual says so.",
        source: { text: "Page 42 · Maintenance schedule", page: 42 },
        note: null,
        hint: "Set it yourself",
        editable: false,
        decidedBy: null,
        actions: ["confirm", "edit", "clear"],
        ...over,
      },
      error: null,
      busy: false,
      linkable: true,
      buttonRef: press,
      errorRef: press,
      onAct: press,
      onEdit: press,
      onSource: press,
    });

const none = entryOf(dated());
const open = entryOf(dated(), { orders: [order()], outcomes: [outcome()] });
const paused = entryOf(dated(), { asset: "out_of_service" });
const pausedOpen = entryOf(dated(), {
  orders: [order()],
  asset: "out_of_service",
});
const ended = entryOf(dated(), { asset: "retired" });
const skipping = entryOf(dated(), {
  node: {
    sync: "saved_on_device",
    skip: {
      change_id: "c1",
      cycle_index: 1,
      reason: "Line is down",
      paused: false,
    },
  } as never,
});
const noMay = { build: false, skip: false, apply: false, editTolerance: false };
const route = routeOf(pmRow_());
export const routeOpen = routeOf(pmRow_(), orderRow(), outcomeRow(3001));

/** The open work order as the server says it is: late, or nothing. */
export const lateDetail = {
  open: { id: ORDER, late: true },
  version: null,
  instructions: [],
  meter_note: null,
  linked_procedures: [],
};
/** PMs that are off: by a person, by an import, and with the asset out too. */
const gone = [outcome({ outcome: "switched_off" })];
const isOff = {
  switched_off: true,
  switched_off_reason: "Line rebuilt",
  switched_off_by_name: "Ann Lee",
  switched_off_at: "2026-11-20T09:00:00Z",
  switched_off_by_import: false,
  next_due_on: null,
};
const offPm = entryOf(dated(isOff), { outcomes: gone });
const offPaused = entryOf(dated(isOff), {
  outcomes: gone,
  asset: "out_of_service",
});
const offMeter = entryOf(metered({ ...isOff, next_due_reading: null }), {
  outcomes: gone,
});
const offImported = entryOf(
  dated({
    switched_off: true,
    switched_off_by_import: true,
    next_due_on: null,
  }),
);
export const entries = {
  none,
  open,
  pausedOpen,
  offPm,
  offPaused,
  offMeter,
  offImported,
};
export const offRoute = routeOf(
  pmRow_(isOff),
  outcomeRow(3001, { outcome: "switched_off", checkpoints: [] }),
);

/** A page the form pushes, with `Done` in its bar. */
export const setupPage = (at: Draw, look: Look = {}) =>
  at("PmPages.tsx", "PushedPage", look, {
    ...pageFrame,
    ScreenBar: (p: { trailing?: unknown }) => p.trailing ?? null,
    useBackground: canvas(look),
    barShowsTitle,
    swallowBack: press,
  })({
    title: "Checklist",
    back: { label: "New PM", onPress: press },
    done: press,
    children: null,
  });

export const triggerCards = (at: Draw, look: Look = {}, extra = {}) =>
  at("PmTriggerSetup.tsx", "TriggerCards", look, {
    TRIGGERS: ["time", "meter", "both"],
    ...extra,
  })({ trigger: "time", onPick: press });

export const rejectSheet = (at: Draw, look: Look = {}) =>
  at("drafts/DraftReview.tsx", "RejectSheet", look, {
    FormSheet: (p: { footer: unknown; children: unknown }) => [
      p.children,
      p.footer,
    ],
    FieldGroup: () => null,
    // A reason is typed.
    useState: (first: unknown) => [first === "" ? "Broken" : first, press],
  })({ online: true, onReject: press, onClose: press });

/** Hum's draft of a PM, whole: its fields and its foot. */
export const draftReview =
  (over: Record<string, unknown> = {}, more: Record<string, unknown> = {}) =>
  (at: Draw, look: Look = {}) =>
    at("drafts/DraftReview.tsx", "DraftReview", look, {
      ...pageFrame,
      ...draftCopy,
      DraftPartChoice: () => null,
      useBackground: canvas(look),
      barShowsTitle,
      showDiscardSheet: press,
    })({
      data: data({ me: { id: ORDER, name: "Ann Lee" }, drafts: {}, ...more }),
      initial: { ...draftView, ...over },
      form: {},
      onClose: press,
      onSaved: press,
      onGone: press,
    });

/** The PM list as a planner sees it, with the bar's own button in it. */
export const pmList =
  (pms: readonly model.PmEntry[], over: Record<string, unknown> = {}) =>
  (at: Draw, look: Look = {}) =>
    at("PmsScreen.tsx", "PmList", look, {
      ...pageFrame,
      ScreenBar: (p: { trailing?: unknown }) => p.trailing ?? null,
      useBackground: canvas(look),
      barShowsTitle,
      alsoOn: () => undefined,
      kindChoices: [
        { value: "all", label: "All" },
        { value: "routes", label: "Routes" },
      ],
      TextInput: "View",
      TextScaleOverride: null,
      useContext: () => null,
      nativeFontFamilies,
      Chip: () => null,
      Fab: () => null,
      fabHeight: 56,
    })({
      ask: null,
      data: data({ held: true, failed: false, siteName: "Plant 1", ...over }),
      entries: pms,
      routes: [route],
      backLabel: "More",
      onBack: press,
      onOpen: press,
      onNew: press,
      onStale: press,
    });

/** Whole pages, drawn with their bar and head. */
export const wholes = {
  pmOn: wholePage(open),
  pmPaused: wholePage(paused),
  pmEnded: wholePage(ended),
  pmNotHere: wholePage(null, { held: false }),
  draft: draftReview(),
  draftOffline: draftReview({}, { online: false }),
  draftReadOnly: draftReview({ may_decide: false }),
};

export const shows = {
  rowDated: row(none),
  rowOpen: row(open),
  rowMeter: row(entryOf(metered())),
  rowBoth: row(entryOf(synced())),
  rowPaused: row(paused),
  rowEnded: row(ended),
  rowSkipping: row(skipping),
  pageDated: page(none, { offer: "off" }),
  pageOpen: page(open),
  pageMeter: page(entryOf(metered())),
  pageBoth: page(entryOf(synced())),
  pagePaused: page(paused),
  pageEnded: page(ended),
  pageSkipping: page(skipping),
  pageReadOnly: page(open, { data: { may: noMay } }),
  pageOffline: page(open, { data: { online: false } }),
  routeRow: routeRow(route),
  routeRowOpen: routeRow(routeOpen),
  routePage: routePage(route),
  routePageOpen: routePage(routeOpen),
  stale: stale(),
  staleOpen: stale({
    open_work_order: {
      id: ORDER,
      code: "WO-1130",
      status: "scheduled",
      due_on: "2026-12-18",
    },
  } as never),
  proposal: (at: Draw, look = {}) =>
    at(
      "IntervalProposal.tsx",
      "WaitingCard",
      look,
    )({
      data: { ...data(), today },
      entry: open,
      proposal,
      onOpen: press,
      onAsk: press,
    }),
  draftAi: draftRow({}),
  draftNone: draftRow({
    state: "no_support",
    shown: null,
    drafted: null,
    source: null,
    editable: true,
    actions: ["edit"],
  }),
  draftConfirmed: draftRow({
    state: "confirmed",
    editable: true,
    actions: ["edit", "undo"],
  }),
  checklist: (at: Draw, look = {}) =>
    at("PmPages.tsx", "ChecklistRows", look)({ steps }),
};
