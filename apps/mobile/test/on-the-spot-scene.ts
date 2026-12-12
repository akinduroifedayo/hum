import { t } from "@hum/i18n/mobile";
import {
  titleProblem,
  urgencies,
  urgencyLabels,
  urgencyLines,
  workTypeLabels,
} from "@hum/session";
import { look } from "../src/auth/look.ts";
import * as primitives from "../src/primitives.ts";
import {
  pinnedBar,
  pinnedBarSurface,
} from "../src/shell/pinned-bar-surface.ts";
import {
  followSheetKeyboardTop,
  formSheetKeyboardInset,
} from "../src/work-orders/close-out-draft-model.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { type Drawn, h, mount, standInHooks } from "./render-bar.ts";
import { type Frame, flat, frame, type Style } from "./yoga-style.ts";

// The on-the-spot Breakdown and Safety sheet (#930), drawn as shipped with
// render-bar.ts: the sheet, its header, Segments, Choice, Input, the buttons
// and the pinned bar (PinnedBarScope, PinnedActionBar, useKeyboardShown) are
// the files' own code. React Native's Modal, KeyboardAvoidingView,
// ScrollView, Switch, TextInput, Keyboard and the blur views are stand-ins,
// each said below. Frames come back in window coordinates.

export type Platform = "ios" | "android";

/** The phones the sweep used (#930): an iPhone 17 and a Pixel 7. */
export const phones = {
  ios: {
    width: 393,
    height: 852,
    // A formSheet's card starts about 10pt under the status bar's 59pt and
    // ends at the window's bottom.
    sheetTop: 69,
    topInset: 59,
    bottomInset: 34,
    // The English keyboard with its suggestion bar.
    keyboard: 336,
  },
  android: {
    width: 412,
    height: 915,
    // fullScreen fills the window, edge to edge, under the status bar.
    sheetTop: 0,
    topInset: 24,
    bottomInset: 24,
    keyboard: 300,
  },
} as const;

/** The text sizes #930 checks: iOS's discrete AX steps and Android's. */
export const scales: Record<Platform, number[]> = {
  ios: [1, 1.5, 1.786, 2, 2.143, 2.643],
  android: [1, 1.5, 2],
};

const ASSET = "00000000-0000-4000-8000-000000000301";
const PLACE = "00000000-0000-4000-8000-000000000302";

export const copy = {
  cancel: workOrderCopy.cancel,
  breakdown: t("mobile.onTheSpot.titleBreakdown"),
  safety: t("mobile.onTheSpot.titleSafety"),
  help: t("mobile.onTheSpot.subtitle"),
  start: t("mobile.onTheSpot.start"),
  saveFailed: t("mobile.onTheSpot.saveFailed"),
  offline: t("mobile.onTheSpot.offline"),
  pickAsset: workOrderCopy.pickAsset,
  titleLength: t("mobile.onTheSpot.titleLength"),
  urgencyRequired: t("mobile.onTheSpot.urgencyRequired"),
  problem: t("mobile.onTheSpot.problem"),
  asset: workOrderCopy.asset,
  urgency: workOrderCopy.urgency,
  safetyType: workTypeLabels.safety,
};

export const asset = { id: ASSET, location_id: PLACE };

type Listener = (event: unknown) => void;

/**
 * React Native's Keyboard: the shown keyboard's metrics and its events.
 * iOS sends will-change-frame, then will-show or will-hide, as UIKit posts
 * them; Android sends did-show and did-hide only.
 */
function keyboardOf(platform: Platform) {
  const phone = phones[platform];
  const listeners = new Map<string, Set<Listener>>();
  let metrics: {
    screenX: number;
    screenY: number;
    width: number;
    height: number;
  } | null = null;
  const emit = (name: string, screenY: number, height: number) => {
    const event = {
      duration: platform === "ios" ? 250 : 0,
      easing: "keyboard",
      endCoordinates: { screenX: 0, screenY, width: phone.width, height },
    };
    for (const listener of listeners.get(name) ?? []) listener(event);
  };
  return {
    isVisible: () => metrics !== null,
    metrics: () => metrics ?? undefined,
    dismiss: () => {},
    addListener(name: string, listener: Listener) {
      const set = listeners.get(name) ?? new Set();
      set.add(listener);
      listeners.set(name, set);
      return { remove: () => set.delete(listener) };
    },
    show() {
      const top = phone.height - phone.keyboard;
      metrics = {
        screenX: 0,
        screenY: top,
        width: phone.width,
        height: phone.keyboard,
      };
      if (platform === "ios") {
        emit("keyboardWillChangeFrame", top, phone.keyboard);
        emit("keyboardWillShow", top, phone.keyboard);
      } else emit("keyboardDidShow", top, phone.keyboard);
    },
    hide() {
      metrics = null;
      if (platform === "ios") {
        emit("keyboardWillChangeFrame", phone.height, phone.keyboard);
        emit("keyboardWillHide", phone.height, phone.keyboard);
        emit("keyboardDidHide", phone.height, phone.keyboard);
      } else emit("keyboardDidHide", phone.height, 0);
    },
  };
}

export interface Scene {
  platform: Platform;
  fontScale: number;
  /** Draws the sheet again, as React would after a state change. */
  show(): Drawn;
  keyboardUp(): Drawn;
  keyboardDown(): Drawn;
  /** Presses the element with this accessibility label. */
  press(label: string): Drawn;
  /** Calls a drawn component's prop, found by component name and label. */
  call(component: string, label: string, prop: string, value: unknown): Drawn;
  starts: unknown[];
  closed: () => number;
  /** The keyboard's top in window coordinates, or null when it is down. */
  keyboardTop: () => number | null;
  /** A part's frame in window coordinates. */
  at(part: Drawn["parts"][number]): Frame;
}

/**
 * Mounts `name` from `file` (the sheet as shipped, or another copy of it)
 * on `platform` at `fontScale`. `start` answers the sheet's start.
 */
export function sheetScene({
  platform,
  fontScale,
  file = "work-orders/OnTheSpotSheet.tsx",
  offline = false,
  running = [],
  start = () => ({ ok: true, id: "local" }),
}: {
  platform: Platform;
  fontScale: number;
  file?: string;
  offline?: boolean;
  running?: string[];
  start?: (work: unknown) => { ok: boolean };
}): Scene {
  const phone = phones[platform];
  const keyboard = keyboardOf(platform);
  const ios = platform === "ios";
  let barScope: unknown = { target: null, keyboard: false };
  const starts: unknown[] = [];
  let closes = 0;
  const extra: Record<string, unknown> = {
    ...primitives,
    // #936's keyboard helpers, as shipped.
    followSheetKeyboardTop,
    formSheetKeyboardInset,
    look,
    pinnedBar,
    pinnedBarSurface,
    t,
    titleProblem,
    urgencies,
    urgencyLabels,
    urgencyLines,
    workTypeLabels,
    words: workOrderCopy,
    useFormLook: () => ({ opacity: 1, pressable: true }),
    useShell: () => ({
      colors: new Proxy({}, { get: () => "#000" }),
      platform,
      fontScale,
      scheme: "dark",
      motion: { pressScale: 1 },
    }),
    useBack: () => {},
    useTopInset: () => phone.topInset,
    useBottomInset: () => phone.bottomInset,
    useWindowDimensions: () => ({ width: phone.width, height: phone.height }),
    Keyboard: keyboard,
    AccessibilityInfo: {
      // Reduce Transparency off, as the bar starts: the bar blurs.
      isReduceTransparencyEnabled: () => new Promise<boolean>(() => {}),
      addEventListener: () => ({ remove: () => {} }),
      setAccessibilityFocus: () => {},
    },
    // The bar's context: one provider, drawn before the bar that reads it.
    BarScope: {
      Provider: function Provider(props: {
        value: unknown;
        children: unknown;
      }) {
        barScope = props.value;
        return props.children;
      },
    },
    useContext: () => barScope,
    BlurTargetView: function BlurTargetView(props: {
      style: unknown;
      children: unknown;
    }) {
      return h("View", { style: props.style, children: props.children });
    },
    // Paint only: drawn absolutely or inside the bar's absolute fade.
    BlurView: () => h("View", { style: { position: "absolute" } }),
    Svg: () => h("View"),
    Defs: () => h("View"),
    LinearGradient: () => h("View"),
    Stop: () => h("View"),
    Rect: () => h("View"),
    // An iOS formSheet's card from `sheetTop` to the window's bottom;
    // Android's fullScreen Modal fills the window.
    Modal: function Modal(props: { children: unknown }) {
      return h("View", {
        style: { width: phone.width, height: phone.height - phone.sheetTop },
        children: props.children,
      });
    },
    // React Native's KeyboardAvoidingView (Libraries/Components/Keyboard/
    // KeyboardAvoidingView.js): it pads by `_relativeKeyboardHeight`,
    // `max(frame.y + frame.height - keyboard.screenY, 0)`, where `frame` is
    // its own onLayout layout (parent coordinates) and screenY the screen's.
    // iOS follows keyboardWillChangeFrame, Android did-show and did-hide.
    // With no `behavior` it is a plain View.
    KeyboardAvoidingView: function KeyboardAvoidingView(props: {
      behavior?: "padding";
      style: unknown;
      children: unknown;
    }) {
      const [bottom, setBottom] = standInHooks.useState(0) as [
        number,
        (n: number) => void,
      ];
      const layout = standInHooks.useRef(null) as {
        current: { y: number; height: number } | null;
      };
      const board = standInHooks.useRef(null) as {
        current: { screenY: number } | null;
      };
      const relative = () =>
        layout.current && board.current
          ? Math.max(
              layout.current.y + layout.current.height - board.current.screenY,
              0,
            )
          : 0;
      standInHooks.useEffect(() => {
        const change = (e: unknown) => {
          board.current = (
            e as { endCoordinates: { screenY: number } }
          ).endCoordinates;
          setBottom(relative());
        };
        const subs = ios
          ? [keyboard.addListener("keyboardWillChangeFrame", change)]
          : [
              keyboard.addListener("keyboardDidShow", change),
              keyboard.addListener("keyboardDidHide", () => {
                board.current = null;
                setBottom(0);
              }),
            ];
        return () => {
          for (const sub of subs) sub.remove();
        };
      }, []);
      const onLayout = (e: {
        nativeEvent: { layout: { y: number; height: number } };
      }) => {
        layout.current = e.nativeEvent.layout;
        setBottom(relative());
      };
      return h("View", {
        style:
          props.behavior === "padding"
            ? [props.style, { paddingBottom: bottom }]
            : props.style,
        onLayout,
        children: props.children,
      });
    },
    // A vertical ScrollView: its base style (flexGrow and flexShrink 1)
    // around a content view as tall as its children.
    ScrollView: function ScrollView(props: {
      contentContainerStyle: unknown;
      children: unknown;
    }) {
      return h("View", {
        testID: "scroll",
        style: { flexGrow: 1, flexShrink: 1 },
        children: h("View", {
          testID: "content",
          style: props.contentContainerStyle,
          children: props.children,
        }),
      });
    },
    // UISwitch's 51×31pt; Material's 52×32dp.
    Switch: () =>
      h("View", {
        style: ios ? { width: 51, height: 31 } : { width: 52, height: 32 },
      }),
    // One line of 17pt text that scales with the text size, in the field's
    // own box.
    TextInput: function TextInput(props: { style: unknown }) {
      return h("View", {
        testID: "input",
        style: props.style,
        children: h("HumText", {
          type: "body-large",
          lines: 1,
          children: "Ag",
        }),
      });
    },
  };
  const world = {
    platform,
    fontScale,
    width: phone.width,
    sync: { kind: "saved-on-device" } as const,
  };
  const sheet = mount(world, file, "OnTheSpotSheet", extra, [
    "auth/ui.tsx",
    "work-orders/WorkOrdersScreen.tsx",
    "asset-types/ui.tsx",
    "shell/pinned-bar.tsx",
  ]);
  const props = {
    data: {
      siteName: "Plant 7",
      assets: [
        {
          id: ASSET,
          name: "Capper 2",
          code: "CP-02",
          location_id: PLACE,
          state: "in_service",
          downtime: null,
        },
      ],
      places: [{ id: PLACE, name: "Line 4" }],
    },
    source: {
      siteId: "00000000-0000-4000-8000-000000000001",
      start: (work: unknown) => {
        starts.push(work);
        return start(work);
      },
      scan: () => ({ outcome: "ask_server" }),
    },
    offline,
    running,
    onClose: () => {
      closes++;
    },
  };
  let last: Drawn | null = null;
  const show = () => {
    const frames = sheet.show(() => props);
    last = frames[frames.length - 1] as Drawn;
    return last;
  };
  const current = () => last ?? show();
  const labelled = (label: string) => {
    const part = current().parts.find(
      (p) => p.props.label === label && typeof p.props.onPress === "function",
    );
    if (!part) throw new Error(`no press ${label}`);
    return part;
  };
  return {
    platform,
    fontScale,
    show,
    keyboardUp() {
      current();
      keyboard.show();
      return show();
    },
    keyboardDown() {
      current();
      keyboard.hide();
      return show();
    },
    press(label) {
      (labelled(label).props.onPress as () => void)();
      return show();
    },
    call(component, label, prop, value) {
      const part = current().parts.find(
        (p) =>
          typeof p.type === "function" &&
          p.type.name === component &&
          p.props.label === label,
      );
      if (!part) throw new Error(`no ${component} ${label}`);
      (part.props[prop] as (v: unknown) => void)(value);
      return show();
    },
    starts,
    closed: () => closes,
    keyboardTop: () => keyboard.metrics()?.screenY ?? null,
    at(part) {
      const f = frame(part.node);
      return { ...f, y: f.y + phone.sheetTop };
    },
  };
}

const said = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(said).join("")
    : typeof children === "string" || typeof children === "number"
      ? String(children)
      : "";

/** The drawn text that reads `words`. */
export function textOf(drawn: Drawn, words: string) {
  return drawn.parts.find(
    (p) => p.type === "HumText" && said(p.props.children) === words,
  );
}

/** The sheet's parts #930 measures. */
export function partsOf(drawn: Drawn) {
  const find = (test: (p: Drawn["parts"][number]) => boolean, what: string) => {
    const part = drawn.parts.find(test);
    if (!part) throw new Error(`no ${what}`);
    return part;
  };
  const title = find(
    (p) => p.type === "HumText" && p.props.accessibilityRole === "header",
    "title",
  );
  const help = find(
    (p) => p.type === "HumText" && said(p.props.children) === copy.help,
    "help",
  );
  const cancel = find(
    (p) => p.type === "Press" && p.props.label === copy.cancel,
    "Cancel",
  );
  const bar = find(
    (p) => typeof p.type === "function" && p.type.name === "PinnedActionBar",
    "pinned bar",
  );
  const button = find(
    (p) => p.type === "Press" && p.props.label === copy.start,
    "Create and start",
  );
  const scroll = find((p) => p.props.testID === "scroll", "scroll view");
  const content = find((p) => p.props.testID === "content", "scroll content");
  // The header: the row (or stack) that holds the title's block and Cancel.
  const heading = find(
    (p) => p.type === "View" && p.kids.includes(title.node),
    "title's block",
  );
  const header = find(
    (p) =>
      p.type === "View" &&
      p.kids.includes(cancel.node) &&
      p.kids.includes(heading.node),
    "header",
  );
  return { title, help, heading, cancel, bar, button, scroll, content, header };
}

/** Where the order a screen reader reads (tree order) puts `a` before `b`. */
export function readsBefore(
  drawn: Drawn,
  a: Drawn["parts"][number],
  b: Drawn["parts"][number],
) {
  // Parts are listed as drawn, children before their parent: of two
  // elements neither inside the other, the one read first is listed first.
  return drawn.parts.indexOf(a) < drawn.parts.indexOf(b);
}

/** The drawn tree as plain data: each element's type, flattened props and frame. */
export function dump(drawn: Drawn) {
  const plain = (value: unknown): unknown =>
    typeof value === "function"
      ? `ƒ ${value.name}`
      : Array.isArray(value)
        ? value.map(plain)
        : value && typeof value === "object"
          ? "[element]"
          : value;
  return drawn.parts.map((p) => {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(p.props)) {
      if (k === "children") continue;
      props[k] =
        k === "style" || k === "contentContainerStyle" ? flatOf(v) : plain(v);
    }
    return {
      path: p.path,
      type: typeof p.type === "function" ? p.type.name : String(p.type),
      text: p.type === "HumText" ? said(p.props.children) : undefined,
      props,
      frame: frame(p.node),
    };
  });
}

const flatOf = (style: unknown): Style => {
  const parts: Style[] = [];
  const walk = (s: unknown) => {
    if (Array.isArray(s)) s.forEach(walk);
    else if (s && typeof s === "object") parts.push(s as Style);
  };
  walk(style);
  return flat(...parts);
};
