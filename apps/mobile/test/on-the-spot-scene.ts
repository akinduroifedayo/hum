import { readFileSync } from "node:fs";
import { t } from "@hum/i18n/mobile";
import {
  titleProblem,
  urgencies,
  urgencyLabels,
  urgencyLines,
  workTypeLabels,
} from "@hum/session";
import ts from "typescript";
import { Edge, type Node } from "yoga-layout";
import { look, revealOffset } from "../src/auth/look.ts";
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
type HostRef = {
  current: {
    node: Node;
    measureLayout: (relative: unknown, done: Measured) => void;
  } | null;
};
type Layout = { nativeEvent: { layout: { height: number } } };
type Measured = (x: number, y: number, width: number, height: number) => void;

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

/**
 * The keyboardShouldPersistTaps of each scroll view the sheet is drawn in on
 * the phone, outermost first: the JSX scroll views around TodayScreen in
 * PhoneShell, then around OnTheSpotSheet in TodayScreen. React Native's
 * responder walks React's tree, not the native views, so a Modal's parents
 * still see the touches inside it (#930).
 */
export function scrollsAround(): (string | undefined)[] {
  const around = (file: string, child: string) => {
    const tree = ts.createSourceFile(
      file,
      readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const tag = (n: ts.Node) =>
      ts.isJsxElement(n)
        ? n.openingElement.tagName.getText()
        : ts.isJsxSelfClosingElement(n)
          ? n.tagName.getText()
          : null;
    const found: ts.Node[] = [];
    const walk = (n: ts.Node) => {
      if (tag(n) === child) found.push(n);
      n.forEachChild(walk);
    };
    walk(tree);
    if (found.length !== 1)
      throw new Error(`${child} in ${file}: ${found.length}`);
    const scrolls: (string | undefined)[] = [];
    for (let n = found[0]?.parent; n; n = n.parent) {
      if (!ts.isJsxElement(n) || !/ScrollView$|List$/.test(tag(n) ?? ""))
        continue;
      const persist = n.openingElement.attributes.properties.find(
        (a) =>
          ts.isJsxAttribute(a) &&
          a.name.getText() === "keyboardShouldPersistTaps",
      );
      const value =
        persist && ts.isJsxAttribute(persist) ? persist.initializer : undefined;
      scrolls.unshift(
        value && ts.isStringLiteral(value) ? value.text : value?.getText(),
      );
    }
    return scrolls;
  };
  return [
    ...around("shell/PhoneShell.tsx", "TodayScreen"),
    ...around("work-orders/TodayScreen.tsx", "OnTheSpotSheet"),
  ];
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
  /**
   * A finger's tap on the element with this label, through React Native's
   * responder: a scroll view it is drawn in may take it first.
   */
  tap(label: string): Drawn;
  /** Scrolls the body to `y`, as a person's drag does. */
  scrollTo(y: number): Drawn;
  /**
   * Focuses the input with this accessibility label, as a tap on its visible
   * part does: Android's ScrollView scrolls it whole on screen, iOS's leaves
   * it where it is.
   */
  focus(label: string): Drawn;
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
  around = scrollsAround(),
}: {
  platform: Platform;
  fontScale: number;
  file?: string;
  offline?: boolean;
  running?: string[];
  start?: (work: unknown) => { ok: boolean };
  /** The scroll views the sheet is drawn in (scrollsAround). */
  around?: (string | undefined)[];
}): Scene {
  const phone = phones[platform];
  const keyboard = keyboardOf(platform);
  const ios = platform === "ios";
  let barScope: unknown = { target: null, keyboard: false };
  const starts: unknown[] = [];
  let closes = 0;
  // The inputs drawn, by accessibility label; the focused one; the body's
  // scroll view.
  const inputs = new Map<
    string,
    { host: HostRef; props: { onFocus?: () => void } }
  >();
  let focused: string | null = null;
  const focusedInput = () =>
    focused === null ? undefined : inputs.get(focused);
  let scroller: {
    scrollTo: (to: { y: number; animated?: boolean }) => void;
    measureInWindow: (done: Measured) => void;
    getInnerViewRef: () => unknown;
    /** Lands an animated scroll in flight; false when there is none. */
    land: () => boolean;
    focused: () => void;
  } | null = null;
  /** A host's frame in window coordinates, as measureInWindow answers. */
  const measured = (host: HostRef, done: Measured) => {
    if (!host.current) return;
    const f = frame(host.current.node);
    done(f.x, f.y + phone.sheetTop, f.width, f.height);
  };
  const extra: Record<string, unknown> = {
    ...primitives,
    // #936's keyboard helpers, as shipped.
    followSheetKeyboardTop,
    formSheetKeyboardInset,
    look,
    // The focused field's reveal (#930), as shipped.
    revealOffset,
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
    // around a content view as tall as its children, drawn `offset` up. Its
    // ref's scrollTo clamps to the content, as UIScrollView's and Android's
    // do, and sends onScroll; getInnerViewRef answers the content view.
    // When it shrinks, iOS's UIScrollView keeps its offset; Android's
    // ScrollView brings a focused child that showed back on screen (AOSP
    // ScrollView.onSizeChanged and computeScrollDeltaToGetChildRectOnScreen,
    // React Native's fading edge 0), before its onLayout, which render-bar
    // sends from the component's props.
    //
    // iOS, as the iPhone 17 did at 2.643× (#930): when the content shrinks
    // under an offset its old viewport can't keep, UIKit pulls the offset in
    // within the same commit, so what measures in that commit's onLayout
    // sees the new offset, but the onScroll saying so comes a pass later. An
    // animated scrollTo moves nothing until it lands, after the passes, and
    // sends no onScroll till then.
    ScrollView: function ScrollView(props: {
      contentContainerStyle: unknown;
      children: unknown;
      onScroll?: (e: unknown) => void;
      ref?: unknown;
    }) {
      const [offset, setOffset] = standInHooks.useState(0) as [
        number,
        (n: number) => void,
      ];
      const host = standInHooks.useRef(null) as HostRef;
      const content = standInHooks.useRef(null) as HostRef;
      const was = standInHooks.useRef(null) as {
        current: {
          offset: number;
          height: number | null;
          content: number | null;
          /** Where an animated scroll in flight lands. */
          flight: number | null;
          /** An onScroll not sent yet. */
          late: number | null;
        } | null;
      };
      was.current ??= {
        offset: 0,
        height: null,
        content: null,
        flight: null,
        late: null,
      };
      const seen = was.current;
      seen.offset = offset;
      const send = (y: number) =>
        props.onScroll?.({ nativeEvent: { contentOffset: { x: 0, y } } });
      // The native offset, moved now: what measures next sees it.
      const move = (y: number) => {
        seen.offset = y;
        setOffset(y);
        const node = content.current?.node;
        if (!node) return;
        node.setPosition(Edge.Top, -y);
        let root = node;
        for (let up = root.getParent(); up; up = up.getParent()) root = up;
        root.calculateLayout(phone.width, undefined);
      };
      const scrollTo = ({ y, animated }: { y: number; animated?: boolean }) => {
        if (!host.current || !content.current) return;
        const max = Math.max(
          content.current.node.getComputedHeight() -
            host.current.node.getComputedHeight(),
          0,
        );
        const to = Math.min(Math.max(y, 0), max);
        if (ios && animated !== false) {
          seen.flight = to;
          return;
        }
        seen.flight = null;
        move(to);
        send(to);
      };
      standInHooks.useEffect(() => {
        if (seen.late === null) return;
        const y = seen.late;
        seen.late = null;
        send(y);
      });
      // The focused input's top and bottom in the content, if any.
      const child = () => {
        const input = focusedInput()?.host.current;
        if (!input || !content.current) return null;
        const top = frame(input.node).y - frame(content.current.node).y;
        return { top, bottom: top + input.node.getComputedHeight() };
      };
      // computeScrollDeltaToGetChildRectOnScreen, fading edge 0.
      const onScreen = (c: { top: number; bottom: number }, height: number) => {
        const y = seen.offset;
        const end = y + height;
        const tall = c.bottom - c.top;
        if (c.bottom > end && c.top > y)
          return Math.min(
            tall > height ? c.top - y : c.bottom - end,
            (content.current?.node.getComputedHeight() ?? 0) - end,
          );
        if (c.top < y && c.bottom < end)
          return Math.max(tall > height ? c.bottom - end : c.top - y, -y);
        return 0;
      };
      scroller = {
        scrollTo,
        measureInWindow: (done) => measured(host, done),
        getInnerViewRef: () => content.current,
        land() {
          if (seen.flight === null) return false;
          const to = seen.flight;
          seen.flight = null;
          move(to);
          send(to);
          return true;
        },
        // React Native's ReactScrollView.requestChildFocus: Android scrolls a
        // focused child on screen (scrollToChild). iOS doesn't: tapping the
        // field's visible part left it where it was on the iPhone 17 (#930).
        focused() {
          const c = child();
          if (ios || !c || seen.height === null) return;
          const delta = onScreen(c, seen.height);
          if (delta !== 0) scrollTo({ y: seen.offset + delta });
        },
      };
      if (props.ref && typeof props.ref === "object")
        (props.ref as { current: unknown }).current = scroller;
      const resized = (e: Layout) => {
        const old = seen.height;
        const height = e.nativeEvent.layout.height;
        seen.height = height;
        const c = child();
        if (ios || old === null || height >= old || !c) return;
        if (c.bottom < seen.offset || c.top > seen.offset + old) return;
        const delta = onScreen(c, height);
        if (delta !== 0) scrollTo({ y: seen.offset + delta });
      };
      const contentResized = (e: Layout) => {
        const old = seen.content;
        const tall = e.nativeEvent.layout.height;
        seen.content = tall;
        if (!ios || old === null || tall >= old || seen.height === null) return;
        const most = Math.max(tall - seen.height, 0);
        if (seen.offset <= most) return;
        move(most);
        seen.late = most;
      };
      return h("View", {
        testID: "scroll",
        ref: host,
        onLayout: resized,
        style: { flexGrow: 1, flexShrink: 1 },
        children: h("View", {
          testID: "content",
          ref: content,
          onLayout: contentResized,
          style: [
            props.contentContainerStyle,
            offset ? { top: -offset } : null,
          ],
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
    // own box. TextInput.State answers the focused one, as React Native's
    // TextInputState does.
    TextInput: Object.assign(
      function TextInput(props: {
        style: unknown;
        accessibilityLabel?: string;
        onFocus?: () => void;
      }) {
        const host = standInHooks.useRef(null) as HostRef;
        if (props.accessibilityLabel)
          inputs.set(props.accessibilityLabel, { host, props });
        return h("View", {
          testID: "input",
          ref: host,
          accessibilityLabel: props.accessibilityLabel,
          style: props.style,
          children: h("HumText", {
            type: "body-large",
            lines: 1,
            children: "Ag",
          }),
        });
      },
      {
        State: {
          currentlyFocusedInput: () => {
            const input = focusedInput();
            return input
              ? {
                  measureInWindow: (done: Measured) =>
                    measured(input.host, done),
                  measureLayout: (relative: unknown, done: Measured) =>
                    input.host.current?.measureLayout(relative, done),
                }
              : null;
          },
        },
      },
    ),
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
  // Draws until settled, then lands an animated scroll in flight and draws
  // again, so every pass of a step runs with the scroll in the air.
  const show = () => {
    for (let flights = 0; flights < 8; flights++) {
      const frames = sheet.show(() => props);
      last = frames[frames.length - 1] as Drawn;
      if (!scroller?.land()) return last;
    }
    throw new Error("the body's scroll never settled");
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
    tap(label) {
      const part = labelled(label);
      const inside = current()
        .parts.filter(
          (p) =>
            typeof p.type === "function" &&
            p.type.name === "ScrollView" &&
            part.path.startsWith(`${p.path}>`),
        )
        .map((p) => p.props.keyboardShouldPersistTaps as string | undefined);
      // React Native 0.88's ScrollView (_handleStartShouldSetResponderCapture,
      // _handleResponderRelease): while a TextInput has focus and the keyboard
      // is up, a scroll view whose keyboardShouldPersistTaps is unset or
      // "never" takes a touch that starts off a TextInput before anything
      // inside it can, and its release only blurs the input.
      const taken = [...around, ...inside].some(
        (persist) => persist === undefined || persist === "never",
      );
      if (taken && focused !== null && keyboard.isVisible()) {
        focused = null;
        keyboard.hide();
        return show();
      }
      (part.props.onPress as () => void)();
      return show();
    },
    scrollTo(y) {
      current();
      scroller?.scrollTo({ y, animated: false });
      return show();
    },
    focus(label) {
      current();
      const input = inputs.get(label);
      if (!input) throw new Error(`no input ${label}`);
      focused = label;
      scroller?.focused();
      input.props.onFocus?.();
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

/** The drawn input with this accessibility label. */
export function inputOf(drawn: Drawn, label: string) {
  const part = drawn.parts.find(
    (p) => p.props.testID === "input" && p.props.accessibilityLabel === label,
  );
  if (!part) throw new Error(`no input ${label}`);
  return part;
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
