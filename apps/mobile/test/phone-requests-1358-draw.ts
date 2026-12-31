import { readFileSync } from "node:fs";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { assetPicture, humTheme } from "@hum/tokens";
import ts from "typescript";
import { triageCopy } from "../src/agent-proposals/copy.ts";
import { programIcon } from "../src/agents/model.ts";
import { timeText } from "../src/audit/model.ts";
import { noSite } from "../src/auth/copy.ts";
import * as fieldLook from "../src/auth/look.ts";
import { flagCopy } from "../src/flags/copy.ts";
import { inboxCopy } from "../src/inbox/copy.ts";
import { recordPill, stateTag } from "../src/locations/view.ts";
import { requestsCopy } from "../src/requests/copy.ts";
import { shownLinkedStatus } from "../src/requests/linked.ts";
import * as model from "../src/requests/model.ts";
import * as place from "../src/requests/place.ts";
import { tabLabels } from "../src/shell/copy.ts";
import { sheetDrafts } from "../src/shell/detent-sheet.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import { rowMark } from "../src/shell/layout.ts";
import * as closeOut from "../src/work-orders/close-out-draft-model.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { type Look, type Part, stage, styleOf } from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";

// Draws the request screens from their shipped source, with the shared parts
// drawn too, and reads them in the order a screen reader does.

const more = [
  "requests/RequestsSection.tsx",
  "requests/MyRequests.tsx",
  "requests/RequestPhotos.tsx",
  "requests/AiMark.tsx",
  "asset-types/ui.tsx",
  "auth/ui.tsx",
  "locations/LocationRow.tsx",
  "shell/pinned-bar.tsx",
  "shell/LocalList.tsx",
  "work-orders/WorkOrdersScreen.tsx",
  "work-orders/RecordTop.tsx",
];

/** `const words = {…}` of a file, as it ships. */
function wordsOf(file: string): Record<string, unknown> {
  const source = readFileSync(
    new URL(`../src/${file}`, import.meta.url),
    "utf8",
  );
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  for (const statement of tree.statements)
    if (ts.isVariableStatement(statement))
      for (const { name, initializer } of statement.declarationList
        .declarations)
        if (initializer && name.getText() === "words")
          return new Function(
            "t",
            `return ${ts
              .transpile(`(${initializer.getText()})`, {
                target: ts.ScriptTarget.ES2022,
              })
              .replace(/^"use strict";/, "")
              .trim()}`,
          )(t);
  throw new Error(`${file}: no words`);
}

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

function Image(props: Record<string, unknown>) {
  return h("View", {
    accessible: props.accessible !== false,
    accessibilityLabel: `(photo) ${props.accessibilityLabel}`,
    style: props.style,
  });
}

/**
 * A machine's photo, else its type icon, else nothing, as large as its place
 * gives it. Only a photo is read out, and an openable one is a button.
 */
function AssetPicture(props: {
  slot: keyof typeof assetPicture.native;
  name: string;
  mainPhoto: unknown;
  type: unknown;
  openable?: boolean;
}) {
  if (!props.mainPhoto && !props.type) return null;
  const size =
    props.slot === "row" ? rowMark : assetPicture.native[props.slot].size;
  const style = { width: size, height: size };
  const label = t("mobile.assets.picture.AssetPicture.label", {
    name: props.name,
  });
  if (!props.mainPhoto) return h("View", { style });
  return props.openable
    ? h("Press", { label, onPress: () => {}, style })
    : h("View", { accessible: true, accessibilityLabel: label, style });
}

/** The camera, which takes one photo when it is pressed. */
function PhotoCamera(props: { onTaken: (uri: string) => void }) {
  return h("Press", {
    label: "(camera)",
    onPress: () => props.onTaken(`file:///taken-${taken++}.jpg`),
  });
}
let taken = 1;

/** Where the page was sent to, newest last. */
export const scrolls: { y: number; animated?: boolean }[] = [];
function ScrollView({
  ref,
  contentContainerStyle: style,
  children,
  ...props
}: Record<string, unknown>) {
  if (ref)
    (ref as { current: unknown }).current = {
      scrollTo: (to: { y: number; animated?: boolean }) => scrolls.push(to),
    };
  return h("View", { ...props, children: h("View", { style, children }) });
}

const host = (name: string) =>
  Object.defineProperty(
    (props: Record<string, unknown>) => h("View", props),
    "name",
    { value: name },
  );
const passes = ({ children }: { children?: unknown }) => children ?? null;

/** `BusyForm`: what it holds is locked, and only that. */
let locked = false;
const setLock = (value: boolean) =>
  function Lock() {
    locked = value;
    return null;
  };
const lock = setLock(true);
const unlock = setLock(false);
const BusyForm = ({ value, children }: { value: boolean; children: unknown }) =>
  h("Fragment", { children: [h(value ? lock : unlock), children, h(unlock)] });

const base = {
  ...session,
  programIcon,
  ...model,
  ...place,
  ...fieldLook,
  ...closeOut,
  t,
  timeText,
  triageCopy,
  noSite,
  flagCopy,
  inboxCopy,
  recordPill,
  stateTag,
  shownLinkedStatus,
  tabLabels,
  workOrderCopy,
  requestsCopy,
  filterOptions,
  words: { ...workOrderCopy, ...requestsCopy },
  codeOf: ({ code }: { code: string | null }) =>
    code ?? t("mobile.requests.RequestsSection.codeOf"),
  titleLength: 120,
  newDeviceId: () => "d0000000-0000-4000-8000-000000000001",
  useRecordActivity: (access: unknown) => ({
    thread: access ? {} : null,
    count: access ? 3 : 0,
  }),
  activityTabLabel: () => "Activity",
  ActivityPanel: () => h("HumText", { type: "body", children: "(activity)" }),
  PhoneRequesterMessages: () =>
    h("HumText", { type: "body", children: "(messages)" }),
  usePictureAccess: () => null,
  BusyForm,
  useFormLook: () => fieldLook.formLook(locked),
  RevealField: "reveal",
  BarInPlaceOfTabs: "bar",
  TextScaleOverride: "scale",
  useContext: (context: string) =>
    context === "reveal" || context === "bar"
      ? () => {}
      : context === "scale"
        ? undefined
        : {},
  BarScope: { Provider: passes },
  Keyboard: {
    dismiss: () => {},
    isVisible: () => false,
    addListener: () => ({ remove: () => {} }),
  },
  useBottomInset: () => 34,
  useBack: () => {},
  useKeyboardShown: () => false,
  sheetDrafts,
  reportDrafts: sheetDrafts<string>(),
  spokenText: session.spokenText,
  TextInput,
  Image,
  AssetPicture,
  PhotoCamera,
  ScrollView,
  KeyboardAvoidingView: "View",
  Animated: { View: "View", Image },
  FullScreenTask: host("FullScreenTask"),
  GestureHandlerRootView: "View",
  GestureDetector: passes,
  SafeAreaProvider: passes,
  SafeAreaView: "View",
  usePanGesture: () => null,
  usePinchGesture: () => null,
  useSimultaneousGestures: () => null,
  useSharedValue: (init: unknown) => {
    const box = { value: init };
    return {
      get: () => box.value,
      set: (next: unknown) => {
        box.value = next;
      },
    };
  },
  useAnimatedStyle: () => null,
  withTiming: (to: number) => to,
  scheduleOnRN: (run: (value: unknown) => void, value: unknown) => run(value),
  DetentSheet: passes,
  SheetInsets: passes,
  SheetScrollView: ScrollView,
  SheetFirstField: passes,
  FieldWithLine: ({ children }: { children: (field: object) => unknown }) =>
    children({}),
  useMotion: () => ({ reduced: true }),
  pruneVerifiedFiles: async () => {},
  deleteFile: () => {},
  discardQueuedRequest: () => true,
};

export type At = (
  file: string,
  name: string,
  look?: Look,
  extra?: Record<string, unknown>,
) => (props: Record<string, unknown>) => Drawn;

export const at: At = (file, name, look = {}, extra = {}) =>
  stage(`requests/${file}`, name, {
    ...look,
    more,
    extra: {
      ...base,
      ...(file === "MyRequests.tsx"
        ? {
            words: wordsOf("requests/MyRequests.tsx"),
          }
        : {}),
      colors: humTheme[look.scheme ?? "light"],
      ...extra,
    },
  });

export const saidBy = (part: Part): string => {
  const read = (el: unknown): string =>
    Array.isArray(el)
      ? el.map(read).join("")
      : typeof el === "string" || typeof el === "number"
        ? String(el)
        : el && typeof el === "object" && "props" in el
          ? read((el as { props: { children?: unknown } }).props.children)
          : "";
  return read(part.props.children);
};

/** Whether the second path is drawn inside the first. */
export const holds = (outer: string, inner: string) =>
  inner.length > outer.length &&
  inner.startsWith(outer) &&
  "[/>".includes(inner[outer.length] as string);

export const isPress = ({ type }: Part) =>
  type === "Press" || type === "Pressable";

const labelOf = ({ type, props }: Part) =>
  typeof type === "function"
    ? undefined
    : ((type === "Press"
        ? props.label
        : (props.accessibilityLabel ?? undefined)) as string | undefined);

type State = { disabled?: boolean; checked?: boolean; selected?: boolean };

/** Whether a press on it does nothing. */
export const dimmed = (part: Part) =>
  Boolean(part.props.disabled) ||
  Boolean((part.props.state as State | undefined)?.disabled) ||
  part.props.onPress === undefined;

/**
 * What a screen reader hears, in order: a button as `[words]`, dimmed when it
 * can't be pressed, a heading as `# words`, a field as `label = what it
 * holds`, any other words as they are.
 */
export function heard(drawn: Drawn): string[] {
  const whole = drawn.parts.filter(
    (p) =>
      labelOf(p) !== undefined &&
      (isPress(p) || p.props.accessible || p.type === "HumText"),
  );
  const folded = drawn.parts.filter(
    (p) =>
      typeof p.type !== "function" &&
      (styleOf(p).display === "none" ||
        p.props.accessibilityElementsHidden === true),
  );
  const said = drawn.parts.flatMap((part) => {
    if (typeof part.type === "function") return [];
    if (folded.some((f) => f === part || holds(f.path, part.path))) return [];
    if (whole.some((w) => holds(w.path, part.path))) return [];
    const label = labelOf(part);
    if (isPress(part)) {
      const state = (part.props.state ?? {}) as State;
      return [
        `[${String(label ?? saidBy(part))}]${
          state.checked || state.selected ? " chosen" : ""
        }${dimmed(part) ? " dimmed" : ""}`,
      ];
    }
    if (part.type !== "HumText")
      return whole.includes(part) ? [`${label}`] : [];
    if (
      drawn.parts.some((p) => p.type === "HumText" && holds(p.path, part.path))
    )
      return [];
    const words = label ?? saidBy(part);
    return [part.props.accessibilityRole === "header" ? `# ${words}` : words];
  });
  // A field says its own label; the words above it are the same ones.
  return said.filter((line, i) => !said[i + 1]?.startsWith(`${line} = `));
}

/** Presses what a person reads as `label`. */
export function tap(drawn: Drawn, label: string) {
  const found = drawn.parts.find(
    (p) => isPress(p) && (labelOf(p) ?? saidBy(p)) === label && !dimmed(p),
  );
  if (!found)
    throw new Error(`no button ${label} in:\n${heard(drawn).join("\n")}`);
  (found.props.onPress as () => void)();
}

/** Types into the field said as `label`. */
export function typeIn(drawn: Drawn, label: string, text: string) {
  const found = drawn.parts.find(
    (p) =>
      typeof p.type === "function" &&
      p.type.name === "TextInput" &&
      p.props.accessibilityLabel === label,
  );
  if (!found) throw new Error(`no field ${label}`);
  (found.props.onChangeText as (text: string) => void)(text);
}
