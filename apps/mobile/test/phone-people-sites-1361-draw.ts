import { readFileSync } from "node:fs";
import { mock } from "node:test";
import { t as mobileWords } from "@hum/i18n/mobile";
import { t as sessionWords } from "@hum/i18n/session";
import * as session from "@hum/session";
import * as humTokens from "@hum/tokens";
import ts from "typescript";
import { kindFilter } from "../src/agents/copy.ts";
import { filterAgents, mayOpenAgent } from "../src/agents/model.ts";
import * as typeCopy from "../src/asset-types/copy.ts";
import { firstRun } from "../src/auth/copy.ts";
import * as dateField from "../src/auth/date-field.ts";
import * as zones from "../src/auth/first-run.ts";
import * as fieldLook from "../src/auth/look.ts";
import * as limits from "../src/backlog/limits.ts";
import * as addForm from "../src/people/add-form.ts";
import * as peopleCopy from "../src/people/copy.ts";
import * as people from "../src/people/model.ts";
import { pmCopy } from "../src/pms/copy.ts";
import * as pms from "../src/pms/model.ts";
import { segmentedLook } from "../src/primitives.ts";
import * as shellCopy from "../src/shell/copy.ts";
import * as detent from "../src/shell/detent-sheet.ts";
import * as layoutOf from "../src/shell/layout.ts";
import * as sheetRows from "../src/shell/sheet.ts";
import * as states from "../src/shell/states-model.ts";
import * as siteCopy from "../src/sites/copy.ts";
import * as siteForm from "../src/sites/form.ts";
import * as siteList from "../src/sites/list.ts";
import { type Look, mountPart } from "./draw-part.ts";
import { heard, holds } from "./phone-requests-1358-draw.ts";
import { type Drawn, h, mount, standInHooks } from "./render-bar.ts";

// Draws the people, sites and More screens from their shipped source, with the
// shared parts drawn too, on one invented day.

// Nothing drawn here is ever closed, so no clock may keep this file running.
mock.timers.enable({
  apis: ["Date", "setInterval", "setTimeout"],
  now: new Date("2026-12-10T15:00:00Z"),
});
// A person's lock and a link's end are said in the phone's own time.
process.env.TZ = "America/Chicago";

const shared = [
  "asset-types/ui.tsx",
  "audit/ui.tsx",
  "auth/ui.tsx",
  "auth/DateField.tsx",
  "shell/pinned-bar.tsx",
  "shell/states.tsx",
  "shell/SiteSheet.tsx",
  "shell/LocalList.tsx",
];
const folders = {
  people: [
    "people/ui.tsx",
    "people/PeopleScreen.tsx",
    "people/PersonScreen.tsx",
    "people/RolesSheet.tsx",
    "people/AddPersonSheet.tsx",
    "people/PersonAdded.tsx",
    "people/RolesMatrix.tsx",
    "people/GuestEndDate.tsx",
    "people/useMailOn.ts",
  ],
  sites: [
    "sites/SitesScreen.tsx",
    "sites/SiteForm.tsx",
    "pms/SiteTolerance.tsx",
    "backlog/SiteLimits.tsx",
  ],
  shell: ["shell/GuestAccount.tsx"],
};

const emitted = new Map<string, string>();
/** `const <name> = …` of a file as plain JS; each is read and transpiled once. */
function constSource(file: string, wanted: string): string {
  const key = `${file}#${wanted}`;
  const had = emitted.get(key);
  if (had !== undefined) return had;
  const text = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const tree = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let found: ts.Expression | undefined;
  const look = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText() === wanted &&
      node.initializer
    )
      found ??= node.initializer;
    else ts.forEachChild(node, look);
  };
  look(tree);
  if (!found) throw new Error(`${file}: no const ${wanted}`);
  const js = ts
    .transpileModule(`(${found.getText()})`, {
      fileName: "const.tsx",
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
      },
    })
    .outputText.replace(/^"use strict";/, "")
    .trim()
    .replace(/;$/, "");
  emitted.set(key, js);
  return js;
}

/** `const <name> = …` of a file, as it ships, worked out with `names`. */
function constOf(
  file: string,
  wanted: string,
  names: Record<string, unknown> = {},
): unknown {
  const js = constSource(file, wanted);
  const scope = new Proxy(names, {
    has: (_, key) => typeof key === "string" && !(key in globalThis),
    get: (all, key) => {
      if (typeof key !== "string") return undefined;
      if (key in all) return all[key];
      throw new Error(`${file}: ${wanted} uses ${key}, which has no stand-in`);
    },
  });
  return new Function("names", `with (names) { return ${js}; }`)(scope);
}

/** What a person types in, and what it says while it is empty. */
function TextInput(props: Record<string, unknown>) {
  const label = props.accessibilityLabel ?? props.placeholder;
  const value = String(props.value ?? "");
  const hint = props.placeholder === label ? "" : (props.placeholder ?? "");
  standInHooks.useEffect(() => {
    const ref = props.ref as { current: unknown } | undefined;
    if (ref) ref.current = { focus: () => {} };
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

function ScrollView({
  ref,
  contentContainerStyle: style,
  children,
  ...props
}: Record<string, unknown>) {
  if (ref)
    (ref as { current: unknown }).current = {
      scrollTo: () => {},
      scrollToEnd: () => {},
    };
  return h("View", { ...props, children: h("View", { style, children }) });
}

/** React Native's own button, which says its state under another name. */
const Pressable = (props: Record<string, unknown>) =>
  h("Pressable", { ...props, state: props.accessibilityState });

let sheets = 0;
/** A sheet, with a number of its own for as long as it stays open. */
function Modal({ visible, children, ...props }: Record<string, unknown>) {
  const [nativeID] = standInHooks.useState(() => `sheet ${++sheets}`);
  return visible === false
    ? null
    : h("View", { ...props, nativeID, testID: "sheet", children });
}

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
export const said = (drawn: Drawn): string[] => heard(inFront(drawn));

function Switch(props: Record<string, unknown>) {
  return h("Press", {
    label: props.accessibilityLabel,
    state: { checked: props.value, disabled: props.disabled },
    onPress: () => (props.onValueChange as (on: boolean) => void)(!props.value),
  });
}

/** The list a person picks one from: the first few of its rows. */
function Picker(props: {
  visible: boolean;
  title: string;
  options: readonly string[];
  selected: string;
  labelOf?: (option: string) => string;
  onPick: (option: string) => void;
  onClose: () => void;
}) {
  if (!props.visible) return null;
  const at = Math.max(0, props.options.indexOf(props.selected));
  return h(Modal, {
    children: [
      h("HumText", {
        type: "body",
        accessibilityRole: "header",
        children: props.title,
      }),
      ...props.options.slice(Math.max(0, at - 1), at + 3).map((option) =>
        h("Press", {
          key: option,
          label: props.labelOf?.(option) ?? option,
          state: { selected: option === props.selected },
          onPress: () => props.onPick(option),
        }),
      ),
      h("Press", { label: "(close list)", onPress: props.onClose }),
    ],
  });
}

/** An agent's row; the agent screens have tests of their own. */
function AgentRowView(props: { row: { name: string }; onPress?: () => void }) {
  return h("Press", {
    label: `(agent) ${props.row.name}`,
    onPress: props.onPress,
  });
}

/** What was handed to the phone's share sheet, newest last. */
export const shares: string[] = [];
/** The questions before typed words are thrown away, newest last. */
export const asked: { message: string; discard: () => void }[] = [];

const host = (name: string) =>
  Object.defineProperty(
    (props: Record<string, unknown>) => h("View", props),
    "name",
    { value: name },
  );
const passes = ({ children }: { children?: unknown }) => children ?? null;
const says = (words: string) => () =>
  h("HumText", { type: "body", children: words });

const base = {
  ...typeCopy,
  ...session,
  ...fieldLook,
  ...dateField,
  ...states,
  ...zones,
  ...pms,
  ...limits,
  firstRun,
  pmCopy,
  segmentedLook,
  // A page fills the phone from side to side.
  StyleSheet: {
    absoluteFill: { position: "absolute", left: 0, right: 0, top: 0 },
    hairlineWidth: 0.5,
  },
  // One word reader for both lists of words.
  t: (key: string, values?: object) =>
    (
      (key.startsWith("session.") ? sessionWords : mobileWords) as (
        key: string,
        values?: object,
      ) => string
    )(key, values),
  AccessibilityInfo: {
    setAccessibilityFocus: () => {},
    sendAccessibilityEvent: () => {},
    announceForAccessibility: () => {},
  },
  Alert: {
    alert: () => {},
  },
  Share: {
    share: async ({ message }: { message: string }) => {
      shares.push(message);
      return { action: "sharedAction" };
    },
    sharedAction: "sharedAction",
    dismissedAction: "dismissedAction",
  },
  showDiscardSheet: (message: string, discard: () => void) =>
    asked.push({ message, discard }),
  useRecordActivity: (access: unknown) => ({
    thread: access ? {} : null,
    count: access ? 3 : 0,
  }),
  activityTabLabel: () => "Activity",
  ActivityPanel: says("(changes to the record)"),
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
  ShellProvider: passes,
  useBottomInset: () => 34,
  useBack: () => {},
  useKeyboardShown: () => false,
  useSegmentStack: () => false,
  useMotion: () => ({ reduced: true }),
  Picker,
  AgentRowView,
  AgentsEmpty: says("(no agents yet)"),
  AgentScreen: says("(agent page)"),
  TextInput,
  ScrollView,
  Pressable,
  Modal,
  Switch,
  Screen: host("Screen"),
  KeyboardRoom: host("KeyboardRoom"),
  KeyboardAvoidingView: host("KeyboardAvoidingView"),
  Animated: { View: "View" },
  SafeAreaProvider: passes,
  SafeAreaView: "View",
  AndroidModalFrame: passes,
  DetentSheet: Modal,
  SheetInsets: passes,
  SheetScrollView: function SheetScrollView(props: Record<string, unknown>) {
    return h(ScrollView, props);
  },
  SheetFirstField: passes,
  DateTimePicker: host("DateTimePicker"),
  DateTimePickerAndroid: { open: () => {} },
};

/** The names each folder's files import, where two folders share a name. */
const own = {
  people: {
    ...peopleCopy,
    ...people,
    ...addForm,
    refused: siteCopy.refused,
    RETRY_MS: siteList.RETRY_MS,
    sitesStatus: siteList.sitesStatus,
    kindFilter,
    filterAgents,
    mayOpenAgent,
    words: session.roleMatrixCopy,
    REQUESTER: "Requester",
    NOTICE_MS: 4000,
    PageLayer: ({ covered, ...props }: Record<string, unknown>) =>
      h("View", { ...props, accessibilityElementsHidden: covered }),
  },
  sites: { ...siteCopy, ...siteForm, ...siteList, fabHeight: 56 },
  shell: { ...shellCopy, ...sheetRows, ...detent, useContext: () => ({}) },
};
type Folder = keyof typeof own;

/** What the shell's rows on More are written with. */
const leadNames: Record<string, unknown> = {
  ...humTokens,
  tabLabels: shellCopy.tabLabels,
  tabIcons: constOf("shell/PhoneShell.tsx", "tabIcons"),
  tabLabelMaxScale: layoutOf.tabLabelMaxScale,
  purchaseCopy: session.purchaseCopy,
  pmCopy,
  StyleSheet: { hairlineWidth: 0.5 },
  View: "View",
  Press: "Press",
  HumText: "HumText",
  Icon: "Icon",
};

const looks = (folder: Folder, look: Look) => ({
  ...base,
  // The settings screens' own; the main tabs' button has the same name.
  Fab: ({ icon, ...props }: Record<string, unknown>) => {
    const theme = humTokens.humTheme[look.scheme ?? "light"];
    return h("Press", {
      ...props,
      style: { minHeight: 56, backgroundColor: theme.ctaPrimaryBg },
      children: [
        h("Icon", { name: icon, color: theme.ctaPrimaryFg }),
        h("HumText", {
          type: "body-large",
          color: theme.ctaPrimaryFg,
          children: props.label,
        }),
      ],
    });
  },
  ...own[folder],
  linkIcons: constOf("shell/SiteSheet.tsx", "linkIcons"),
  Platform: { OS: look.platform ?? "ios" },
  colors: humTokens.humTheme[look.scheme ?? "light"],
  ...look.extra,
});

export type Screen = {
  unmount: () => void;
  /** Draws it, and again after each answer, until nothing changes any more. */
  show: (props?: Record<string, unknown>) => Promise<Drawn>;
  /** What is on screen now, before any answer that is still on its way. */
  now: (props?: Record<string, unknown>) => Drawn;
};

type At = (
  file: string,
  name: string,
  props: Record<string, unknown>,
  look?: Look,
) => Screen;

const kept = (
  draw: (props: Record<string, unknown>) => Drawn,
  first: Record<string, unknown>,
  unmount: () => void,
): Screen => {
  let props = first;
  const now = (next: Record<string, unknown> = {}) => {
    props = { ...props, ...next };
    return draw(props);
  };
  return {
    now,
    unmount,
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

/** A screen of `src/<file>.tsx`, kept on the phone with its state. */
export const at: At = (file, name, first, look = {}) => {
  const folder = file.split("/")[0] as Folder;
  const { draw, unmount } = mountPart(`${file}.tsx`, name, {
    ...look,
    more: [...folders[folder], ...shared],
    extra: looks(folder, look),
  });
  return kept(draw, first, unmount);
};

/** What the shell hands More: its tabs, and what a person may open. */
export type MoreIn = {
  /** The tabs that didn't fit the bar, as `tabLayout` answers them. */
  layout: { more: readonly string[] };
  badge: { count: number; tone: string } | null;
  mayBuy: boolean;
  pms: boolean;
  pressed: string[];
};

/**
 * More as the shell draws it: the rows it leads with, from the shell's own
 * source, on the sheet of sites, settings and account.
 */
export function more(
  sheet: Record<string, unknown>,
  { layout, badge, mayBuy, pms: hasPms, pressed }: MoreIn,
  look: Look = {},
): Screen {
  const { platform = "ios", scheme = "light", fontScale = 1 } = look;
  const colors = humTokens.humTheme[scheme];
  const extra = {
    ...looks("shell", look),
    useShell: () => ({
      platform,
      scheme,
      fontScale,
      motion: { pressScale: 0.97 },
      colors,
      type: humTokens.phoneType[platform],
    }),
  };
  const mounted = mount(
    {
      platform,
      fontScale,
      width: 390,
      sync: { kind: "synced", ago: "just-now" },
    },
    "shell/SiteSheet.tsx",
    "SheetRows",
    extra,
    [...folders.shell, ...shared],
  );
  const said = (what: string) => (to: unknown) =>
    pressed.push(typeof to === "string" ? `${what} ${to}` : what);
  const React = {
    createElement: (
      type: unknown,
      own: object | null,
      ...children: unknown[]
    ) => h(type, { ...own, ...(children.length ? { children } : {}) }),
    Fragment: "Fragment",
  };
  return kept(
    (props) =>
      mounted
        .show((named) => ({
          ...props,
          lead: constOf("shell/PhoneShell.tsx", "moreRows", {
            ...leadNames,
            React,
            moreIcon: constOf("shell/PhoneShell.tsx", "moreIcon", {
              React,
              Icon: "Icon",
              iconSize: humTokens.iconSize,
              colors,
            }),
            colors,
            platform,
            layout,
            tabBadge: badge,
            pms: hasPms ? {} : null,
            purchaseScope: mayBuy ? "scope" : null,
            orderScope: null,
            purchaseOrder: null,
            harness: {},
            site: { id: "site" },
            selectTab: said("tab"),
            setPurchaseOpen: said("purchases"),
            setPurchaseNotice: said("purchases"),
            setPmTrailIn: said("PMs"),
            TabBadgeView: named("TabBadgeView"),
            SheetSection: named("SheetSection"),
            SheetButton: named("SheetButton"),
          }),
        }))
        .at(-1) as Drawn,
    sheet,
    mounted.unmount,
  );
}
