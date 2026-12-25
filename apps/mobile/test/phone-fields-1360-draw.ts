import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { spacing } from "@hum/tokens";
import { largeTextScale } from "../src/shell/layout.ts";
import * as closeOutDraftModel from "../src/work-orders/close-out-draft-model.ts";
import * as closeOutModel from "../src/work-orders/close-out-model.ts";
import {
  checklistCopy,
  closeOutCopy,
  workOrderCopy,
} from "../src/work-orders/copy.ts";
import { formatPhoneDuration } from "../src/work-orders/hold-model.ts";
import * as list from "../src/work-orders/list.ts";
import { codeOf, unbroken } from "../src/work-orders/model.ts";
import { type Look, type Part, stage } from "./draw-part.ts";
import { device, has, press, said, tap, typeName } from "./phone-screen.ts";
import { type Drawn, h } from "./render-bar.ts";

// The close-out sheet, the screens over it and the work list's search, drawn
// from their shipped source with the shared parts drawn too. Each keeps a log
// of what it asked the phone to do.

// The sheet reads the clock every so often; here it stands still.
mock.timers.enable({
  apis: ["setInterval", "Date"],
  now: Date.parse("2026-12-20T15:00:00Z"),
});

type Props = Record<string, unknown>;

const passes = ({ children }: { children?: unknown }) => children ?? null;
const fits = (height: number) =>
  function Fits() {
    return h("View", { style: { height } });
  };

type Gap = {
  title: string;
  body?: string | null;
  action?: string | null;
  onPress?: () => void;
};

/** What is missing, in the bar or, at large text, on the page. */
function BarGap({ title, body, action, onPress }: Gap) {
  return h("View", {
    children: [
      h("HumText", { type: "body", children: title }),
      body ? h("HumText", { type: "body", children: body }) : null,
      action ? h("Press", { label: action, onPress }) : null,
    ],
  });
}

/** The bar under the sheet: what is missing, and the way to complete. */
function CompleteBar({
  gap,
  disabled,
  onButton,
}: {
  gap: Gap | null;
  disabled: boolean;
  onButton: () => void;
}) {
  return h("View", {
    children: [
      gap ? h(BarGap, gap) : null,
      h("Press", {
        label: "Complete",
        onPress: onButton,
        state: { disabled },
      }),
    ],
  });
}

/** The one size Close out's file keeps to itself, as it is written there. */
const emptyLineRoom = ((source) => {
  const name = /const emptyLineRoom = spacing(?:\.|\[")(\w+)/.exec(source)?.[1];
  assert.ok(name && name in spacing, "no emptyLineRoom");
  return spacing[name as keyof typeof spacing];
})(
  readFileSync(
    new URL("../src/work-orders/CloseOutSheet.tsx", import.meta.url),
    "utf8",
  ),
);

/** What Close out's own file reads, and the parts of the sheet with no box. */
export const sheetParts = {
  ...session,
  ...closeOutModel,
  ...closeOutDraftModel,
  t,
  words: closeOutCopy,
  checklistCopy,
  largeTextScale,
  codeOf,
  typeLabel: (workType: string) =>
    session.isWorkType(workType) ? session.workTypeLabels[workType] : workType,
  isValueField: (field: unknown) =>
    (session.closeOutValueFields as readonly unknown[]).includes(field),
  spokenText: session.spokenText,
  recordTag: { chip: {}, dot: {} },
  useMotion: () => ({ reduced: true }),
  Attachments: fits(120),
  AiMark: fits(16),
  BarGap,
  CompleteBar,
  emptyLineRoom,
};

const base = {
  ...sheetParts,
  ...device,
  spokenText: session.spokenText,
  RevealField: "reveal",
  useContext: (context: string) =>
    context === "reveal" ? press : context === "scale" ? undefined : {},
  DetentSheet: passes,
  SheetFirstField: passes,
  SheetScrollView: device.ScrollView,
  OverSheet: passes,
  KeyboardRoom: passes,
};

const more = ["auth/ui.tsx", "shell/pinned-bar.tsx"];

/** Drawn, and drawn again after each thing done to it. */
export type Screen = {
  now: () => Drawn;
  tap: (label: string) => Drawn;
  type: (text: string, field?: number) => Drawn;
  /** Return on the phone's keyboard, in the one field that is open. */
  submit: () => Drawn;
  did: unknown[];
};

const presses = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "Press");
export const inputs = (drawn: Drawn) =>
  drawn.parts.filter((p) => typeName(p) === "TextInput");

function screenOf(draw: () => Drawn, did: unknown[]): Screen {
  let shown = draw();
  const again = () => {
    shown = draw();
    return shown;
  };
  return {
    did,
    now: () => shown,
    tap: (label) => {
      const found = presses(shown).find((p) => p.props.label === label);
      if (!found)
        throw new Error(`no button ${label} in ${shows(shown).join(" | ")}`);
      tap(found);
      return again();
    },
    type: (text, field = 0) => {
      const found = inputs(shown)[field];
      if (!found) throw new Error(`no field ${field}`);
      (found.props.onChangeText as (text: string) => void)(text);
      return again();
    },
    submit: () => {
      const found = inputs(shown)[0];
      if (!found) throw new Error("no field");
      (found.props.onSubmitEditing as () => void)();
      return again();
    },
  };
}

/** Words right after the alert icon. */
const wrong = (drawn: Drawn, part: Part) => {
  const before = drawn.parts
    .slice(0, drawn.parts.indexOf(part))
    .filter((p) => typeof p.type !== "function" && p.type !== "View")
    .at(-1);
  return before?.type === "Icon" && before.props.name === "alert";
};

/**
 * What a person sees, top to bottom: a heading as `# words`, an error as
 * `! words`, a button as `[words]`, a field as `<what it holds>` or
 * `<(its placeholder)>`, any other words as they are.
 */
export function shows(drawn: Drawn): string[] {
  const buttons = presses(drawn);
  const headings = drawn.parts.filter(
    (p) => p.props.accessibilityRole === "header",
  );
  return drawn.parts.flatMap((p) => {
    if (p.type === "Press") {
      const state = (p.props.state ?? {}) as Props;
      const on = state.selected || state.checked ? " on" : "";
      const off = state.disabled || p.props.disabled ? " off" : "";
      return [`[${p.props.label}]${on}${off}`];
    }
    if (typeName(p) === "TextInput")
      return [`<${p.props.value || `(${p.props.placeholder ?? ""})`}>`];
    if (p.type !== "HumText") return [];
    if (buttons.some((outer) => has(outer, p))) return [];
    if (drawn.parts.some((o) => o.type === "HumText" && has(o, p))) return [];
    if (headings.some((one) => one === p || has(one, p)))
      return [`# ${said(p)}`];
    return [wrong(drawn, p) ? `! ${said(p)}` : said(p)];
  });
}

const site = "00000000-0000-4000-8000-000000000001";
const ana = "00000000-0000-4000-8000-000000000002";
const order = {
  id: "00000000-0000-4000-8000-000000001360",
  site_id: site,
  code: "WO-1360",
  work_type: "corrective",
  priority: "high",
  status: "in_progress",
};

/** What the phone answers when the sheet saves or completes. */
type Answers = {
  work?: "corrective" | "preventive";
  listsKnown?: boolean;
  online?: boolean;
  /** What is recorded on the job already. */
  shown?: Props;
  save?: () => unknown;
  complete?: () => unknown;
};

const known = ["Bearing 6204", "Belt B-42", "Belt guard bolt"];
const store = (did: unknown[], answers: Answers = {}) => ({
  listsKnown: answers.listsKnown ?? true,
  aiEnabled: false,
  setting: session.defaultCloseOutSetting,
  voice: "off",
  siteCode: "NW01",
  draft: () => null,
  shown: () => null,
  offlineRecording: () => false,
  recordingOf: () => null,
  ledger: () => [],
  draftRefusalOf: () => null,
  suggestions: (typed: string) =>
    typed.trim() === ""
      ? []
      : known.filter((name) =>
          name.toLowerCase().includes(typed.trim().toLowerCase()),
        ),
  save: (_: unknown, changes: unknown) => {
    did.push({ save: changes });
    return answers.save?.() ?? { ok: true };
  },
  complete: (_: unknown, changes: unknown) => {
    did.push({ complete: changes });
    return answers.complete?.() ?? { ok: true };
  },
});

/** The props of the close-out sheet on a job in progress. */
export const sheetProps = (
  did: unknown[],
  { work = "corrective", ...answers }: Answers = {},
): Props => ({
  closeOut: store(did, answers),
  order: { ...order, work_type: work },
  rule: session.DEFAULT_CLOSE_OUT_RULES[work],
  view: session.closeOutView({
    status: "in_progress",
    workType: work,
    plan: { lead_id: ana, assignee_ids: [ana], crew_id: null },
    crews: [],
    viewer: { id: ana, roles: ["Technician"] },
    people: [{ id: ana, name: "Ana Ruiz" }],
    timePersonIds: [ana],
    setting: session.defaultCloseOutSetting,
    closeOut: null,
    workedMs: 3_600_000,
  }),
  shown: answers.shown ?? null,
  sheet: {
    ...session.timeSheet([], [], "2026-12-12T15:00:00Z"),
    worked_ms: 3_600_000,
  },
  personId: ana,
  source: "typed",
  siteName: "North Works",
  timeZone: "America/Chicago",
  online: answers.online ?? true,
  asset: { name: "AC-02 Air compressor", downtime: null },
  mayDecideDraft: false,
  mayKeepFollowUp: false,
  onCompleted: () => did.push("completed"),
  onClose: () => did.push("closed"),
});

const part = (
  name: string,
  props: Props,
  did: unknown[],
  look: Look = {},
  extra: Props = {},
) => {
  const show = stage("work-orders/CloseOutSheet.tsx", name, {
    ...look,
    more,
    extra: {
      ...base,
      Alert: {
        alert: (
          title: string,
          _: string,
          buttons: { onPress?: () => void }[],
        ) => {
          did.push(title);
          buttons.at(-1)?.onPress?.();
        },
      },
      ...extra,
    },
  });
  return screenOf(() => show(props), did);
};

export const closeOutSheet = (answers: Answers = {}, look: Look = {}) => {
  const did: unknown[] = [];
  return part("CloseOutSheet", sheetProps(did, answers), did, look);
};

/** The lines of Close out with a job's status or checklist changed. */
export const closeOutSheetWith = (
  { status, ...props }: { status?: string; checklist?: unknown },
  look: Look = {},
) => {
  const did: unknown[] = [];
  const given = sheetProps(did);
  const job = status ? { ...order, status } : given.order;
  return shows(
    part("CloseOutSheet", { ...given, ...props, order: job }, did, look).now(),
  );
};

type Reason = (reason: string, note: string | null) => unknown;

/** The props of `Confirm for Ana`. */
export const reasonProps = (
  did: unknown[],
  answer: Reason = () => ({ ok: true }),
): Props => ({
  who: { id: ana, name: "Ana Ruiz", first: "Ana" },
  me: "Sam Kim",
  over: "page",
  onChanged: () => {},
  onSubmit: (reason: string, note: string | null) => {
    did.push({ reason, note });
    return answer(reason, note);
  },
  onCancel: () => did.push("cancelled"),
});

export const reasonScreen = (answer?: Reason, look: Look = {}) => {
  const did: unknown[] = [];
  return part("ConfirmForScreen", reasonProps(did, answer), did, look);
};

/** The props of changing one line of what AI heard. */
export const proposalProps = (
  did: unknown[],
  field: session.ProposalField,
  value: unknown,
  fontScale = 1,
): Props => ({
  field,
  value,
  closeOut: store(did),
  order,
  siteName: "North Works",
  large: fontScale >= largeTextScale,
  onChanged: () => {},
  onSave: (next: unknown) => did.push({ save: next }),
  onCancel: () => did.push("cancelled"),
});

export const proposalScreen = (
  field: session.ProposalField,
  value: unknown,
  look: Look = {},
) => {
  const did: unknown[] = [];
  const props = proposalProps(did, field, value, look.fontScale);
  return part("ProposalEditor", props, did, look);
};

const job = (id: string, title: string) => ({
  id,
  code: `WO-${id}`,
  title,
  created_at: "2026-12-01T08:00:00Z",
  status: "scheduled",
  priority: 2,
  finish_by: null,
  asset_id: "a1",
  location_id: "l1",
  readiness: [],
  lead_id: null,
  assignee_ids: [],
  crew_id: null,
  scheduled_day: null,
  shift_id: null,
  sync: "synced",
  media: null,
});

export const workList = (over: Props = {}, look: Look = {}) => {
  const did: unknown[] = [];
  const show = stage("work-orders/WorkOrderList.tsx", "WorkOrderList", {
    ...look,
    more: ["auth/ui.tsx", "asset-types/ui.tsx"],
    extra: {
      ...base,
      ...list,
      workOrderCopy,
      formatPhoneDuration,
      unbroken,
      toolIcon: 22,
      stateWidth: 100,
      LargeTitle: ({ text }: { text: string }) =>
        h("HumText", {
          type: "body",
          accessibilityRole: "header",
          children: text,
        }),
      WorkFilterSheet: () => null,
      ReadinessPreview: () => null,
      WorkOrderRow: ({ row }: { row: { title: string } }) =>
        h("Press", { label: row.title, onPress: press }),
      firstUnrecordedStep: () => null,
      TextInput: (props: Props) => {
        const ref = props.ref as { current: unknown } | undefined;
        if (ref) ref.current = { focus: () => did.push("focus") };
        return device.TextInput(props);
      },
    },
  });
  const props = {
    titled: true,
    data: {
      orders: [job("1", "Replace the drive belt"), job("2", "Grease bearings")],
      assets: [{ id: "a1", name: "Conveyor C-14", code: "C-14" }],
      places: [{ id: "l1", name: "Packing hall" }],
      holds: [],
      schedule: { people: [], crews: [], shifts: [] },
      timeZone: "America/New_York",
      personId: "p1",
      timeSheetOf: () => ({ people: [] }),
    },
    loaded: true,
    offline: false,
    failure: null,
    add: null,
    onOpen: press,
    ...over,
  };
  return screenOf(() => show(props), did);
};
