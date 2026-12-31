import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { assetPicture, humTheme, spacing } from "@hum/tokens";
import * as agentsApiModule from "../src/agents/api.ts";
import * as agentsCopy from "../src/agents/copy.ts";
import * as agentsModel from "../src/agents/model.ts";
import * as aiApiModule from "../src/ai/api.ts";
import * as aiCopyModule from "../src/ai/copy.ts";
import * as aiModel from "../src/ai/model.ts";
import * as typesApi from "../src/asset-types/api.ts";
import { type KeyValue, typesCache } from "../src/asset-types/cache.ts";
import * as typeCopy from "../src/asset-types/copy.ts";
import * as defaultPms from "../src/asset-types/default-pms.ts";
import * as typeForm from "../src/asset-types/form.ts";
import * as typeList from "../src/asset-types/list.ts";
import * as typePageModel from "../src/asset-types/page.ts";
import * as dateField from "../src/auth/date-field.ts";
import * as fieldLook from "../src/auth/look.ts";
import * as labourApiModule from "../src/labour/api.ts";
import * as peopleCopy from "../src/people/copy.ts";
import * as peopleModel from "../src/people/model.ts";
import { calendarDay } from "../src/pm-compliance/model.ts";
import { pmCopy } from "../src/pms/copy.ts";
import { tabLabels } from "../src/shell/copy.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import { touchTarget } from "../src/shell/layout.ts";
import * as states from "../src/shell/states-model.ts";
import { sitesApi } from "../src/sites/api.ts";
import * as sitesCopy from "../src/sites/copy.ts";
import { RETRY_MS, sitesStatus } from "../src/sites/list.ts";
import { type Look, mountPart } from "./draw-part.ts";
import { heard, isPress, tap, typeIn } from "./phone-requests-1358-draw.ts";
import { type Drawn, h, sheetLeaving } from "./render-bar.ts";

// Draws the settings screens (asset types, agents, AI, labour) from their
// shipped source with the shared parts drawn too. Their own API clients send;
// only Hum's answers and the phone itself are stand-ins.

const more = [
  "agents/ui.tsx",
  "ai/AiSettingsScreen.tsx",
  "asset-types/CriticalitySheet.tsx",
  "asset-types/DefaultPmSheet.tsx",
  "asset-types/DefaultPmsSection.tsx",
  "asset-types/FieldSheet.tsx",
  "asset-types/NewTypeSheet.tsx",
  "asset-types/RemoveDefaultPmSheet.tsx",
  "asset-types/RemoveFieldSheet.tsx",
  "asset-types/TypeScreen.tsx",
  "asset-types/TypeSubPages.tsx",
  "asset-types/failed-save.ts",
  "asset-types/ui.tsx",
  "audit/ui.tsx",
  "auth/DateField.tsx",
  "auth/Picker.tsx",
  "auth/ui.tsx",
  "locations/LocationRow.tsx",
  "people/ui.tsx",
  "shell/DetentSheet.tsx",
  "shell/SiteSheet.tsx",
  "shell/action-button.tsx",
  "shell/parts.tsx",
  "shell/pinned-bar.tsx",
  "shell/states.tsx",
  "work-orders/blocks.tsx",
];

/** What a person types in: its lines, or its placeholder. */
export function TextInput(props: Record<string, unknown>) {
  const value = String(props.value ?? "");
  return h("View", {
    ...props,
    testID: "input",
    accessible: true,
    accessibilityLabel: `${props.accessibilityLabel} = ${
      value || `(${props.placeholder ?? ""})`
    }${props.editable === false ? " dimmed" : ""}`,
    children: h("View", { style: { height: 22 } }),
  });
}

/** Where a page or a sheet was sent to, newest last. */
export const scrolls: { x?: number; y?: number; animated?: boolean }[] = [];
function ScrollView({
  ref,
  contentContainerStyle: style,
  children,
  ...props
}: Record<string, unknown>) {
  if (ref)
    (ref as { current: unknown }).current = {
      scrollTo: (to: { x?: number; y?: number }) => scrolls.push(to),
      getInnerViewRef: () => null,
      scrollToEnd: () => scrolls.push({ y: Number.POSITIVE_INFINITY }),
    };
  return h("View", { ...props, children: h("View", { style, children }) });
}

/** The field a form went to for its problem, newest last. */
export const wentTo: (string | undefined)[] = [];
const useProblemFocus = () => ({
  scroll: { current: null },
  input: (field: string) => `at ${field}`,
  choice: (field: string) => `at ${field}`,
  focus: (field?: string) => void wentTo.push(field),
});

type Choice = { text: string; style?: string; onPress?: () => void };
/** What the phone asked in its own dialog or action sheet, newest last. */
export const asked: { title: string; body?: string; choices: Choice[] }[] = [];
/** The choice the phone offered, pressed. */
export const answer = (text: string) => {
  const choice = asked.at(-1)?.choices.find((c) => c.text === text);
  if (!choice)
    throw new Error(
      `no "${text}" in ${asked
        .at(-1)
        ?.choices.map((c) => c.text)
        .join(", ")}`,
    );
  choice.onPress?.();
};

/** What was said out loud, newest last. */
export const announced: string[] = [];

const passes = ({ children }: { children?: unknown }) => children ?? null;
const host = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) => h("View", props),
  })[name];
/** Another lane's block on these pages: its place only. */
const elsewhere = (name: string) =>
  ({
    [name]: () =>
      h("View", {
        accessible: true,
        accessibilityLabel: `<${name}>`,
        style: { height: 48 },
      }),
  })[name];
/** A drawing, listed with its props and drawn as nothing. */
const mark = (name: string) =>
  ({
    [name]: () => h("View", { style: { position: "absolute" } }),
  })[name];

/** A sheet of the phone's own, drawn only while it is up. */
const SHEET = "(sheet)";
const SHEET_END = "(end)";
function Modal({ visible = true, children }: Record<string, unknown>) {
  return visible
    ? [
        h("View", { accessible: true, accessibilityLabel: SHEET, key: "up" }),
        h("View", { style: { flex: 1 }, children, key: "in" }),
        h("View", { accessible: true, accessibilityLabel: SHEET_END, key: "" }),
      ]
    : null;
}
function Switch(props: Record<string, unknown>) {
  return h("Press", {
    label: props.accessibilityLabel,
    state: { checked: props.value, disabled: props.disabled },
    onPress: () =>
      (props.onValueChange as ((on: boolean) => void) | undefined)?.(
        !props.value,
      ),
    children: h("View", { testID: "switch", style: { width: 51, height: 31 } }),
  });
}

/** The phone's own calendar, open in place on iPhone and over it on Android. */
type Calendar = { onValueChange: (event: object, date: Date) => void };
let calendar: Calendar | null = null;
export const chooseDay = (day: string) => {
  if (!calendar) throw new Error("no calendar is open");
  calendar.onValueChange({}, new Date(`${day}T12:00:00`));
};
function DateTimePicker(props: Calendar) {
  calendar = props;
  return h("View", {
    accessible: true,
    accessibilityLabel: "<calendar>",
    style: { height: 330 },
  });
}

let locked = false;
const setLock = (value: boolean) =>
  function Lock() {
    locked = value;
    return null;
  };
const lock = setLock(true);
const unlock = setLock(false);
const BusyForm = ({
  value,
  children,
}: {
  value: boolean;
  children: unknown;
}) =>
  value
    ? [h(lock, { key: "lock" }), children, h(unlock, { key: "un" })]
    : children;

/** The phone's own store, empty at the start of each screen. */
export const phoneStore = (): KeyValue => {
  const kept = new Map<string, string>();
  return {
    get: (key) => kept.get(key) ?? null,
    set: (key, value) => void kept.set(key, value),
  };
};
let store = phoneStore();
export const useStore = (next: KeyValue) => {
  store = next;
};

const base = {
  StyleSheet: {
    absoluteFill: { position: "absolute", left: 0, right: 0, top: 0 },
    hairlineWidth: 0.5,
  },
  ...session,
  assetPicture,
  ...fieldLook,
  ...dateField,
  ...states,
  ...typesApi,
  ...typeCopy,
  ...defaultPms,
  ...typeForm,
  ...typeList,
  ...typePageModel,
  ...agentsApiModule,
  ...agentsCopy,
  ...agentsModel,
  ...aiApiModule,
  ...aiCopyModule,
  ...aiModel,
  ...labourApiModule,
  peopleScreen: peopleCopy.peopleScreen,
  personScreen: peopleCopy.personScreen,
  siteChips: peopleModel.siteChips,
  activityCopy: typeCopy.activity,
  drawingLabel: (id: string | null) =>
    id === null ? typeCopy.newType.noDrawing : (session.drawingName(id) ?? id),
  pmCopy,
  sitesApi,
  sitesStatus,
  RETRY_MS,
  t,
  tabLabels,
  filterOptions,
  phoneTypesCache: (scope: Parameters<typeof typesCache>[1]) =>
    typesCache(store, scope),
  Fragment: "Fragment",
  RevealField: "reveal",
  TextScaleOverride: "scale",
  createContext: () => ({ Provider: passes }),
  // A scene's own context says what is around it; these are named by a word.
  useContext: (context: string | { current?: unknown }) =>
    typeof context === "object" && "current" in context
      ? context.current
      : context === "reveal"
        ? () => {}
        : context === "scale"
          ? undefined
          : {},
  useSyncExternalStore: (_: unknown, version: () => number) => version(),
  BarScope: { Provider: passes },
  Keyboard: {
    dismiss: () => {},
    isVisible: () => false,
    addListener: () => ({ remove: () => {} }),
  },
  BusyForm,
  useFormLook: () => fieldLook.formLook(locked),
  useBottomInset: () => 34,
  useBack: () => {},
  useKeyboardShown: () => false,
  useReducedMotion: () => true,
  useProblemFocus,
  TextInput,
  ScrollView,
  SheetScrollView: ScrollView,
  Modal,
  Switch,
  ChosenMark: () => null,
  Screen: (props: Record<string, unknown>) => h("View", props),
  SafeAreaProvider: passes,
  ShellProvider: passes,
  SafeAreaView: host("SafeAreaView"),
  AndroidModalFrame: passes,
  KeyboardRoom: host("KeyboardRoom"),
  KeyboardAvoidingView: host("KeyboardAvoidingView"),
  TypeIconSvg: ({ size }: { size: number }) =>
    h("View", { testID: "TypeIconSvg", style: { width: size, height: size } }),
  // A type's own picture: the tile with its icon, hidden from screen readers.
  AssetPicture: ({ slot }: { slot: "plate" }) =>
    h("View", {
      testID: "AssetPicture",
      style: {
        width: assetPicture.native[slot].size,
        height: assetPicture.native[slot].size,
      },
    }),
  DocumentsEntry: elsewhere("DocumentsEntry"),
  AssetTypeSparePartsSection: elsewhere("AssetTypeSparePartsSection"),
  ActivityPanel: elsewhere("ActivityPanel"),
  useRecordActivity: () => ({}),
  activityTabLabel: (label: string) => label,
  Animated: { View: "View" },
  AccessibilityInfo: {
    announceForAccessibility: (text: string) => void announced.push(text),
    sendAccessibilityEvent: () => {},
    setAccessibilityFocus: () => {},
  },
  Alert: {
    alert: (title: string, body: string, choices: Choice[]) =>
      asked.push({ title, body, choices }),
  },
  askRevoke: (
    name: string,
    waiting: number | undefined,
    onRevoke: () => void,
  ) => {
    const words = agentsModel.revokeConfirm(name, waiting);
    asked.push({
      title: words.title,
      body: words.body,
      choices: [
        { text: words.revoke, style: "destructive", onPress: onRevoke },
        { text: words.keep },
      ],
    });
  },
  showDiscardSheet: (body: string, onDiscard: () => void) => {
    assert.ok(!sheetLeaving.now, "asked after the sheet had slid away");
    asked.push({
      title: sitesCopy.discard.title,
      body,
      choices: [
        { text: sitesCopy.discard.keep },
        { text: sitesCopy.discard.discard, onPress: onDiscard },
      ],
    });
  },
  shareTimeSheetCsv: async (csv: string, name: string) =>
    void sent.push({ call: `share ${name}`, body: csv }),
  DateTimePicker,
  DateTimePickerAndroid: {
    open: (props: Calendar) => {
      calendar = props;
    },
  },
  calendarDay,
  // Their files' own consts, which the harness doesn't read.
  fabHeight: touchTarget.android.size + spacing.sm,
  formFields: {
    "field.name": "name",
    "field.kind": "kind",
    "field.unit": "unit",
    "field.options": "choices",
  },
  BLANK: "",
  NONE: "none",
  complete: (draft: unknown) =>
    session.isCriticalityAnswers(draft) ? draft : null,
  Defs: host("Defs"),
  Svg: host("Svg"),
  LinearGradient: host("LinearGradient"),
  Stop: mark("Stop"),
  Rect: mark("Rect"),
  Path: mark("Path"),
};

/** Words two folders both name, from the one the drawn file reads. */
const own: Record<string, Record<string, unknown>> = {
  "asset-types": {
    // The shell has a button of the same name, which the harness reads first.
    Fab: ({ label, onPress }: Record<string, unknown>) =>
      h("Press", { label, onPress, style: { height: 56 } }),
  },
  agents: {
    noConnection: peopleCopy.noConnection,
    loadError: peopleCopy.loadError,
    SKELETON_MS: 300,
  },
  ai: {
    // The shared list of choices, in its own sheet.
    Picker: ({
      visible,
      title,
      options,
      selected,
      labelOf,
      onPick,
    }: Record<string, unknown>) =>
      Modal({
        visible,
        children: [
          h("View", {
            key: "title",
            accessible: true,
            accessibilityRole: "header",
            accessibilityLabel: title,
          }),
          ...(options as string[]).map((option) =>
            h("Press", {
              key: option,
              label: (labelOf as (option: string) => string)(option),
              state: { selected: option === selected },
              onPress: () => (onPick as (option: string) => void)(option),
            }),
          ),
        ],
      }),
    noConnection: sitesCopy.noConnection,
    languages: session.languageOptions(),
    languageValues: session.languageOptions().map((l) => l.value),
  },
  labour: { noConnection: sitesCopy.noConnection },
};

/** What the drawn file says itself wins from another folder's same name. */
const without = (file: string) => {
  const source = readFileSync(
    new URL(`../src/${file}`, import.meta.url),
    "utf8",
  );
  const said = new Set(
    [...source.matchAll(/^(?:export )?function (\w+)/gm)].map((m) => m[1]),
  );
  return Object.fromEntries(
    Object.entries(base).filter(([name]) => !said.has(name)),
  );
};
const near = (one: string, other: string) =>
  one.split("/")[0] === other.split("/")[0];

export const at = (...part: Parameters<typeof mountAt>) =>
  mountAt(...part).draw;

/** `at`, for a test that also closes the screen. */
export const mountAt = (
  file: string,
  name: string,
  look: Look = {},
  extra: Record<string, unknown> = {},
) =>
  mountPart(file, name, {
    ...look,
    more: [
      ...(look.more ?? []),
      ...more
        .filter((each) => each !== file)
        .sort((a, b) => Number(near(b, file)) - Number(near(a, file))),
    ],
    extra: {
      ...without(file),
      Platform: { OS: look.platform ?? "ios" },
      colors: humTheme[look.scheme ?? "light"],
      // iPhone's own action sheet; Android draws its own (`menu.ts`).
      showMenu: (
        title: string,
        actions: readonly { id: string; label: string }[],
        cancel: string,
        onPick: (id: string) => void,
      ) => {
        if (look.platform === "android") return false;
        asked.push({
          title,
          choices: [
            ...actions.map((a) => ({
              text: a.label,
              onPress: () => onPick(a.id),
            })),
            { text: cancel },
          ],
        });
        return true;
      },
      ...own[file.split("/")[0] ?? ""],
      ...extra,
    },
  });

/** The same value made again; a client, all calls, stays as it is. */
const again = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(again);
  if (
    typeof value !== "object" ||
    value === null ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return value;
  const said = Object.entries(value);
  if (said.every(([, one]) => typeof one === "function")) return value;
  return Object.fromEntries(said.map(([name, one]) => [name, again(one)]));
};

export const settle = async () => {
  for (let turns = 0; turns < 8; turns += 1)
    await new Promise((done) => setImmediate(done));
};

/** Hum's answer to one call: a body, or a refusal with its status. */
export type Reply =
  | { body: unknown; status?: number }
  | { csv: string }
  | "unreachable"
  | "waits";
export type Routes = Record<string, Reply | ((body: unknown) => Reply)>;
/** What the phone sent to Hum, newest last. */
export const sent: { call: string; body: unknown }[] = [];

/** Hum at the other end: each `METHOD /path` answers as `routes` says. */
export function answers(routes: Routes) {
  sent.length = 0;
  asked.length = 0;
  announced.length = 0;
  scrolls.length = 0;
  wentTo.length = 0;
  calendar = null;
  globalThis.fetch = (async (input: unknown, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const call = `${init.method ?? "GET"} ${url.pathname}${url.search}`;
    const body =
      typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    if (init.method !== "GET") sent.push({ call, body });
    const route = routes[call];
    if (!route) throw new Error(`no answer for ${call}`);
    const reply = typeof route === "function" ? route(body) : route;
    if (reply === "waits") return new Promise<Response>(() => {});
    if (reply === "unreachable") throw new TypeError("no connection");
    if ("csv" in reply)
      return new Response(reply.csv, {
        headers: { "content-type": "text/csv; charset=utf-8" },
      });
    return Response.json(reply.body, { status: reply.status ?? 200 });
  }) as typeof fetch;
}

/** Invented server and site. Every screen is read at 09:00 on Wed 9 Dec 2026. */
export const SERVER = "https://hum.example";
export const SITE = {
  id: "s-1",
  name: "Dallas Plant 02",
  time_zone: "America/Chicago",
};
export const NOW = Date.parse("2026-12-09T15:00:00.000Z");

/** What the phone asks over the screen, and what Hum was sent. */
const after = () => [
  ...asked.map(
    ({ title, body, choices }) =>
      `? ${[title, body].filter(Boolean).join(" · ")}: ${choices
        .map((c) => c.text)
        .join(" | ")}`,
  ),
  ...sent.map(({ call, body }) => `> ${call} ${JSON.stringify(body)}`),
];

/** The drawing the last screen was read from, for how it looks. */
export const seen: { drawn: Drawn | null } = { drawn: null };

/** What to press: the words on it, or the iPhone's words and Android's. */
export type Tap = string | readonly [ios: string, android: string];

/** Settles between two actions, so a sheet or an answer has landed. */
export function opened(
  file: string,
  name: string,
  look: Look,
  first: Record<string, unknown>,
  extra?: Record<string, unknown>,
) {
  const draw = at(file, name, look, extra);
  const words = (one: Tap) =>
    typeof one === "string" ? one : one[look.platform === "android" ? 1 : 0];
  let props = first;
  const read = () => {
    seen.drawn = draw(props);
    return heard(seen.drawn);
  };
  const act = async (run: (drawn: Drawn) => void) => {
    run(draw(props));
    await settle();
    draw(props);
    await settle();
  };
  const screen = {
    tap: async (...labels: Tap[]) => {
      for (const each of labels) await act((drawn) => tap(drawn, words(each)));
      return screen;
    },
    type: async (label: string, text: string) => {
      await act((drawn) => typeIn(drawn, label, text));
      return screen;
    },
    /** The parts around it say something else now, such as no signal. */
    with: async (now: Record<string, unknown>) => {
      props = { ...props, ...now };
      await act(() => {});
      return screen;
    },
    /** The page behind it draws again: its props equal, but new. */
    redraw: async () => {
      props = again(props) as typeof props;
      await act(() => {});
      return screen;
    },
    /** The last of several buttons said the same, such as a tab and a row. */
    last: async (label: string) => {
      await act((drawn) => {
        const found = drawn.parts.findLast(
          (p) => isPress(p) && p.props.label === label,
        );
        if (!found) throw new Error(`no button ${label}`);
        (found.props.onPress as () => void)();
      });
      return screen;
    },
    drawn: () => draw(props),
    /** What it says, what the phone asks over it and what Hum was sent. */
    says: () => [...read().filter((line) => line !== SHEET_END), ...after()],
    /** The same, for the open sheet alone. */
    sheet: () => {
      const lines = read();
      const from = lines.lastIndexOf(SHEET) + 1;
      if (from === 0) return ["(no sheet)", ...after()];
      return [...lines.slice(from, lines.indexOf(SHEET_END, from)), ...after()];
    },
  };
  return screen;
}
