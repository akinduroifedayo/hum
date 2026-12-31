import assert from "node:assert/strict";
import {
  buildAssetTree,
  type MeterPoint,
  type ReadingDecision,
  type Role,
  sampleSession,
  withRole,
} from "@hum/session";
import * as chartMarks from "@hum/session/chart-marks";
import {
  criticality as criticalityWords,
  saveError,
} from "../src/asset-types/copy.ts";
import * as typePage from "../src/asset-types/page.ts";
import * as assetWords from "../src/assets/copy.ts";
import * as assetScore from "../src/assets/criticality.ts";
import * as movePicker from "../src/assets/move-picker.ts";
import * as placement from "../src/assets/placement.ts";
import * as dateField from "../src/auth/date-field.ts";
import * as plot from "../src/charts/plot.ts";
import { withLabelNote } from "../src/labels/refused.ts";
import * as meterApi from "../src/meters/api.ts";
import * as meterCopy from "../src/meters/copy.ts";
import * as meterData from "../src/meters/data.ts";
import {
  type MeterView,
  type PhoneReading,
  phoneMeterActions,
} from "../src/meters/data.ts";
import * as meterView from "../src/meters/view.ts";
import { calendarDay } from "../src/pm-compliance/model.ts";
import * as states from "../src/shell/states-model.ts";
import type { Look, Part } from "./draw-part.ts";
import { asset, place, placeRows } from "./phone-assets-scene.ts";
import { type Drawn, h } from "./render-bar.ts";

// An asset and its meters (#1354), drawn from their shipped source with
// invented data.

export const TZ = "America/Chicago";
const DAY = 86_400_000;
const start = Date.parse("2026-12-01T15:41:00.000Z");
export const at = (days: number) => new Date(start + days * DAY).toISOString();
/** Every screen is drawn at noon on day 19. */
export const NOW = Date.parse("2026-12-20T18:00:00.000Z");

const none = () => {};

/** An SVG mark, listed with its props and drawn as nothing. */
const mark = (name: string) =>
  ({ [name]: () => h("View", { style: { position: "absolute" } }) })[name];
const holder =
  (testID: string) =>
  ({ children = [] }: { children?: unknown }) =>
    h("View", { testID, children });

/** What a file calls `words`, which each folder names for itself. */
const words: Record<string, object> = {
  "assets/Lifecycle.tsx": assetWords.lifecycleCopy,
  "assets/AndroidMovePicker.tsx": assetWords.lifecycleCopy,
  "assets/ScoreSheet.tsx": assetWords.criticalityCopy,
  "assets/MainPhotoScreen.tsx": assetWords.assetCopy,
};

const extra = {
  ...states,
  ...typePage,
  ...assetScore,
  ...movePicker,
  ...placement,
  withLabelNote,
  criticality: criticalityWords,
  saveError,
  useDocumentsApi: none,
  DocumentsEntry: () => null,
  BusyForm: ({ children }: { children?: unknown }) => h("View", { children }),
  Platform: { OS: "ios" },
  ...dateField,
  calendarDay,
  DateTimePicker: () => null,
  switchLook: () => ({}),
  selectionAsync: () => Promise.resolve(),
  // What these files keep beside their screens.
  keyOf: (place: { kind: string; id: string }) => `${place.kind}:${place.id}`,
  emptyValues: {},
  sameValues: () => true,
  samePhoto: () => false,
  reasonText: {
    blank: assetWords.commandProblemText.reason_blank,
    too_long: assetWords.commandProblemText.reason_too_long,
  },
  ...chartMarks,
  ...plot,
  ...meterApi,
  ...meterCopy,
  ...meterView,
  ...meterData,
  metersOf: (store: { views: MeterView[] }) => store.views,
  newDeviceId: () => "id-1",
  Svg: holder("Svg"),
  G: holder("G"),
  drawnOver: 465,
  Path: mark("Path"),
  Rect: mark("Rect"),
  useScrub: (...given: unknown[]) => ({ onPick: given[3] }),
  GestureDetector: ({
    children,
    gesture,
  }: {
    children?: unknown;
    gesture: { onPick: (at: number) => void };
  }) => h("View", { children, onScrub: gesture.onPick }),
};
const more = [
  "auth/DateField.tsx",
  "people/ui.tsx",
  "pms/problem-focus.ts",
  "meters/MeterPage.tsx",
  "meters/MeterSheets.tsx",
  "meters/RecordReadingsSheet.tsx",
  "meters/MetersGroup.tsx",
  "meters/UseChart.tsx",
  "charts/ChartPlot.tsx",
  "charts/LineChart.tsx",
  "shell/ChartStep.tsx",
  "shell/states.tsx",
  "assets/AndroidMovePicker.tsx",
  "asset-types/TypeScreen.tsx",
  "asset-types/CriticalitySheet.tsx",
];

export const placeRecord = (
  file: string,
  name: string,
  look: Look = {},
  over: Record<string, unknown> = {},
) =>
  place(
    file,
    name,
    { ...look, more: [...more, ...(look.more ?? [])] },
    { ...extra, ...(words[file] ? { words: words[file] } : {}), ...over },
  );

const meter = {
  id: "meter-1",
  asset_id: "a1",
  name: "Run hours",
  kind: "hours" as const,
  unit: "hr",
  flag_multiple: 3,
  created_at: at(-60),
};

export const reading = (
  id: string,
  value: number,
  day: number,
  over: Partial<PhoneReading> = {},
): PhoneReading => ({
  id,
  value,
  source: "typed",
  recorded_at: at(day),
  actor_name: "Sam Ortiz",
  flag: null,
  status: "confirmed",
  late_reason: null,
  local: false,
  sync: "synced",
  ...over,
});

export const decision = (
  id: string,
  kind: ReadingDecision["kind"],
  readingId: string | null,
  day: number,
  over: Partial<ReadingDecision> = {},
): ReadingDecision => ({
  id,
  kind,
  reading_id: readingId,
  reason: null,
  actor_name: "Dana Lee",
  created_at: at(day),
  effective_at: at(day),
  old_final: null,
  new_start: null,
  ...over,
});

export function meterOf(
  readings: PhoneReading[],
  {
    decisions = [],
    average = 18.6,
    plans = [],
    over = {},
  }: {
    decisions?: ReadingDecision[];
    average?: number | null;
    plans?: MeterView["history"]["pm_plans"];
    over?: Partial<MeterView["meter"]>;
  } = {},
): MeterView {
  const one = { ...meter, ...over };
  const confirmed: MeterPoint[] = readings
    .filter((r) => !r.local && r.status === "confirmed")
    .map((r) => ({
      id: r.id,
      value: r.value,
      at: r.recorded_at,
      adjustment: 0,
    }));
  const last = confirmed.at(-1) ?? null;
  return {
    meter: one,
    history: {
      meter: one,
      pm_plans: plans,
      readings,
      decisions,
      confirmed,
      last_confirmed: last,
    },
    summary: {
      ...one,
      last_confirmed: last,
      recent_confirmed: confirmed,
      flagged: readings.filter((r) => r.status === "flagged").length,
      has_readings: readings.length > 0,
    },
    average,
    noForecast: average === null ? "few_readings" : null,
    queued: readings.filter((r) => r.local).length,
  } as MeterView;
}

/** Five confirmed readings, one of them struck out, and one to check. */
export const history = [
  reading("r1", 4000, 0),
  reading("r2", 4037, 2, { source: "scanned" }),
  reading("r3", 9037, 5, { status: "void" }),
  reading("r4", 4130, 7),
  reading("r5", 4223, 12, { source: "sensor" }),
  reading("r6", 4900, 14, {
    status: "flagged",
    flag: "high_use",
  }),
];
const struck = decision("d1", "void", "r3", 6, { reason: "Wrong machine" });
const swapped = decision("d2", "rollover", null, 9, {
  old_final: 4167,
  new_start: 0,
});
const plan = {
  id: "p1",
  code: "PM-0001",
  title: "Oil change",
  mode: "floating" as const,
  meter_interval: 500,
  next_due_reading: 4500,
  next_due_on: null,
  state: "on" as const,
};

export const hours = () =>
  meterOf(history, {
    decisions: [struck, swapped],
    plans: [plan],
  });
/** The same meter with every reading confirmed. */
export const steady = () => meterOf(history.filter((r) => r.id !== "r6"));
export const strokes = (over: PhoneReading[] = []) =>
  meterOf(over, {
    average: null,
    over: { id: "meter-2", name: "Strokes", kind: "counter", unit: "strokes" },
  });

export const context = (over: Record<string, unknown> = {}) => ({
  store: { views: [hours(), strokes()] },
  session: withRole(sampleSession, "Planner"),
  siteId: "s1",
  me: { id: "u1", name: "Sam Ortiz" },
  timeZone: TZ,
  online: true,
  api: {},
  load: "ready",
  savedAt: null,
  revision: 1,
  scan: null,
  retry: none,
  wrote: none,
  synced: none,
  notify: none,
  ...over,
});
export const may = (role: Role, online = true, retired = false) =>
  phoneMeterActions(withRole(sampleSession, role), online, retired);
export const as = (role: Role) => withRole(sampleSession, role);
export const washTank = { id: "a1", name: "Wash tank", code: "AST-0001" };

export const tank = asset({
  make: "Halden",
  model: "WT-40",
  serial_number: "SN-7741",
  installed_on: "2021-04-06",
  asset_type_id: "t1",
  field_values: { f1: 900 },
  criticality_source: null,
  criticality_by: {},
} as never);
export const inner = asset({
  id: "a2",
  parent_id: "a1",
  name: "Spray pump",
  code: "AST-0002",
});
export const spare = asset({
  id: "a3",
  parent_id: null,
  location_id: "l4",
  name: "Old boiler",
  code: null,
  state: "retired",
});
export const assets = buildAssetTree(placeRows(), [tank, inner, spare]);
export const tankType = {
  id: "t1",
  name: "Tank",
  drawing: null,
  archivedAt: null,
  defaults: null,
  removedFields: [],
  fields: [
    {
      id: "f1",
      name: "Volume",
      kind: "number",
      unit: "litres",
      required: true,
    },
    { id: "f2", name: "Lined", kind: "boolean", required: false },
  ],
};

export const press = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "Press");
export const labelOf = (part: Part) => String(part.props.label);
export const button = (drawn: Drawn, start: string) => {
  const found = press(drawn).find((p) => labelOf(p).startsWith(start));
  assert.ok(found, `no ${start} in ${press(drawn).map(labelOf).join(" | ")}`);
  return found;
};
export const tap = (drawn: Drawn, start: string) =>
  (button(drawn, start).props.onPress as (() => void) | undefined)?.();
export const input = (drawn: Drawn, label: string) => {
  const found = drawn.parts.find(
    (p) =>
      typeof p.type === "function" &&
      p.type.name === "TextInput" &&
      p.props.accessibilityLabel === label,
  );
  assert.ok(found, `no box ${label}`);
  return found;
};
export const write = (drawn: Drawn, label: string, text: string) =>
  (input(drawn, label).props.onChangeText as (text: string) => void)(text);
