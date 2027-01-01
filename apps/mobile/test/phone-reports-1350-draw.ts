import { readFileSync } from "node:fs";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import * as chartMarks from "@hum/session/chart-marks";
import * as overviewDates from "@hum/session/report-overview-dates";
import { humTheme } from "@hum/tokens";
import * as chartScope from "../src/ask/chart-scope.ts";
import * as typeCopy from "../src/asset-types/copy.ts";
import * as dateField from "../src/auth/date-field.ts";
import * as fieldLook from "../src/auth/look.ts";
import { authorColor } from "../src/charts/author-color.ts";
import * as plot from "../src/charts/plot.ts";
import * as comparisonCopy from "../src/pm-compliance/comparison-copy.ts";
import * as complianceText from "../src/pm-compliance/copy.ts";
import * as historyCopy from "../src/pm-compliance/history-copy.ts";
import * as complianceModel from "../src/pm-compliance/model.ts";
import * as pmPageModel from "../src/pm-compliance/page-model.ts";
import * as trendMarks from "../src/pm-compliance/trend-marks.ts";
import * as contents from "../src/pms/contents.ts";
import { reasonProblemText } from "../src/pms/state-controls.ts";
import { buttonLook, choiceLook, switchLook } from "../src/primitives.ts";
import * as insightModel from "../src/reports/chart-insight-model.ts";
import * as combinedModel from "../src/reports/combined-report-model.ts";
import * as costWords from "../src/reports/cost-copy.ts";
import * as customModel from "../src/reports/custom-report-model.ts";
import * as customStore from "../src/reports/custom-report-store.ts";
import * as exporting from "../src/reports/export-report.ts";
import * as overviewCopy from "../src/reports/overview-copy.ts";
import * as overviewModel from "../src/reports/overview-model.ts";
import * as overviewStore from "../src/reports/overview-store.ts";
import * as viewsModel from "../src/reports/views-model.ts";
import { tabLabels } from "../src/shell/copy.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import * as states from "../src/shell/states-model.ts";
import { noConnection } from "../src/sites/copy.ts";
import {
  codeOf,
  metaLine,
  metaStacks,
  unbroken,
} from "../src/work-orders/model.ts";
import { type Look, stage } from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";

// Draws Reports and PM compliance from their shipped source, with the shared
// parts drawn too. The store answers as it would; only the phone is a stand-in.

const more = [
  "work-orders/blocks.tsx",
  "work-orders/MetaLine.tsx",
  "work-orders/WeekLockSheets.tsx",
  "asset-types/ui.tsx",
  "audit/ui.tsx",
  "auth/ui.tsx",
  "auth/DateField.tsx",
  "charts/ChartPlot.tsx",
  "charts/FigureRows.tsx",
  "charts/LineChart.tsx",
  "charts/scrub.ts",
  "pms/PmPages.tsx",
  "pms/PmSwitchSheet.tsx",
  "pm-compliance/CycleTimeline.tsx",
  "pm-compliance/PeriodComparison.tsx",
  "pm-compliance/PeriodFigures.tsx",
  "pm-compliance/PmComplianceScreens.tsx",
  "pm-compliance/PmExceptionSheet.tsx",
  "pm-compliance/PmPageCards.tsx",
  "pm-compliance/PmPageLists.tsx",
  "pm-compliance/PmPageParts.tsx",
  "pm-compliance/RecoveryPlanSection.tsx",
  "pm-compliance/RecoveryPlanSheet.tsx",
  "pm-compliance/SaveViewSheet.tsx",
  "reports/ArrangeSheet.tsx",
  "reports/ChartInsight.tsx",
  "reports/CombinedReports.tsx",
  "reports/CustomReportChart.tsx",
  "reports/CustomReportControls.tsx",
  "reports/ReportLibrarySection.tsx",
  "reports/ReportParts.tsx",
  "reports/TrendChart.tsx",
  "reports/ViewsSheet.tsx",
  "shell/ChartStep.tsx",
  "shell/action-button.tsx",
  "shell/parts.tsx",
  "shell/pinned-bar.tsx",
  "shell/states.tsx",
];

/** What a person types in: its lines, or its placeholder. */
function TextInput(props: Record<string, unknown>) {
  const value = String(props.value ?? "");
  return h("View", {
    testID: "input",
    accessible: true,
    accessibilityLabel: `${props.accessibilityLabel} = ${
      value || `(${props.placeholder ?? ""})`
    }${props.editable === false ? " dimmed" : ""}`,
    style: props.style,
    children: h("View", { style: { height: 22 } }),
  });
}

/** The iPhone's own date picker. */
export function DateTimePicker(props: Record<string, unknown>) {
  return h("View", { ...props, style: { height: 320 } });
}
/** The dates Android was asked to choose from in its own dialog, newest last. */
export const dialogs: Record<string, unknown>[] = [];

/** Where a page or a sheet was sent to, newest last. */
export const scrolls: { x?: number; y?: number; animated?: boolean }[] = [];
function ScrollView({
  ref,
  contentContainerStyle: style,
  children,
  ...props
}: Record<string, unknown>) {
  const inner = { current: null };
  if (ref)
    (ref as { current: unknown }).current = {
      getInnerViewRef: () => inner.current,
      scrollTo: (to: { x?: number; y?: number }) => scrolls.push(to),
      scrollToEnd: () => scrolls.push({ y: Number.POSITIVE_INFINITY }),
    };
  return h("View", {
    ...props,
    children: h("View", { ref: inner, style, children }),
  });
}

/** What the phone asked in its own dialog, newest last. */
export const alerts: {
  title: string;
  buttons: { text: string; onPress?: () => void }[];
}[] = [];

const passes = ({ children }: { children?: unknown }) => children ?? null;
const host = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) => h("View", props),
  })[name];
/** An SVG mark, listed with its props and drawn as nothing. */
const mark = (name: string) =>
  ({
    [name]: () => h("View", { style: { position: "absolute" } }),
  })[name];

/** A sheet of the phone's own, drawn only while it is up. */
function Modal({ visible = true, children }: Record<string, unknown>) {
  return visible ? h("View", { style: { flex: 1 }, children }) : null;
}
function Switch(props: Record<string, unknown>) {
  return h("Press", {
    label: props.accessibilityLabel,
    state: { checked: props.value, disabled: props.disabled },
    onPress: () =>
      (props.onValueChange as ((on: boolean) => void) | undefined)?.(
        !props.value,
      ),
    children: h("View", { style: { width: 51, height: 31 } }),
  });
}

let made = 0;
/** A number a file shares with another, as shipped. */
const numberIn = (file: string, name: string) => {
  const source = readFileSync(
    new URL(`../src/${file}`, import.meta.url),
    "utf8",
  );
  const found = source.match(new RegExp(`const ${name} = (\\d+);`))?.[1];
  if (!found) throw new Error(`no ${name} in ${file}`);
  return Number(found);
};
const base = {
  // A pushed page is as wide as the phone.
  StyleSheet: {
    absoluteFill: { position: "absolute", left: 0, right: 0, top: 0 },
    hairlineWidth: 0.5,
  },
  ...session,
  ...chartMarks,
  ...typeCopy,
  ...fieldLook,
  ...dateField,
  ...states,
  ...contents,
  ...exporting,
  ...overviewCopy,
  ...overviewDates,
  ...overviewModel,
  ...overviewStore,
  ...viewsModel,
  ...insightModel,
  ...combinedModel,
  ...costWords,
  ...customModel,
  ...customStore,
  ...complianceText,
  ...comparisonCopy,
  ...historyCopy,
  ...trendMarks,
  ...complianceModel,
  ...pmPageModel,
  dueKey: (...of: unknown[]) => JSON.stringify(of),
  PM_SCOPE: ["asset", "location"],
  PM_WITHIN: ["crew", "plan"],
  reasonProblemText,
  ...plot,
  authorColor,
  ...chartScope,
  buttonLook,
  choiceLook,
  switchLook,
  t,
  tabLabels,
  filterOptions,
  codeOf,
  metaLine,
  metaStacks,
  unbroken,
  words: session.pmRecoveryPlanCopy,
  choiceValue: (value: string | null | undefined) =>
    value === undefined ? "keep" : (value ?? "none"),
  choiceOf: (value: string) =>
    value === "keep" ? undefined : value === "none" ? null : value,
  noConnection,
  newDeviceId: () =>
    `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`,
  // The const values of the drawn files.
  noStore: { subscribe: () => () => {}, version: () => 0 },
  LEFT_OUT: ["paused", "switched_off"],
  KEEP: "keep",
  NONE: "none",
  ANY: "",
  PUBLISHED: "",
  ALL: "all",
  FIRST_REPORTS: 10,
  FIRST_ROWS: numberIn("reports/CustomReportChart.tsx", "FIRST_ROWS"),
  EARLIER: "5 4",
  SO_FAR: "2 3",
  DATE: 88,
  CHEVRON: 14,
  strokes: "M0 6L6 0",
  inset: 8,
  Fragment: "Fragment",
  RevealField: "reveal",
  TextScaleOverride: "scale",
  createContext: () => ({ Provider: passes }),
  useContext: (context: string) =>
    context === "reveal" ? () => {} : context === "scale" ? undefined : {},
  useSyncExternalStore: (_: unknown, version: () => number) => version(),
  BarScope: { Provider: passes },
  Keyboard: {
    dismiss: () => {},
    isVisible: () => false,
    addListener: () => ({ remove: () => {} }),
  },
  AppState: {
    currentState: "active",
    addEventListener: () => ({ remove() {} }),
  },
  useFormLook: () => fieldLook.formLook(false),
  useBottomInset: () => 34,
  useBack: () => {},
  useKeyboardShown: () => false,
  useReducedMotion: () => true,
  TextInput,
  ScrollView,
  Modal,
  Switch,
  ChosenMark: () => null,
  Screen: (props: Record<string, unknown>) => h("View", props),
  AndroidModalFrame: passes,
  SafeAreaProvider: passes,
  SafeAreaView: "View",
  KeyboardRoom: host("KeyboardRoom"),
  // The shipped one measures against a keyboard no test has. `most: 1` shows
  // where a field is held to what fits, and how little it may be given.
  FieldWithLine: ({
    line,
    children,
  }: {
    line: boolean;
    children: (field: object) => unknown;
  }) => children(line ? { most: 1, onSelectionChange: () => {} } : {}),
  KeyboardAvoidingView: host("KeyboardAvoidingView"),
  DateTimePicker,
  DateTimePickerAndroid: {
    open: (asked: Record<string, unknown>) => dialogs.push(asked),
  },
  Animated: { View: "View" },
  AccessibilityInfo: {
    announceForAccessibility: () => {},
    sendAccessibilityEvent: () => {},
    setAccessibilityFocus: () => {},
  },
  Alert: {
    alert: (
      title: string,
      _: unknown,
      buttons: { text: string; onPress?: () => void }[],
    ) => alerts.push({ title, buttons }),
  },
  GestureDetector: ({ children }: { children?: unknown }) =>
    h("View", { testID: "gesture", children }),
  usePanGesture: (config: object) => config,
  useTapGesture: (config: object) => config,
  useCompetingGestures: (...gestures: object[]) => gestures,
  useSharedValue: (value: unknown) => ({
    get: () => value,
    set: (next: unknown) => {
      value = next;
    },
  }),
  scheduleOnRN: (run: (at: number) => void, at: number) => run(at),
  Svg: ({ width, height, children }: Record<string, unknown>) =>
    h("View", { testID: "Svg", style: { width, height }, children }),
  Defs: host("Defs"),
  G: host("G"),
  Pattern: host("Pattern"),
  Path: mark("Path"),
  Circle: mark("Circle"),
  Rect: mark("Rect"),
  Line: mark("Line"),
};

/** A file's own `const` numbers the drawing needs, which differ per file. */
const own: Record<string, Record<string, unknown>> = {
  "reports/CustomReportScreen.tsx": { plotHeight: 160 },
};

const near = (one: string, other: string) =>
  one.split("/")[0] === other.split("/")[0];

export const at = (
  file: string,
  name: string,
  look: Look = {},
  extra: Record<string, unknown> = {},
): ((props: Record<string, unknown>) => Drawn) =>
  stage(file, name, {
    ...look,
    // Two folders each have a `TrendFigures`: a page draws its own folder's.
    more: [
      ...more
        .filter((each) => each !== file)
        .sort((a, b) => Number(near(b, file)) - Number(near(a, file))),
      ...(look.more ?? []),
    ],
    extra: {
      ...base,
      Platform: { OS: look.platform ?? "ios" },
      colors: humTheme[look.scheme ?? "light"],
      ...own[file],
      ...extra,
    },
  });

export const settle = async () => {
  for (let turns = 0; turns < 6; turns += 1)
    await new Promise((done) => setImmediate(done));
};
