import { t } from "@hum/i18n/mobile";
import {
  MAX_REQUEST_TEXT,
  requestDescriptionProblem,
  spokenText,
} from "@hum/session";
import { phoneType } from "@hum/tokens";
import { Edge, type Node } from "yoga-layout";
import * as fieldLook from "../src/auth/look.ts";
import { flagCopy } from "../src/flags/copy.ts";
import * as primitives from "../src/primitives.ts";
import { detentSheet } from "../src/shell/copy.ts";
import * as detentModel from "../src/shell/detent-sheet.ts";
import { type SheetDrafts, sheetDrafts } from "../src/shell/detent-sheet.ts";
import { landingOf } from "../src/shell/gestures.ts";
import { pinnedBar } from "../src/shell/pinned-bar-surface.ts";
import {
  followSheetKeyboardTop,
  formSheetKeyboardInset,
} from "../src/work-orders/close-out-draft-model.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { type Drawn, h, mount, standInHooks } from "./render-bar.ts";
import { type Frame, frame } from "./yoga-style.ts";

// Report a problem (#824 G1), drawn as shipped with render-bar.ts:
// ReportProblemSheet, DetentSheet and SheetScrollView, ScreenBar, the auth
// buttons and the pinned bar (PinnedBarScope, PinnedActionBar,
// useKeyboardShown) are the files' own code. React Native's Modal,
// ScrollView, TextInput, Keyboard, Image, the gesture handler, Reanimated,
// and safe-area context are stand-ins, each said below. The
// Keyboard and ScrollView stand-ins are on-the-spot-scene.ts's (#930),
// copied because that scene keeps them inside `sheetScene`; the TextInput
// here is multiline and grows a line per typed line. Frames come back in
// window coordinates: the DetentSheet's Modal fills the window.

export type Platform = "ios" | "android";

/** A window: its size, safe-area insets and keyboard height, in points. */
export interface Phone {
  width: number;
  height: number;
  topInset: number;
  bottomInset: number;
  keyboard: number;
}

/** The phones of the #824 G1 sweep: an iPhone 17 and a Pixel 7. */
export const phones = {
  ios: {
    width: 402,
    height: 874,
    topInset: 62,
    bottomInset: 34,
    // Probe's iPhone 17 dump: the keyboard's top at 546pt.
    keyboard: 328,
  },
  android: {
    width: 412,
    height: 915,
    topInset: 24,
    bottomInset: 24,
    keyboard: 300,
  },
} satisfies Record<Platform, Phone>;

/** An iPad mini held upright: a window tall enough that half shows more. */
export const ipadMini: Phone = {
  width: 744,
  height: 1133,
  topInset: 24,
  bottomInset: 20,
  keyboard: 400,
};

export type Scheme = "light" | "dark";

export const copy = {
  title: t("mobile.requests.report.title"),
  prompt: t("mobile.requests.mine.description"),
  cancel: workOrderCopy.cancel,
  showAll: detentSheet.showAll,
  showFewer: detentSheet.showFewer,
};

/** Where the field's label and the field read the same words. */
export const fieldLabel = spokenText(copy.prompt);

// Names as long as the sweep's, so at large text the body scrolls as far.
const SITE = "Riverside Plant 07";
export const place = {
  id: "00000000-0000-4000-8000-000000000402",
  name: "Conveyor Drive Motor M-307",
  code: "AST-0307",
  path: ["Packaging Hall", "Line 4", "Bay 2"],
};

/** Report a problem's kept drafts, shared by the scenes of one test. */
export const draftsFor = (): SheetDrafts<string> => sheetDrafts<string>();
export const draftKey = `${SITE} ${place.code}`;

type Listener = (event: unknown) => void;
type HostRef = {
  current: {
    node: Node;
    /** Its path among the drawn parts. */
    host: string;
    measureLayout: (relative: unknown, done: Measured) => void;
  } | null;
};
type Layout = { nativeEvent: { layout: { height: number } } };
type Measured = (x: number, y: number, width: number, height: number) => void;

/**
 * A context: its Provider sets the value its subtree reads, as drawn, and
 * what is drawn after it reads the one round it again.
 */
export function context<T>(fallback: T) {
  const ctx = {
    current: fallback,
    reset() {
      ctx.current = fallback;
    },
    Provider: function Provider(props: { value: T; children: unknown }) {
      const around = ctx.current;
      ctx.current = props.value;
      return [
        props.children,
        h(function After() {
          ctx.current = around;
          return null;
        }),
      ];
    },
  };
  return ctx;
}

/**
 * React Native's Keyboard, as on-the-spot-scene.ts: iOS sends
 * will-change-frame then will-show or will-hide; Android did-show and
 * did-hide only. `coming` and `come` are an iPhone's keyboard taking its time:
 * React Native calls it visible, and says where it is, only once it has come.
 */
function keyboardOf(platform: Platform, phone: Phone) {
  const listeners = new Map<string, Set<Listener>>();
  let top = phone.height - phone.keyboard;
  let up = {
    screenX: 0,
    screenY: top,
    width: phone.width,
    height: phone.keyboard,
  };
  let metrics: typeof up | null = null;
  let takes = platform === "ios" ? 250 : 0;
  const emit = (name: string, screenY: number, height: number) => {
    const event = {
      duration: takes,
      easing: "keyboard",
      endCoordinates: { screenX: 0, screenY, width: phone.width, height },
    };
    for (const listener of listeners.get(name) ?? []) listener(event);
  };
  return {
    isVisible: () => metrics !== null,
    metrics: () => metrics ?? undefined,
    count: (event: string) => listeners.get(event)?.size ?? 0,
    dismiss: () => {},
    addListener(name: string, listener: Listener) {
      const set = listeners.get(name) ?? new Set();
      set.add(listener);
      listeners.set(name, set);
      return { remove: () => set.delete(listener) };
    },
    top: () => top,
    /** Its next height, as when it shows or hides its suggestions. */
    tall(height: number) {
      top = phone.height - height;
      up = { ...up, screenY: top, height };
    },
    coming() {
      takes = iphoneKeyboardMs;
      emit("keyboardWillChangeFrame", top, phone.keyboard);
      emit("keyboardWillShow", top, phone.keyboard);
    },
    come() {
      metrics = up;
      emit("keyboardDidShow", top, phone.keyboard);
    },
    show() {
      metrics = up;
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

/** Measured on an iPhone 17 (#1363): how long its keyboard takes to come... */
const iphoneKeyboardMs = 383;
/** ...and how long after it starts the body is laid out at its new height. */
const layoutComesMs = 100;
const frameMs = 1000 / 60;

/** The `Modal` a drawn host is in, as a walk up React Native's tree finds it. */
const modals = new Map<string, { tagName: string; parentElement: unknown }>();
function modalOf(path: string): unknown {
  const end = path.lastIndexOf("/Modal>");
  if (end < 0) return null;
  const at = path.slice(0, end);
  const known = modals.get(at) ?? {
    tagName: "RN:ModalHostView",
    parentElement: modalOf(at),
  };
  modals.set(at, known);
  return known;
}

export interface Scene {
  platform: Platform;
  fontScale: number;
  /** Draws the sheet again, as React would after a state change. */
  show(): Drawn;
  activatePan(): void;
  /** A finger goes down on the sheet, or lifts, without dragging it. */
  touch(down: boolean): Drawn;
  unmount(): void;
  listeners(event: string): number;
  /**
   * Shows the keyboard; `held` more passes run with any animated scroll it
   * starts still in flight, its onScroll not sent, before it lands.
   */
  keyboardUp(held?: number): Drawn;
  /**
   * With `clock`, an iPhone's keyboard sets off, and the body is laid out at
   * its new height while the native scroll view still has its old one.
   */
  keyboardComing(): Drawn;
  /**
   * ...and has come, the native scroll view after it, and all is at rest.
   * `meanwhile` happens between the two.
   */
  keyboardCome(meanwhile?: () => void): Drawn;
  keyboardDown(): Drawn;
  /** Taps the grabber, as a person does to take the sheet from half to full. */
  grabber(): Drawn;
  /** Presses the element with this label (`label` or accessibilityLabel). */
  press(label: string): Drawn;
  /** An iPhone says a window told to go has gone; Android never says so. */
  windowGone(): Drawn;
  /** Scrolls the body to `y`, as a person's drag does; never at half. */
  scrollTo(y: number): Drawn;
  /**
   * Focuses the input with this accessibility label, as a tap on its visible
   * part does: Android's ScrollView scrolls it whole on screen, iOS's leaves
   * it where it is.
   */
  focus(label: string): Drawn;
  /** The focused input loses focus, as a tap outside it or Done does. */
  blur(): Drawn;
  /** A person puts the caret on this typed line of the focused input. */
  caretOn(line: number): Drawn;
  /**
   * The caret's line in window coordinates. A box that is full scrolls inside:
   * Android's follows its caret whenever it is laid out, an iPhone's as a
   * person types or moves it, and as `setSelection` puts it.
   */
  caret(): Frame;
  /** The keyboard changes its height while it is up. */
  keyboardTall(height: number): Drawn;
  /** The phone's text size changes. */
  textSize(scale: number): Drawn;
  /** Types `text` into the focused input as its whole value. */
  type(text: string): Drawn;
  /** The keyboard's top in window coordinates, or null when it is down. */
  keyboardTop: () => number | null;
  /** The detent the grabber says the sheet is at. */
  detent: () => "half" | "full";
  /** Whether the body's scroll view lets a person drag it. */
  scrollEnabled: () => boolean;
  closed: () => number;
  /** A part's frame in window coordinates. */
  at(part: Drawn["parts"][number]): Frame;
  /**
   * Every place the sheet was drawn so far, in order: its top edge in window
   * coordinates and its opacity (0 under Reduce Motion until it fades in).
   */
  placed: () => { top: number; opacity: number }[];
}

/**
 * Mounts ReportProblemSheet (or another copy of it in `file`) on `platform`
 * at `fontScale`. `drafts` is the kept-drafts store: pass the same one to a
 * second scene to reopen with what the first kept.
 */
export function reportScene({
  platform,
  fontScale,
  scheme = "light",
  drafts = draftsFor(),
  file = "requests/ReportProblemSheet.tsx",
  reduceMotion = false,
  phone = phones[platform],
  firstFieldMeasures = true,
  name = "ReportProblemSheet",
  props: given,
  more = {},
  files = [],
  clock,
}: {
  platform: Platform;
  fontScale: number;
  scheme?: Scheme;
  drafts?: SheetDrafts<string>;
  file?: string;
  reduceMotion?: boolean;
  /** The window, an iPhone 17 or a Pixel 7 unless set. */
  phone?: Phone;
  /**
   * False: What's wrong? is drawn but never tells the sheet where it ends, as
   * a first field that never lays out, so the sheet's fallback opens it.
   */
  firstFieldMeasures?: boolean;
  /** Another G1 sheet in `file` (Comments, Close-out), drawn the same way. */
  name?: string;
  /** Its props, in place of Report a problem's. */
  props?: Record<string, unknown>;
  /** Stand-ins its own file needs. */
  more?: Record<string, unknown>;
  /** More source files whose functions are drawn as shipped. */
  files?: string[];
  /**
   * Runs the test's mocked clock. With it an iPhone's keyboard takes its time
   * (#1363): the layout comes first, `keyboardDidShow` next, and the native
   * scroll view has its new height only once its own animation has ended, so
   * until then a scroll goes no further than the old height lets it.
   */
  clock?: (ms: number) => void;
}): Scene {
  let activatePan: () => void;
  let panTouch: (down: boolean) => void;
  let window: { visible?: boolean; onDismiss?: () => void } = {};
  const keyboard = keyboardOf(platform, phone);
  const ios = platform === "ios";
  let closes = 0;
  // The contexts drawn: each is back at its default as a pass starts.
  const SheetScroll = context<unknown>(null);
  const BarScope = context<unknown>({ target: null, keyboard: false });
  const insets = {
    top: phone.topInset,
    bottom: phone.bottomInset,
    left: 0,
    right: 0,
  };
  const SafeAreaInsetsContext = context<typeof insets>(insets);
  // DetentSheet's opening (what its first field reports to) and its scroll
  // view's focus reveal (what a field in use tells), #824 G1.
  const SheetOpening = context<unknown>(null);
  const FieldReveal = context<unknown>(null);
  const RevealField = context<unknown>(() => {});
  const contexts = [
    SheetScroll,
    BarScope,
    SafeAreaInsetsContext,
    SheetOpening,
    FieldReveal,
    RevealField,
  ];
  const placed: { top: number; opacity: number }[] = [];
  // The inputs drawn, by accessibility label; the focused one; the body's
  // scroll view.
  const inputs = new Map<
    string,
    {
      host: HostRef;
      props: {
        multiline?: boolean;
        onFocus?: () => void;
        onBlur?: () => void;
        onChangeText?: (s: string) => void;
        onSelectionChange?: (e: unknown) => void;
        value?: string;
      };
      /** The caret's typed line, null at the end; how far the box scrolled. */
      caret: { line: number | null; offset: number; tall: number };
    }
  >();
  /** The caret's line in the window; `follow` scrolls the box to it first. */
  const caretOf = (label: string, follow: boolean): Frame | null => {
    const input = inputs.get(label);
    const node = input?.host.current?.node;
    const lines = node?.getChild(0);
    const count = lines?.getChildCount() ?? 0;
    if (!input || !node || !lines || !count) return null;
    const box = frame(node);
    const { caret } = input;
    const tall = lines.getChild(0).getComputedHeight();
    const pad = node.getComputedPadding(Edge.Top);
    const room = box.height - pad - node.getComputedPadding(Edge.Bottom);
    const top = Math.min(caret.line ?? count - 1, count - 1) * tall;
    if (follow) {
      caret.offset = Math.min(caret.offset, top);
      caret.offset = Math.max(caret.offset, top + tall - room, 0);
    }
    return {
      x: box.x,
      y: box.y + pad + top - caret.offset,
      width: box.width,
      height: tall,
    };
  };
  let focused: string | null = null;
  /** The height the native scroll view still has while it animates. */
  let heldHeight: number | null = null;
  const focusedInput = () =>
    focused === null ? undefined : inputs.get(focused);
  let scroller: {
    scrollTo: (to: { y: number; animated?: boolean }) => void;
    measureInWindow: (done: Measured) => void;
    measureLayout: (relative: unknown, done: Measured) => void;
    getInnerViewRef: () => unknown;
    land: () => boolean;
    focused: () => void;
    bubbled: () => void;
    dragged: () => void;
    height: () => number | null;
    keyboardMoves: (top: number | null) => void;
    scrollEnabled: boolean;
  } | null = null;
  /** A host with its place in React Native's tree, for `parentElement`. */
  const inTree = (host: HostRef) =>
    host.current &&
    Object.defineProperty(host.current, "parentElement", {
      configurable: true,
      value: modalOf(host.current.host),
    });
  const measured = (host: HostRef, done: Measured) => {
    if (!host.current) return;
    const f = frame(host.current.node);
    done(f.x, f.y, f.width, f.height);
  };
  // A Reanimated shared value, kept in the drawing component's hooks.
  const useSharedValue = (init: unknown) => {
    const ref = standInHooks.useRef(init) as { current: unknown };
    return { get: () => ref.current, set: (v: unknown) => (ref.current = v) };
  };
  // An animation lands at once: what a test sees is where it settles.
  const animate = (
    to: unknown,
    _config?: unknown,
    done?: (finished: boolean) => void,
  ) => {
    done?.(true);
    return to;
  };
  const passThrough = (name: string) =>
    Object.defineProperty(
      (props: { children: unknown }) => props.children,
      "name",
      { value: name },
    );
  function Modal(props: {
    visible?: boolean;
    onDismiss?: () => void;
    children: unknown;
  }) {
    window = props;
    if (props.visible === false && !ios) return null;
    return h("View", {
      style: { width: phone.width, height: phone.height },
      children: props.children,
    });
  }
  const extra: Record<string, unknown> = {
    ...primitives,
    ...detentModel,
    ...fieldLook,
    followSheetKeyboardTop,
    formSheetKeyboardInset,
    pinnedBar,
    t,
    spokenText,
    MAX_REQUEST_TEXT,
    requestDescriptionProblem,
    flagCopy,
    workOrderCopy,
    copy: detentSheet,
    landingOf,
    reportDrafts: drafts,
    useFormLook: () => fieldLook.formLook(false),
    BusyForm: passThrough("BusyForm"),
    useShell: () => ({
      colors: new Proxy({}, { get: () => "#000" }),
      platform,
      fontScale,
      scheme,
      reduceMotion,
      type: phoneType[platform],
      motion: { pressScale: 1 },
    }),
    useBack: () => {},
    // frame.tsx's hooks, read from the safe-area context SheetInsets sets.
    useSafeAreaInsets: () => SafeAreaInsetsContext.current,
    SafeAreaInsetsContext,
    // It measures the window it is in, which here is the whole display.
    SafeAreaProvider: ({ children }: { children: unknown }) =>
      h(SafeAreaInsetsContext.Provider, { value: insets, children }),
    initialWindowMetrics: { insets },
    useTopInset: () => SafeAreaInsetsContext.current.top,
    useBottomInset: () => SafeAreaInsetsContext.current.bottom,
    useWindowDimensions: () => ({ width: phone.width, height: phone.height }),
    Keyboard: keyboard,
    AccessibilityInfo: {
      isReduceTransparencyEnabled: () => new Promise<boolean>(() => {}),
      addEventListener: () => ({ remove: () => {} }),
      setAccessibilityFocus: () => {},
      sendAccessibilityEvent: () => {},
    },
    SheetScroll,
    BarScope,
    SheetOpening,
    FieldReveal,
    RevealField,
    // The auth screens' own text cap: a sheet sets none.
    TextScaleOverride: { current: undefined },
    ...(firstFieldMeasures
      ? {}
      : { SheetFirstField: ({ children }: { children: unknown }) => children }),
    TextScaleCap: { Provider: (p: { children: unknown }) => p.children },
    ...more,
    useContext: (ctx: { current: unknown }) => ctx.current,
    useImperativeHandle: (ref: unknown, make: () => unknown) => {
      if (ref && typeof ref === "object")
        (ref as { current: unknown }).current = make();
    },
    // expo-haptics.
    impactAsync: () => Promise.resolve(),
    ImpactFeedbackStyle: { Light: "light" },
    usePanGesture: (pan: {
      onActivate(): void;
      onTouchesDown(e: object): void;
      onFinalize?(e: object): void;
    }) => {
      activatePan = pan.onActivate;
      panTouch = (down) =>
        down
          ? pan.onTouchesDown({
              allTouches: [{ x: 9, y: 300, absoluteX: 9, absoluteY: 700 }],
            })
          : pan.onFinalize?.({ canceled: true });
      return pan;
    },
    GestureStateManager: { activate: () => {}, fail: () => {} },
    GestureDetector: passThrough("GestureDetector"),
    GestureHandlerRootView: function GestureHandlerRootView(props: {
      style: unknown;
      children: unknown;
    }) {
      return h("View", { style: props.style, children: props.children });
    },
    // Reanimated: an animated style is read as it is now. The sheet's
    // (the modal one, not the scrim) is kept, as drawn, in `placed`.
    Reanimated: {
      View: function AnimatedView(props: Record<string, unknown>) {
        const style = flat(props.style);
        if (props.accessibilityViewIsModal && typeof style.top === "number")
          placed.push({
            top: style.top,
            opacity: typeof style.opacity === "number" ? style.opacity : 1,
          });
        return h("View", props);
      },
    },
    useSharedValue,
    useAnimatedStyle: (make: () => unknown) => make(),
    withSpring: animate,
    withTiming: animate,
    scheduleOnRN:
      more.scheduleOnRN ??
      ((run: (...a: unknown[]) => void, ...args: unknown[]) => run(...args)),
    Svg: () => h("View"),
    Defs: () => h("View"),
    LinearGradient: () => h("View"),
    Stop: () => h("View"),
    Rect: () => h("View"),
    Image: (props: { style: unknown }) => h("View", { style: props.style }),
    // The DetentSheet's transparent Modal fills the window. Told to go, an
    // iPhone's stays until `windowGone`; Android's goes at once.
    Modal: more.Modal ?? Modal,
    NativeModal: more.NativeModal ?? Modal,
    // on-the-spot-scene.ts's ScrollView (#930), as there: a vertical
    // ScrollView around a content view drawn `offset` up; scrollTo clamps
    // and sends onScroll; iOS keeps its offset when it shrinks, and pulls it
    // in within the commit when the content shrinks under it (onScroll a
    // pass later); an animated iOS scrollTo lands only after the passes.
    // Android brings a focused child back on screen when it shrinks
    // (onSizeChanged) and when it takes focus (requestChildFocus).
    //
    // Added here: Android keeps the focused EditText's caret line on screen
    // as typed text grows it (bringPointIntoView, requestRectangleOnScreen);
    // iOS doesn't (assumed from the focus evidence: no UIKit reveal under
    // React Native's scroll view). `scrollEnabled: false` stops a drag only.
    ScrollView: function ScrollView(props: {
      style?: unknown;
      contentContainerStyle: unknown;
      children: unknown;
      onScroll?: (e: unknown) => void;
      onFocus?: () => void;
      onScrollBeginDrag?: () => void;
      automaticallyAdjustKeyboardInsets?: boolean;
      scrollEnabled?: boolean;
      contentOffset?: { y: number };
      ref?: unknown;
    }) {
      const opensAt = props.contentOffset?.y ?? 0;
      const [offset, setOffset] = standInHooks.useState(opensAt) as [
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
          field: number;
          flight: number | null;
          late: number | null;
          inset: number;
        } | null;
      };
      was.current ??= {
        offset: opensAt,
        height: null,
        content: null,
        field: 0,
        flight: null,
        late: null,
        inset: 0,
      };
      const seen = was.current;
      seen.offset = offset;
      const send = (y: number) =>
        props.onScroll?.({ nativeEvent: { contentOffset: { x: 0, y } } });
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
            (heldHeight ?? host.current.node.getComputedHeight()) +
            seen.inset,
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
      const inContent = (node: Node) => {
        if (!content.current) return null;
        const top = frame(node).y - frame(content.current.node).y;
        return { top, bottom: top + node.getComputedHeight() };
      };
      const child = () => {
        const input = focusedInput()?.host.current;
        return input ? inContent(input.node) : null;
      };
      const caret = () => {
        const line = focused === null ? null : caretOf(focused, true);
        if (!line || !content.current) return null;
        const top = line.y - frame(content.current.node).y;
        return { top, bottom: top + line.height };
      };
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
        scrollEnabled: props.scrollEnabled !== false,
        measureInWindow: (done) => measured(host, done),
        measureLayout: (relative, done) =>
          host.current?.measureLayout(relative, done),
        getInnerViewRef: () => inTree(content),
        dragged: () => props.onScrollBeginDrag?.(),
        height: () => seen.height,
        // An iPhone's scroll view that keeps itself clear of the keyboard
        // (_keyboardWillChangeFrame): room under its content, and the line in
        // use brought just over the keyboard.
        keyboardMoves(top) {
          if (!ios || !props.automaticallyAdjustKeyboardInsets) return;
          if (!host.current) return;
          const box = frame(host.current.node);
          seen.inset = top === null ? 0 : Math.max(box.y + box.height - top, 0);
          // A field of one line comes whole; a longer one, to its last line.
          const input = focusedInput();
          const path = input?.host.current?.host ?? "";
          const mine = modalOf(path) === modalOf(host.current.host);
          const ends = (input?.props.multiline ? caret() : child())?.bottom;
          const past =
            top === null || !mine || ends === undefined || !content.current
              ? 0
              : frame(content.current.node).y + ends - top;
          scrollTo({ y: seen.offset + Math.max(past, 0), animated: false });
        },
        land() {
          if (seen.flight === null) return false;
          const to = seen.flight;
          seen.flight = null;
          move(to);
          send(to);
          return true;
        },
        bubbled: () => props.onFocus?.(),
        focused() {
          const c = child();
          seen.field = c ? c.bottom - c.top : 0;
          if (ios || !c || seen.height === null) return;
          const delta = onScreen(c, seen.height);
          if (delta !== 0) scrollTo({ y: seen.offset + delta });
        },
      };
      if (typeof props.ref === "function") props.ref(scroller);
      else if (props.ref && typeof props.ref === "object")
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
        if (old === null || seen.height === null) return;
        if (!ios && tall > old) {
          const c = caret();
          const field = child();
          const fieldWas = seen.field;
          seen.field = field ? field.bottom - field.top : 0;
          if (!c || seen.field <= fieldWas) return;
          const delta = onScreen(c, seen.height);
          if (delta !== 0) scrollTo({ y: seen.offset + delta });
          return;
        }
        if (!ios || tall >= old) return;
        const most = Math.max(tall - seen.height + seen.inset, 0);
        if (seen.offset <= most) return;
        move(most);
        seen.late = most;
      };
      return h("View", {
        testID: "scroll",
        ref: host,
        onLayout: resized,
        style: [props.style, { flexGrow: 1, flexShrink: 1 }],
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
    // A multiline TextInput: its own box (the shipped style: minHeight,
    // padding, border) around one 17pt line per typed line (at least one),
    // each scaling with the text size, so it grows as lines are typed, as a
    // multiline field with no height does. TextInput.State answers the
    // focused one, as React Native's TextInputState does. Once it is as tall
    // as its style lets it be, its text scrolls inside it and the last line,
    // where the caret is, stays in view, as on both platforms.
    TextInput: Object.assign(
      function TextInput(props: {
        style: unknown;
        accessibilityLabel?: string;
        ref?: { current: unknown } | null;
        value?: string;
        multiline?: boolean;
        onFocus?: () => void;
        onBlur?: () => void;
        onChangeText?: (s: string) => void;
      }) {
        const host = standInHooks.useRef(null) as HostRef;
        standInHooks.useEffect(() => {
          if (props.ref) props.ref.current = host.current;
        });
        const { accessibilityLabel: name } = props;
        if (name) {
          const caret = inputs.get(name)?.caret ?? {
            line: null,
            offset: 0,
            tall: 0,
          };
          inputs.set(name, { host, props, caret });
          standInHooks.useEffect(() => {
            if (!host.current) return;
            Object.assign(host.current, {
              setSelection: () => caretOf(name, true),
            });
            const tall = host.current.node.getComputedHeight();
            if (!ios && tall !== caret.tall) caretOf(name, true);
            caret.tall = tall;
          });
        }
        const lines = props.multiline
          ? Math.max(1, (props.value ?? "").split("\n").length)
          : 1;
        return h("View", {
          testID: "input",
          ref: host,
          accessibilityLabel: props.accessibilityLabel,
          style: [props.style, { justifyContent: "flex-end" }],
          children: h("View", {
            style: { flexGrow: 1, flexShrink: 0 },
            children: Array.from({ length: lines }, (_, i) =>
              h("HumText", {
                key: i,
                type: "body-large",
                lines: 1,
                children: "Ag",
              }),
            ),
          }),
        });
      },
      {
        State: {
          currentlyFocusedInput: () => {
            const input = focusedInput();
            return input?.host.current
              ? {
                  parentElement: modalOf(input.host.current.host),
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
  const sheet = mount(world, file, name, extra, [
    "auth/ui.tsx",
    "shell/DetentSheet.tsx",
    "shell/pinned-bar.tsx",
    "shell/frame.tsx",
    "shell/focus-reveal.ts",
    "work-orders/blocks.tsx",
    ...files,
  ]);
  const props = given ?? {
    origin: "qr",
    siteName: SITE,
    place,
    photoLimit: 5,
    paused: false,
    onClose: () => {
      closes++;
    },
    onSend: async () => null,
  };
  let last: Drawn | null = null;
  const pass = () => {
    const frames = sheet.show(() => {
      for (const c of contexts) c.reset();
      return props;
    });
    last = frames[frames.length - 1] as Drawn;
    return last;
  };
  const show = (held = 0) => {
    for (let i = 0; i < held; i++) pass();
    for (let flights = 0; flights < 8; flights++) {
      pass();
      if (!scroller?.land()) return last as Drawn;
    }
    throw new Error("the body's scroll never settled");
  };
  const current = () => last ?? show();
  /** Sends a focused input's event to the views around it, inmost first. */
  const bubble = (name: "onFocus" | "onBlur", input: HostRef) => {
    const from = input.current?.host;
    if (from === undefined) return;
    const around = current()
      .parts.filter(
        ({ type, props: { [name]: on }, path }) =>
          type === "View" &&
          typeof on === "function" &&
          path !== from &&
          from.startsWith(path),
      )
      .sort((a, b) => b.path.length - a.path.length);
    for (const { props: on } of around) (on[name] as () => void)();
  };
  const leave = () => {
    const input = focusedInput();
    focused = null;
    input?.props.onBlur?.();
    if (input) bubble("onBlur", input.host);
  };
  /** Time passes, each frame drawn and its scrolls landed. */
  const wait = (ms: number) => {
    if (!clock) throw new Error("the scene has no clock");
    for (let left = ms; left > 0; left -= frameMs) {
      clock(Math.min(left, frameMs));
      show();
    }
    return current();
  };
  const grabberPart = () => {
    const part = current().parts.find(
      (p) =>
        p.type === "Pressable" &&
        (p.props.accessibilityLabel === spokenText(copy.showAll) ||
          p.props.accessibilityLabel === spokenText(copy.showFewer)),
    );
    if (!part) throw new Error("no grabber");
    return part;
  };
  return {
    platform,
    fontScale,
    show: () => show(),
    activatePan: () => activatePan(),
    touch(down) {
      current();
      panTouch(down);
      return show();
    },
    unmount: sheet.unmount,
    listeners: keyboard.count,
    keyboardUp(held = 0) {
      current();
      if (ios && clock) {
        this.keyboardComing();
        return this.keyboardCome();
      }
      scroller?.keyboardMoves(keyboard.top());
      keyboard.show();
      return show(held);
    },
    keyboardComing() {
      current();
      heldHeight = scroller?.height() ?? null;
      scroller?.keyboardMoves(keyboard.top());
      keyboard.coming();
      clock?.(layoutComesMs);
      return show();
    },
    keyboardCome(meanwhile) {
      wait(iphoneKeyboardMs - layoutComesMs);
      keyboard.come();
      meanwhile?.();
      wait(layoutComesMs + frameMs);
      heldHeight = null;
      return wait(iphoneKeyboardMs);
    },
    keyboardDown() {
      current();
      scroller?.keyboardMoves(null);
      keyboard.hide();
      return show();
    },
    grabber() {
      (grabberPart().props.onPress as () => void)();
      return show();
    },
    press(label) {
      const part = current().parts.find(
        (p) =>
          (p.props.label === label || p.props.accessibilityLabel === label) &&
          typeof p.props.onPress === "function",
      );
      if (!part) throw new Error(`no press ${label}`);
      (part.props.onPress as () => void)();
      return show();
    },
    windowGone() {
      current();
      if (!ios || window.visible !== false)
        throw new Error("the window is still up");
      window.onDismiss?.();
      return show();
    },
    scrollTo(y) {
      current();
      if (!scroller?.scrollEnabled)
        throw new Error("the body doesn't scroll at half");
      scroller.dragged();
      scroller.scrollTo({ y, animated: false });
      return show();
    },
    focus(label) {
      current();
      const input = inputs.get(label);
      if (!input) throw new Error(`no input ${label}`);
      if (focused !== null && focused !== label) leave();
      focused = label;
      scroller?.focused();
      input.props.onFocus?.();
      // A TextInput's focus event bubbles to the views around it.
      bubble("onFocus", input.host);
      scroller?.bubbled();
      return show();
    },
    blur() {
      current();
      leave();
      return show();
    },
    type(text) {
      current();
      const input = focusedInput();
      if (!input) throw new Error("nothing focused");
      input.props.onChangeText?.(text);
      input.caret.line = null;
      show();
      input.props.onSelectionChange?.({
        nativeEvent: { selection: { start: text.length, end: text.length } },
      });
      if (focused !== null) caretOf(focused, true);
      return show();
    },
    caretOn(line) {
      current();
      const input = focusedInput();
      if (!input || focused === null) throw new Error("nothing focused");
      input.caret.line = line;
      caretOf(focused, true);
      const before = (input.props.value ?? "").split("\n").slice(0, line);
      const start = before.join("\n").length + (line > 0 ? 1 : 0);
      input.props.onSelectionChange?.({
        nativeEvent: { selection: { start, end: start } },
      });
      return show();
    },
    caret() {
      const line = focused === null ? null : caretOf(focused, false);
      if (!line) throw new Error("nothing focused");
      return line;
    },
    keyboardTall(height) {
      keyboard.tall(height);
      return this.keyboardUp();
    },
    textSize(scale) {
      world.fontScale = scale;
      return show();
    },
    keyboardTop: () => keyboard.metrics()?.screenY ?? null,
    detent: () =>
      grabberPart().props.accessibilityLabel === spokenText(copy.showAll)
        ? "half"
        : "full",
    scrollEnabled: () => {
      current();
      return scroller?.scrollEnabled ?? false;
    },
    closed: () => closes,
    at: (part) => frame(part.node),
    placed: () => [...placed],
  };
}

/** A style prop, arrays and falsy entries flattened, as StyleSheet.flatten. */
const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(flat))
    : style && typeof style === "object"
      ? (style as Record<string, unknown>)
      : {};

const said = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(said).join("")
    : typeof children === "string" || typeof children === "number"
      ? String(children)
      : "";

/** The last typed line of What's wrong?, in window coordinates. */
export function lastLineOf(drawn: Drawn): Frame {
  const lines = partsOf(drawn).input.node.getChild(0);
  return frame(lines.getChild(lines.getChildCount() - 1));
}

/** The parts #824 G1 measures. */
export function partsOf(drawn: Drawn) {
  const find = (test: (p: Drawn["parts"][number]) => boolean, what: string) => {
    const part = drawn.parts.find(test);
    if (!part) throw new Error(`no ${what}`);
    return part;
  };
  const named = (name: string) => (p: Drawn["parts"][number]) =>
    typeof p.type === "function" && p.type.name === name;
  const input = find(
    (p) =>
      p.props.testID === "input" && p.props.accessibilityLabel === fieldLabel,
    "What's wrong? input",
  );
  return {
    header: find(named("ScreenBar"), "sheet header"),
    bar: find(named("PinnedActionBar"), "pinned bar"),
    button: find(
      (p) => p.type === "Press" && p.props.label === copy.title,
      "Report a problem button",
    ),
    scroll: find((p) => p.props.testID === "scroll", "scroll view"),
    content: find((p) => p.props.testID === "content", "scroll content"),
    input,
    // The box around it: the field's outline is what a person sees.
    field: find(
      (p) => p.type === "View" && p !== input && input.path.startsWith(p.path),
      "What's wrong? field",
    ),
    label: find(
      (p) => p.type === "HumText" && said(p.props.children) === copy.prompt,
      "What's wrong? label",
    ),
  };
}
