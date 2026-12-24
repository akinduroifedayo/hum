import { mock } from "node:test";
import { t as mobileWords } from "@hum/i18n/mobile";
import { t as sessionWords } from "@hum/i18n/session";
import * as session from "@hum/session";
import { humTheme } from "@hum/tokens";
import * as typeCopy from "../src/asset-types/copy.ts";
import * as dateField from "../src/auth/date-field.ts";
import * as fieldLook from "../src/auth/look.ts";
import { stockCopy } from "../src/parts/copy.ts";
import { fitCopy } from "../src/parts/fit-copy.ts";
import * as fit from "../src/parts/fit-model.ts";
import * as stock from "../src/parts/model.ts";
import { calendarDay } from "../src/pm-compliance/model.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import * as states from "../src/shell/states-model.ts";
import { type Look, stage } from "./draw-part.ts";
import { heard, holds } from "./phone-requests-1358-draw.ts";
import { type Drawn, h, standInHooks } from "./render-bar.ts";
import { stylesOf } from "./yoga-style.ts";

// Draws the parts and stock screens from their shipped source, with the shared
// parts drawn too, on one invented day.

// Nothing drawn here is ever closed, so no clock may keep this file running.
mock.timers.enable({
  apis: ["Date", "setInterval"],
  now: new Date("2026-12-10T15:00:00Z"),
});

const more = [
  "parts/PartRecordView.tsx",
  "parts/PartIssues.tsx",
  "parts/SerialSpares.tsx",
  "parts/SerialRepair.tsx",
  "parts/PartMovementActivity.tsx",
  "parts/OpeningBalanceActivity.tsx",
  "parts/StockTargetSuggestion.tsx",
  "parts/Transfers.tsx",
  "parts/VendorOffers.tsx",
  "parts/VendorEditor.tsx",
  "parts/BinCountSheet.tsx",
  "parts/vendor-controls.tsx",
  "parts/facts.tsx",
  "parts/scan-sheet.tsx",
  "asset-types/ui.tsx",
  "audit/ui.tsx",
  "auth/ui.tsx",
  "auth/DateField.tsx",
  "shell/pinned-bar.tsx",
  "shell/states.tsx",
  "shell/SiteSheet.tsx",
];

/** What a person types in, and what it says while it is empty. */
export function TextInput(props: Record<string, unknown>) {
  const label = props.accessibilityLabel ?? props.placeholder;
  const value = String(props.value ?? "");
  const hint = props.placeholder === label ? "" : (props.placeholder ?? "");
  standInHooks.useEffect(() => {
    const ref = props.ref as { current: unknown } | undefined;
    if (ref) ref.current = { focus: () => focused.push(String(label)) };
  });
  return h("View", {
    testID: "input",
    accessible: true,
    accessibilityLabel: `${label} = ${value || `(${hint})`}${
      props.editable === false ? " dimmed" : ""
    }`,
    style: props.style,
    children: h("View", { style: { height: 22 } }),
  });
}
/** The fields that were given the cursor, newest last. */
export const focused: string[] = [];

function ScrollView({
  ref,
  contentContainerStyle: style,
  children,
  ...props
}: Record<string, unknown>) {
  if (ref) (ref as { current: unknown }).current = { scrollTo: () => {} };
  return h("View", { ...props, children: h("View", { style, children }) });
}

/**
 * React Native's own button: it says its state under another name, and the
 * words inside it when it has no label of its own.
 */
const Pressable = (props: Record<string, unknown>) =>
  h("Pressable", {
    ...props,
    accessibilityLabel:
      props.accessibilityLabel ?? (wordsIn(props) || undefined),
    state: props.accessibilityState,
  });
const wordsIn = (el: unknown): string =>
  Array.isArray(el)
    ? el.map(wordsIn).join("")
    : typeof el === "string" || typeof el === "number"
      ? String(el)
      : el && typeof el === "object"
        ? "props" in el
          ? wordsIn(el.props)
          : "children" in el
            ? wordsIn(el.children)
            : ""
        : "";

let sheets = 0;
/** A sheet, with a number of its own for as long as it stays open. */
function Modal({ visible, children, ...props }: Record<string, unknown>) {
  const [nativeID] = standInHooks.useState(() => `sheet ${++sheets}`);
  return visible === false
    ? null
    : h("View", { ...props, nativeID, testID: "sheet", children });
}

/** The one time written the way this machine writes it. */
const inspected = () => new Date("2026-12-09T15:30:00Z").toLocaleString();

/** The newest sheet alone while one is open, or the page. */
export function inFront(drawn: Drawn): Drawn {
  const sheet = drawn.parts.findLast(
    (p) => p.type === "View" && p.props.testID === "sheet",
  );
  return sheet
    ? { ...drawn, parts: drawn.parts.filter((p) => holds(sheet.path, p.path)) }
    : drawn;
}

/** What a screen reader hears: only the newest sheet while one is open. */
export const said = (drawn: Drawn): string[] =>
  heard(inFront(drawn)).map((line) =>
    line.replace(inspected(), "9 December, 09:30"),
  );

function Switch(props: Record<string, unknown>) {
  return h("Press", {
    label: props.accessibilityLabel,
    state: { checked: props.value, disabled: props.disabled },
    onPress: () => (props.onValueChange as (on: boolean) => void)(!props.value),
  });
}

/** The camera, which reads one label when it is pressed. */
function ScanScreen(props: {
  resolve: (value: string) => Promise<unknown>;
  onClose: () => void;
  onTypeInstead: () => void;
}) {
  return [
    h("Press", { label: "(camera)", onPress: () => props.resolve(scanned.at) }),
    h("Press", { label: "(type instead)", onPress: props.onTypeInstead }),
    h("Press", { label: "(close camera)", onPress: props.onClose }),
  ];
}
/** What the camera reads next. */
export const scanned = { at: "" };

const host = (name: string) =>
  Object.defineProperty(
    (props: Record<string, unknown>) => h("View", props),
    "name",
    { value: name },
  );
const passes = ({ children }: { children?: unknown }) => children ?? null;
const says = (words: string) => () =>
  h("HumText", { type: "body", children: words });

type Listener = () => void;
const base = {
  ...typeCopy,
  ...session,
  ...stock,
  ...fit,
  ...fieldLook,
  ...dateField,
  ...states,
  // One word reader for both lists of words.
  t: (key: string, values?: object) =>
    (
      (key.startsWith("session.") ? sessionWords : mobileWords) as (
        key: string,
        values?: object,
      ) => string
    )(key, values),
  stockCopy,
  fitCopy,
  calendarDay,
  filterOptions,
  vendorStyles: stylesOf("parts/vendor-controls.tsx", "vendorStyles"),
  newDeviceId: () => "d0000000-0000-4000-8000-000000000001",
  useRecordActivity: (access: unknown) => ({
    thread: access ? {} : null,
    count: access ? 3 : 0,
  }),
  activityTabLabel: () => "Activity",
  ActivityPanel: says("(changes to the record)"),
  DocumentsEntry: says("(documents)"),
  useReducer: <S, A>(
    reduce: (state: S, action: A) => S,
    from: unknown,
    init?: (from: unknown) => S,
  ) => {
    const [state, set] = standInHooks.useState(() =>
      init ? init(from) : from,
    ) as [S, (next: (old: S) => S) => void];
    return [state, (action: A) => set((old) => reduce(old, action))];
  },
  useEffectEvent: (run: (...args: unknown[]) => unknown) => {
    const held = standInHooks.useRef(run) as { current: typeof run };
    held.current = run;
    return (...args: unknown[]) => held.current(...args);
  },
  useSyncExternalStore: (
    subscribe: (listener: Listener) => () => void,
    read: () => unknown,
  ) => {
    const [, set] = standInHooks.useState(0) as [
      number,
      (next: (n: number) => number) => void,
    ];
    standInHooks.useEffect(
      () => subscribe(() => set((n) => n + 1)),
      [subscribe],
    );
    return read();
  },
  AppState: {
    currentState: "active",
    addEventListener: () => ({ remove: () => {} }),
  },
  Keyboard: {
    dismiss: () => {},
    isVisible: () => false,
    addListener: () => ({ remove: () => {} }),
  },
  BusyForm: passes,
  useFormLook: () => fieldLook.formLook(false),
  RevealField: "reveal",
  TextScaleOverride: "scale",
  useContext: (context: string) =>
    context === "reveal" ? () => {} : context === "scale" ? undefined : {},
  BarScope: { Provider: passes },
  useBottomInset: () => 34,
  useBack: () => {},
  useKeyboardShown: () => false,
  useSegmentStack: () => false,
  useMotion: () => ({ reduced: true }),
  TextInput,
  ScrollView,
  Pressable,
  Modal,
  Switch,
  ScanScreen,
  Screen: host("Screen"),
  KeyboardRoom: host("KeyboardRoom"),
  KeyboardAvoidingView: host("KeyboardAvoidingView"),
  Animated: { View: "View" },
  SafeAreaProvider: passes,
  SafeAreaView: "View",
  AndroidModalFrame: passes,
  DetentSheet: Modal,
  SheetInsets: passes,
  SheetScrollView: ScrollView,
  SheetFirstField: passes,
  SheetFieldGroup: host("SheetFieldGroup"),
  DateTimePicker: host("DateTimePicker"),
  DateTimePickerAndroid: { open: () => {} },
};

export type Screen = {
  /** Draws it, and again after each answer, until nothing changes any more. */
  show: (props?: Record<string, unknown>) => Promise<Drawn>;
  /** What is on screen now, before any answer that is still on its way. */
  now: (props?: Record<string, unknown>) => Drawn;
};

export type At = (
  file: string,
  name: string,
  props: Record<string, unknown>,
  look?: Look,
) => Screen;

/** A screen of `src/parts/<file>.tsx`, kept on the phone with its state. */
export const at: At = (file, name, first, look = {}) => {
  let props = first;
  const drawn = stage(`parts/${file}.tsx`, name, {
    ...look,
    more,
    extra: {
      ...base,
      Platform: { OS: look.platform ?? "ios" },
      colors: humTheme[look.scheme ?? "light"],
      ...look.extra,
    },
  });
  const now = (next: Record<string, unknown> = {}) => {
    props = { ...props, ...next };
    return drawn(props);
  };
  return {
    now,
    async show(next) {
      let last = now(next);
      for (let i = 0; i < 6; i++) {
        await new Promise(setImmediate);
        last = now();
      }
      return last;
    },
  };
};
