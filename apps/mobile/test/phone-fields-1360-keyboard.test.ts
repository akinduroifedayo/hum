import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import { followKeyboardTop } from "../src/work-orders/close-out-draft-model.ts";
import { type Part, platforms } from "./draw-part.ts";
import {
  proposalProps,
  reasonProps,
  sheetParts,
  sheetProps,
} from "./phone-fields-1360-draw.ts";
import { has, typeName } from "./phone-screen.ts";
import { type Drawn, h, standInHooks } from "./render-bar.ts";
import {
  type Phone,
  phones,
  reportScene,
  type Scene,
} from "./report-problem-scene.ts";
import { type Frame, flat, frame } from "./yoga-style.ts";

// With the keyboard up, the box being typed in and the button that ends it
// both stay in sight, in Close out and in the screens over it.

/** Over all of the sheet, or, drawn by itself, over all of the window. */
const fillOf = ({ width, height }: Phone, name: string) => {
  return {
    position: "absolute",
    top: 0,
    left: 0,
    ...(name === "CloseOutSheet" ? { right: 0, bottom: 0 } : { width, height }),
  };
};

const shortPhone: Phone = {
  width: 375,
  height: 667,
  topInset: 20,
  bottomInset: 0,
  keyboard: 260,
};

const shippedRoom = {
  followKeyboardTop,
  LayoutAnimation: { configureNext: () => {}, Types: {} },
};
const standInRoom = (platform: "ios" | "android", drawn: () => Scene) => ({
  /**
   * Ends where the keyboard starts, as shell/keyboard-room.tsx does: on
   * iPhone from the window's bottom, on Android from its own.
   */
  KeyboardRoom: function KeyboardRoom({ children }: { children: unknown }) {
    const own = standInHooks.useRef(0) as { current: number };
    const top = drawn().keyboardTop();
    const end = platform === "ios" ? phones.ios.height : own.current;
    return h("View", {
      onLayout: (e: { nativeEvent: { layout: Frame } }) => {
        const { y, height } = e.nativeEvent.layout;
        own.current = y + height;
      },
      style: {
        flex: 1,
        paddingBottom: top === null ? 0 : Math.max(end - top, 0),
      },
      children,
    });
  },
});

type Open = {
  /** The keyboard takes its time, as an iPhone's does. */
  clock?: (ms: number) => void;
  phone?: Phone;
  name?: string;
  props?: Record<string, unknown>;
  more?: Record<string, unknown>;
};

const open = (
  platform: "ios" | "android",
  {
    name = "CloseOutSheet",
    props = sheetProps([]),
    more = {},
    clock,
    phone = phones[platform],
  }: Open = {},
): Scene => {
  const scene: Scene = reportScene({
    platform,
    fontScale: 1,
    file: "work-orders/CloseOutSheet.tsx",
    name,
    props,
    clock,
    phone,
    files: clock ? ["shell/keyboard-room.tsx"] : [],
    more: {
      ...sheetParts,
      outsideSheet: { scrollEnabled: true, onScroll: () => {} },
      StyleSheet: {
        absoluteFill: fillOf(phone, name),
        flatten: flat,
        hairlineWidth: 0.5,
      },
      ...(clock ? shippedRoom : standInRoom(platform, () => scene)),
      ...more,
    },
  });
  return scene;
};

const only = (drawn: Drawn, what: string, is: (part: Part) => boolean) => {
  const [part, ...more] = drawn.parts.filter(is);
  assert.ok(part && more.length === 0, `${more.length} more ${what}`);
  return part;
};
/** The words before the first comma name a box: the rest says how it stands. */
const nameOf = (label: unknown) => String(label).split(",")[0];
const inputOf = (drawn: Drawn, label: string) =>
  only(
    drawn,
    `boxes for ${label}`,
    (p) =>
      p.props.testID === "input" &&
      nameOf(p.props.accessibilityLabel) === nameOf(label),
  );
const buttonOf = (drawn: Drawn, label: string) =>
  only(
    drawn,
    `buttons for ${label}`,
    (p) => p.type === "Press" && p.props.label === label,
  );
/** Where a part is in its own window: here a form sheet is drawn in the page. */
const inWindow = (drawn: Drawn, part: Part) => {
  const windows = drawn.parts
    .filter((p) => typeName(p) === "Modal" && has(p, part))
    .map((p) => frame(p.node).y);
  const { y, height } = frame(part.node);
  return { y: y - Math.max(0, ...windows), height };
};

/** In sight: over the keyboard and the button bar, and not cut by the body. */
const clear = (scene: Scene, drawn: Drawn, what: string, part: Part) => {
  const top = scene.keyboardTop();
  assert.ok(top !== null, "the keyboard is down");
  const box = inWindow(drawn, part);
  const ends = drawn.parts
    .filter((p) => p.props.testID === "scroll" && has(p, part))
    .map((p) => inWindow(drawn, p));
  const start = Math.max(0, ...ends.map((e) => e.y));
  const bars = drawn.parts
    .filter((p) => typeName(p) === "PinnedActionBar" && !has(p, part))
    .map((p) => inWindow(drawn, p).y);
  const end = Math.min(top, ...bars, ...ends.map((e) => e.y + e.height));
  assert.ok(
    box.y >= start - 0.5 && box.y + box.height <= end + 0.5,
    `${what} is ${box.y} to ${box.y + box.height}, in sight ${start} to ${end}`,
  );
};

const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `line ${i + 1}`).join("\n");
const problem = "Problem, Required: Choose from the site list";
const ownWords = "Other, Say it in your own words";

type Case = {
  what: string;
  open?: Open;
  /** How a person gets to the box. */
  to?: string[];
  box: string;
  /** Typed once it is in use. */
  type?: string;
  /** Typed, then left and opened again. */
  long?: string;
  button?: string;
  /** What the button leaves when the answer is empty. */
  empty?: boolean;
};

const cases: Case[] = [
  {
    what: "Other",
    to: [problem, ownWords],
    box: "Problem, Other",
    button: "Done",
    empty: true,
  },
  {
    what: "Other, three lines",
    to: [problem, ownWords],
    box: "Problem, Other",
    type: lines(3),
    button: "Done",
  },
  {
    what: "a part",
    to: ["Add a part"],
    box: "Add a part",
    type: "Roller guide",
    button: "Add",
  },
  ...["Problem", "Cause", "Remedy"].map((field) => ({
    what: `${field}, typed`,
    open: {
      props: sheetProps([], { listsKnown: false, online: false }),
    },
    box: `${field}, Required, kept as Other`,
    type: "Worn pulley",
    long: lines(3),
  })),
  {
    what: "the note",
    open: { props: sheetProps([], { work: "preventive" }) },
    box: "Note (optional)",
    long: lines(8),
  },
  {
    what: "why someone can't confirm",
    open: { name: "ConfirmForScreen", props: reasonProps([]) },
    to: ["Other"],
    box: "Reason, Required",
    button: "Confirm for Ana",
    empty: true,
  },
  {
    what: "why someone can't confirm, eight lines",
    open: { name: "ConfirmForScreen", props: reasonProps([]) },
    box: "Reason (optional)",
    long: lines(8),
    button: "Confirm for Ana",
  },
  {
    what: "a follow-up",
    open: {
      name: "ProposalEditor",
      props: proposalProps([], "follow_up", { title: "Order a pulley" }),
    },
    box: "Follow-up",
    type: " ",
    button: "Done",
    empty: true,
  },
];

describe("the keyboard leaves the box and its button in sight", () => {
  for (const platform of platforms)
    for (const { what, open: shown, to = [], box, ...then } of cases)
      it(`${what}, ${platform}`, () => {
        const scene = open(platform, shown);
        scene.show();
        for (const label of to) scene.press(label);
        scene.focus(box);
        const sees = (drawn: Drawn, when: string) => {
          clear(scene, drawn, `${box} ${when}`, inputOf(drawn, box));
          if (then.button)
            clear(
              scene,
              drawn,
              `${then.button} ${when}`,
              buttonOf(drawn, then.button),
            );
        };
        sees(scene.keyboardUp(), "as the keyboard comes");
        if (then.type) sees(scene.type(then.type), "typed in");
        if (then.long) {
          scene.type(then.long);
          scene.keyboardDown();
          scene.blur();
          scene.focus(box);
          sees(scene.keyboardUp(), "opened again");
        }
        if (then.empty && then.button)
          sees(scene.press(then.button), "with nothing in it");
        scene.unmount();
      });
});

// The body of a short sheet had nowhere to scroll while the native scroll view
// still had its old height, and nothing asked again after it (#1363).
describe("and once an iPhone's keyboard has taken its time to come", () => {
  before(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"] });
  });
  after(() => mock.timers.reset());
  // On the shorter one the reason in `Confirm for` starts under the keyboard.
  for (const [size, phone] of [
    ["an iPhone 17", phones.ios],
    ["a short iPhone", shortPhone],
  ] as const)
    for (const { what, open: shown, to = [], box, ...then } of cases)
      it(`${what}, ${size}`, () => {
        const scene = open("ios", {
          ...shown,
          phone,
          clock: (ms) => mock.timers.tick(ms),
        });
        scene.show();
        for (const label of to) scene.press(label);
        scene.focus(box);
        const typed = then.type ?? then.long;
        if (typed) scene.type(typed);
        const drawn = scene.keyboardUp();
        clear(scene, drawn, box, inputOf(drawn, box));
        if (then.button)
          clear(scene, drawn, then.button, buttonOf(drawn, then.button));
        scene.unmount();
      });
});
