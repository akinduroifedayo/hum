import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  followKeyboardTop,
  formSheetKeyboardInset,
} from "../src/work-orders/close-out-draft-model.ts";
import { type Look, stage } from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// A sheet's buttons stay above the keyboard (#1363). render-bar's window is
// 800 high, and a sheet ends at its bottom on both phones.
const WINDOW = 800;
const KEYBOARD = 464;

/** React Native's Keyboard, with its events sent by hand. */
function keyboard(shown: number | null = null) {
  type Listener = (event: object) => void;
  const listeners = new Map<string, Set<Listener>>();
  return {
    metrics: () => (shown === null ? null : { screenY: shown }),
    addListener(name: string, listener: Listener) {
      const all = listeners.get(name) ?? new Set();
      listeners.set(name, all.add(listener));
      return { remove: () => all.delete(listener) };
    },
    send(name: string, screenY = WINDOW) {
      for (const listener of listeners.get(name) ?? [])
        listener({
          duration: 250,
          easing: "keyboard",
          endCoordinates: { screenY },
        });
    },
  };
}

/** React Native's own view, as it draws with no keyboard to measure. */
function KeyboardAvoidingView(props: Record<string, unknown>) {
  return h("View", { style: props.style, children: props.children });
}

const slot = (style: object) => (props: { children?: unknown }) =>
  h("View", { style, children: props.children });

function sheet(look: Look, keys: ReturnType<typeof keyboard>) {
  const animated: object[] = [];
  const show = stage("asset-types/ui.tsx", "FormSheet", {
    ...look,
    extra: {
      followKeyboardTop,
      formSheetKeyboardInset,
      Keyboard: keys,
      KeyboardAvoidingView,
      LayoutAnimation: {
        Types: { keyboard: "keyboard" },
        configureNext: (move: object) => animated.push(move),
      },
      typePage: { cancel: "Cancel" },
      fieldForm: { close: "Close" },
      useBack: () => {},
      useBottomInset: () => 34,
      Modal: slot({ width: 390, height: WINDOW }),
      SafeAreaProvider: slot({ flex: 1 }),
      SafeAreaView: slot({}),
      Screen: slot({ flex: 1 }),
      ScrollView: slot({ flexGrow: 1, flexShrink: 1 }),
      SheetDismiss: slot({ width: 48, height: 48 }),
    },
    more: ["shell/keyboard-room.tsx"],
  });
  return {
    animated,
    draw: () =>
      show({
        title: "Add a person",
        onClose: () => {},
        children: h("View", { style: { height: 200 } }),
        footer: h("View", { testID: "save", style: { height: 56 } }),
      }),
  };
}

/** Where the bar that holds Save ends, from the top of the window. */
const barEnds = (drawn: Drawn) => {
  const save = drawn.parts.find((p) => p.props.testID === "save");
  assert.ok(save, "no Save");
  const bar = drawn.parts.find(
    (p) =>
      typeof p.type !== "function" &&
      p.path !== save.path &&
      save.path.startsWith(p.path) &&
      [p.props.style]
        .flat(9)
        .some((s) => (s as { borderTopWidth?: number })?.borderTopWidth === 1),
  );
  assert.ok(bar, "no bar");
  const box = frame(bar.node);
  return Math.round(box.y + box.height);
};

describe("a sheet with the keyboard up", () => {
  it("ends its bar at the iPhone keyboard's top, and at the bottom without it", () => {
    const keys = keyboard();
    const { animated, draw } = sheet({ platform: "ios" }, keys);
    assert.equal(barEnds(draw()), WINDOW);
    keys.send("keyboardWillShow", KEYBOARD);
    assert.equal(barEnds(draw()), KEYBOARD);
    assert.equal(animated.length, 1, "it moves with the keyboard");
    keys.send("keyboardWillChangeFrame", KEYBOARD - 40);
    assert.equal(barEnds(draw()), KEYBOARD - 40, "a taller keyboard");
    keys.send("keyboardWillHide");
    assert.equal(barEnds(draw()), WINDOW);
  });

  it("opens above an iPhone keyboard that is already up", () => {
    const { animated, draw } = sheet({ platform: "ios" }, keyboard(KEYBOARD));
    assert.equal(barEnds(draw()), KEYBOARD);
    assert.deepEqual(animated, []);
  });

  it("leaves Android's room to React Native", () => {
    for (const enabled of [true, false]) {
      const drawn = stage("shell/keyboard-room.tsx", "KeyboardRoom", {
        platform: "android",
        extra: {
          followKeyboardTop,
          formSheetKeyboardInset,
          Keyboard: keyboard(KEYBOARD),
          KeyboardAvoidingView,
        },
      })({ enabled, children: h("View", { style: { height: 200 } }) });
      const view = drawn.parts.find((p) => p.type === KeyboardAvoidingView);
      assert.equal(view?.props.behavior, "padding");
      assert.equal(view?.props.enabled, enabled);
    }
  });

  it("and the sheets with fields on several lines bring them above it", () => {
    // React Native does so for fields of one line only. The shared scroll view
    // does it for the rest, and is told what the button's bar takes.
    const read = (file: string) =>
      readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    for (const [file, tag] of [
      ["asset-types/ui.tsx", "<SheetScrollView\n"],
      ["work-orders/HoldSection.tsx", "<SheetScrollView\n"],
      ["work-orders/WorkOrdersScreen.tsx", "<SheetScrollView\n"],
      [
        "work-orders/PlannerWeekScreen.tsx",
        "<SheetScrollView\n ref={placeBody}\n obscured={clearance}\n",
      ],
    ] as const)
      assert.ok(read(file).replace(/\n\s+/g, "\n ").includes(tag), file);
    // The Inbox's pages scroll with the tab, which leaves the keyboard room.
    assert.ok(
      /automaticallyAdjustKeyboardInsets=\{\s*tab === "reports" \|\| inboxDetail\s*\}/.test(
        read("shell/PhoneShell.tsx"),
      ),
    );
  });

  it("is made in one place: no new file takes React Native's own view", () => {
    // It measures from the sheet's top, so an iPhone sheet falls short by its
    // offset. These draw over the whole window, are Android's, or move with
    // their own screen's redesign.
    const known = [
      "asset-types/ui.tsx",
      "auth/ui.tsx",
      "cost/TimeEntries.tsx",
      "labels/ScanScreen.tsx",
      "locations/LocationForm.tsx",
      "parts/PartIssues.tsx",
      "parts/PurchaseFixtureScreen.tsx",
      "parts/Transfers.tsx",
      "pms/PmForm.tsx",
      "shell/keyboard-room.tsx",
      "sites/SiteForm.tsx",
      "work-orders/HoldSection.tsx",
    ];
    const src = new URL("../src/", import.meta.url);
    const using = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx"))
      .filter((file) =>
        readFileSync(new URL(file, src), "utf8").includes(
          "<KeyboardAvoidingView",
        ),
      );
    assert.deepEqual(
      using.filter((file) => !known.includes(file)),
      [],
      "use KeyboardRoom from shell/keyboard-room.tsx",
    );
  });
});
