import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it, mock } from "node:test";
import * as session from "@hum/session";
import { spacing } from "@hum/tokens";
import { fieldForm, typePage } from "../src/asset-types/copy.ts";
import { focusedLine } from "../src/auth/look.ts";
import * as meterCopy from "../src/meters/copy.ts";
import { noneConfirmed } from "../src/meters/view.ts";
import * as checklist from "../src/work-orders/checklist.ts";
import { followKeyboardTop } from "../src/work-orders/close-out-draft-model.ts";
import { checklistCopy } from "../src/work-orders/copy.ts";
import { routeRunCopy } from "../src/work-orders/route-copy.ts";
import * as route from "../src/work-orders/route-run.ts";
import * as routeView from "../src/work-orders/route-run-view.ts";
import type { Part } from "./draw-part.ts";
import {
  clash,
  files as inboxFiles,
  phone as inboxPhone,
  late,
  NOW,
  copy as words,
  ZONE,
} from "./inbox-1352.ts";
import { type Drawn, h } from "./render-bar.ts";
import {
  type Phone,
  type Platform,
  phones,
  reportScene,
  type Scene,
} from "./report-problem-scene.ts";
import { flat, frame } from "./yoga-style.ts";

// An iPhone's keyboard covers a field in some sheets and pages (#1363). The
// scene holds the native scroll view at its old height until its animation
// ends, as measured on an iPhone 17: two repairs that asked only as the body
// was laid out passed every test before it did.

before(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: NOW });
});
const clock = (ms: number) => mock.timers.tick(ms);

/** Clear of the keyboard: the page's margin, past the line round the box. */
const air = spacing.lg + focusedLine;

// What scene supplies for these pages is the scene's own; the Inbox's
// stand-ins for them would draw no keyboard at all.
const {
  Keyboard: _keyboard,
  ScrollView: _scroll,
  TextInput: _input,
  useContext: _context,
  RevealField: _reveal,
  useKeyboardShown: _shown,
  useBottomInset: _bottom,
  AccessibilityInfo: _spoken,
  ...inbox
} = inboxPhone;

type Open = {
  platform?: Platform;
  reduceMotion?: boolean;
  phone?: Phone;
  file?: string;
  more?: Record<string, unknown>;
};
const open = (
  name: string,
  props: Record<string, unknown>,
  {
    platform = "ios",
    reduceMotion = false,
    phone = phones.ios,
    file = "../test/keyboard-pages-1363-probe.tsx",
    more = {},
  }: Open = {},
): Scene => {
  const scene = reportScene({
    platform,
    fontScale: 1,
    reduceMotion,
    phone,
    file,
    name,
    props,
    clock,
    more: {
      ...inbox,
      ...checklist,
      words: checklistCopy,
      ...(name === "InboxPage" ? { words, copy: words } : {}),
      stepRowsOf: () => [],
      typePage,
      fieldForm,
      followKeyboardTop,
      LayoutAnimation: { configureNext: () => {}, Types: {} },
      ...more,
    },
    files: [
      ...inboxFiles,
      "work-orders/ChecklistSection.tsx",
      "shell/keyboard-room.tsx",
    ],
  });
  scene.show();
  return scene;
};

const partOf = (drawn: Drawn, what: string, is: (part: Part) => boolean) => {
  const [part, ...more] = drawn.parts.filter(is);
  assert.ok(part && more.length === 0, `${more.length} more ${what}`);
  return part;
};
const inputOf = (drawn: Drawn, label: string) =>
  partOf(
    drawn,
    label,
    (p) => p.props.testID === "input" && p.props.accessibilityLabel === label,
  );
const buttonOf = (drawn: Drawn, label: string) =>
  partOf(drawn, label, (p) => p.type === "Press" && p.props.label === label);
const ends = (part: Part) => {
  const { y, height } = frame(part.node);
  return y + height;
};
const scrolled = (drawn: Drawn) =>
  frame(partOf(drawn, "page", (p) => p.props.testID === "scroll").node).y -
  frame(partOf(drawn, "content", (p) => p.props.testID === "content").node).y;

/** The box and its button, over the keyboard with air under the button. */
function sees(scene: Scene, drawn: Drawn, box: string, button: string) {
  const top = scene.keyboardTop();
  assert.ok(top !== null, "the keyboard is down");
  const body = partOf(drawn, "page", (p) => p.props.testID === "scroll");
  const field = frame(inputOf(drawn, box).node);
  assert.ok(field.y >= frame(body.node).y, `${box} starts at ${field.y}`);
  const under = top - ends(buttonOf(drawn, button));
  assert.ok(
    under >= spacing.lg - 0.5,
    `${button} is ${under} over the keyboard`,
  );
}

const step = (kind: "note" | "reading") => ({
  row: {
    step: {
      id: "s1",
      kind,
      title: kind === "note" ? "Leave a note" : "Measure vibration",
      section: "",
      required: false,
      reading_unit: kind === "reading" ? "mm/s" : null,
      reading_min: kind === "reading" ? 2 : null,
      reading_max: kind === "reading" ? 11 : null,
    },
    number: 4,
    status: "to_do",
    counted: null,
    outside: null,
    results: [],
    late: [],
    after_signoff: false,
    missing: false,
    offers_follow_up: false,
  },
  pending: new Map(),
  showMissing: false,
  checkpoint: false,
  active: true,
  first: true,
  onPick: () => {},
  sectionName: "",
  onStepLayout: () => {},
  save: () => ({ ok: true }),
  onOpenInbox: () => {},
  hasInboxItem: () => false,
});
/** A route's checkpoint, down to the meter read there. */
const checkpointPage = (on: Open) => {
  const reading = {
    number: 1,
    meter_id: "m1",
    required: true,
    meter: {
      meter: { id: "m1", name: "Run hours", unit: "hr", kind: "counter" },
      summary: { kind: "counter", flag_multiple: 3, recent_confirmed: [] },
      history: { readings: [] },
    },
    value: null,
    refused: null,
    missing: false,
  };
  const stop = {
    id: "cp1",
    number: 1,
    asset_id: "a1",
    shown: "to_do",
    steps: { sections: [] },
    held: { steps: [], meters: [] },
    readings: [reading],
    late: null,
  };
  const space = (height: number) => () => h("View", { style: { height } });
  return open(
    "CheckpointScreen",
    {
      screen: {
        run: { progress: { total: 4 }, checkpoints: [stop] },
        order: {},
        checklist: { known: true },
        data: { syncFailed: false, hasInboxItem: () => false },
        route: { recordReading: () => ({ ok: true }) },
        connection: "online",
        timeZone: ZONE,
        canRecord: true,
        assetOf: () => ({ name: "Air Compressor", code: "AC-1", place: null }),
        roleOf: () => null,
      },
      checkpoint: stop,
      covered: false,
      orders: [],
    },
    {
      ...on,
      file: "work-orders/RouteRun.tsx",
      more: {
        ...route,
        ...routeView,
        ...meterCopy,
        noneConfirmed,
        checklistCopy,
        words: routeRunCopy,
        StyleSheet: {
          absoluteFill: { height: (on.phone ?? phones.ios).height },
          hairlineWidth: 0.5,
          flatten: flat,
        },
        ScreenBar: space(118),
        SegmentBar: space(400),
        runBar: () => h("View", { style: { height: 80 } }),
        ChecklistStepList: () => null,
      },
    },
  );
};
const noteBox = checklistCopy.noteLabel("Leave a note");
const readingBox = checklistCopy.readingLabel("Measure vibration", "mm/s");

const item = {
  now: NOW,
  deviceId: "d1",
  timeZone: ZONE,
  locationTree: { nodes: new Map() },
  siteName: "North site",
  show: (value: unknown) => String(value ?? ""),
  onChanged: () => {},
  leave: (onLeave: () => void) => onLeave(),
  onDone: () => {},
  actions: {},
};
const lateEntry = { late: { ...item, item: late(), reviewer: true } };
const reason = session.spokenText(words.rejectReason("Marta Reyes"));

const cases: {
  what: string;
  at: (on: Open) => Scene;
  box: string;
  button: string;
  typed?: string;
}[] = [
  {
    what: "why a late entry is rejected",
    at: (on) => {
      const scene = open("InboxPage", lateEntry, on);
      scene.press("Reject with reason");
      return scene;
    },
    box: reason,
    button: words.rejectEntry,
    typed: "It was closed\nby mistake",
  },
  {
    what: "a corrected value",
    at: (on) => {
      const scene = open(
        "InboxPage",
        { clash: { ...item, item: clash() } },
        on,
      );
      scene.press("Neither is right? Enter corrected value");
      return scene;
    },
    box: "Name",
    button: words.saveCorrected,
  },
  {
    what: "a checklist note",
    at: (on) => open("StepPage", { step: step("note"), above: 560 }, on),
    box: noteBox,
    button: checklistCopy.saveNote,
    typed: "Seal is worn\non one side\nand dry",
  },
  {
    what: "a checklist reading",
    at: (on) => open("StepPage", { step: step("reading"), above: 560 }, on),
    box: readingBox,
    button: checklistCopy.saveReading,
    // Past its limits, a warning comes between the box and its button.
    typed: "14",
  },
  {
    what: "a meter read on a route",
    at: checkpointPage,
    box: checklistCopy.readingLabel("Run hours", "hr"),
    button: checklistCopy.saveReading,
  },
];

const standsOver = (on: Open) => {
  for (const { what, at, box, button, typed } of cases)
    it(`stands over it with its button: ${what}`, () => {
      const scene = at(on);
      // A page pulled about before the field is pressed is still brought up.
      scene.scrollTo(0);
      scene.focus(box);
      sees(scene, scene.keyboardUp(), box, button);
      if (typed) sees(scene, scene.type(typed), box, button);
      scene.unmount();
    });
};

describe("a field low on a page, with an iPhone's keyboard up", () => {
  standsOver({});

  it("and so does one pressed while the keyboard is up", () => {
    const scene = open("StepPage", { step: step("note"), above: 560 });
    scene.focus(noteBox);
    scene.keyboardUp();
    scene.scrollTo(0);
    scene.blur();
    scene.focus(noteBox);
    sees(scene, scene.show(), noteBox, checklistCopy.saveNote);
  });

  it("with its button and label, then its label, then alone, as it grows", () => {
    // A short iPhone leaves 289 points between the bar and the keyboard.
    const phone = { ...phones.ios, height: 667, keyboard: 260 };
    const [start, end] = [118, 407];
    const scene = open(
      "StepPage",
      { step: step("note"), above: 560 },
      { phone },
    );
    scene.focus(noteBox);
    scene.keyboardUp();
    const seen = new Set<string>();
    for (let lines = 1; lines <= 12; lines++) {
      const drawn = scene.type("Seal is worn\n".repeat(lines).trimEnd());
      const box = frame(inputOf(drawn, noteBox).node);
      const label = frame(
        partOf(
          drawn,
          "the label",
          (p) => p.type === "HumText" && p.props.children === noteBox,
        ).node,
      );
      const save = ends(buttonOf(drawn, checklistCopy.saveNote));
      const boxEnds = box.y + box.height + focusedLine;
      const all = save - label.y <= end - start;
      const labelled = boxEnds - label.y <= end - start;
      assert.ok(
        box.y >= start && boxEnds <= end + 0.5,
        `${lines} lines: ${box.y} to ${boxEnds}`,
      );
      assert.equal(label.y >= start - 0.5, labelled, `label, ${lines} lines`);
      assert.equal(save <= end + 0.5, all, `button, ${lines} lines`);
      seen.add(all ? "all" : labelled ? "label and box" : "box");
    }
    assert.deepEqual([...seen], ["all", "label and box", "box"]);
  });

  it("and stays where a person drags it", () => {
    for (const reduceMotion of [false, true]) {
      const scene = open(
        "StepPage",
        { step: step("note"), above: 560 },
        { reduceMotion },
      );
      scene.focus(noteBox);
      scene.keyboardComing();
      scene.scrollTo(40);
      assert.equal(Math.round(scrolled(scene.keyboardCome())), 40);
      scene.keyboardDown();
      scene.blur();
      scene.focus(noteBox);
      scene.keyboardComing();
      const drawn = scene.keyboardCome(() => scene.scrollTo(60));
      assert.equal(Math.round(scrolled(drawn)), 60);
      scene.scrollTo(80);
      clock(2000);
      assert.equal(Math.round(scrolled(scene.show())), 80);
      // Another field, or this one again, is brought back into sight.
      scene.blur();
      scene.focus(noteBox);
      sees(scene, scene.show(), noteBox, checklistCopy.saveNote);
      scene.unmount();
    }
  });

  it("and stays where a person dragged it when its bar grows", () => {
    for (const drag of [true, false]) {
      const props = { step: step("note"), above: 560, action: 52 };
      const scene = open("StepPage", props);
      scene.focus(noteBox);
      scene.keyboardUp();
      if (drag) scene.scrollTo(40);
      props.action = 160;
      scene.show();
      clock(2000);
      const drawn = scene.show();
      if (drag) assert.equal(Math.round(scrolled(drawn)), 40);
      else sees(scene, drawn, noteBox, checklistCopy.saveNote);
      scene.unmount();
    }
  });

  it("and stays at its end while the field there is in sight", () => {
    const scene = open("InboxPage", { clash: { ...item, item: clash() } });
    scene.press("Neither is right? Enter corrected value");
    scene.focus("Name");
    scene.keyboardUp();
    const end = scrolled(scene.scrollTo(5000));
    scene.blur();
    assert.equal(scrolled(scene.focus("Name")), end);
    scene.unmount();
  });

  it("and keeps its own scroll settings", () => {
    const scene = open("StepPage", { step: step("note"), above: 560 });
    const page = partOf(
      scene.show(),
      "page",
      (p) => typeof p.type === "function" && p.type.name === "ScrollView",
    );
    assert.equal(page.props.scrollEventThrottle, 64);
    scene.unmount();
  });

  it("and asks for nothing once the field or the page is left", () => {
    for (const leave of ["blur", "keyboardDown", "unmount"] as const) {
      const scene = open("StepPage", { step: step("note"), above: 560 });
      scene.focus(noteBox);
      scene.keyboardComing();
      scene[leave]();
      if (leave === "unmount") {
        assert.equal(scene.listeners("keyboardDidShow"), 0);
        clock(2000);
        continue;
      }
      const left = scrolled(scene.show());
      clock(2000);
      assert.equal(scrolled(scene.show()), left, leave);
      scene.unmount();
    }
  });

  it("and doesn't move before its keyboard is up, or without one", () => {
    const scene = open("StepPage", { step: step("note"), above: 760 });
    scene.focus(noteBox);
    const drawn = scene.type("Seal is worn\n".repeat(6));
    assert.equal(scrolled(drawn), 0);
    scene.unmount();
  });

  it("and is left alone for a field in a window over it", () => {
    const scene = open("CoveredPage", {});
    scene.focus("Find a part");
    assert.equal(scrolled(scene.keyboardUp()), 0);
    scene.blur();
    scene.focus("Find a part");
    assert.equal(scrolled(scene.show()), 0);
  });
});

describe("the last field of a long iPhone sheet", () => {
  it("stands clear of the keyboard once it has come", () => {
    const scene = open("LongForm", {});
    scene.focus("Model");
    const field = inputOf(scene.keyboardUp(), "Model");
    const under = (scene.keyboardTop() ?? 0) - ends(field);
    assert.ok(Math.abs(under - air) < 1, `${under} points of air`);
  });
});

// Android draws the app to the screen's edges, so its window, and the page in
// it, keep their height with the keyboard up.
describe("a field low on a page, with Android's keyboard up", () => {
  const on: Open = { platform: "android", phone: phones.android };
  const pageOf = (drawn: Drawn) =>
    frame(partOf(drawn, "page", (p) => p.props.testID === "scroll").node);
  standsOver(on);

  it("ends the page at the keyboard's top, and only while it is up", () => {
    const scene = open("StepPage", { step: step("note"), above: 560 }, on);
    const whole = pageOf(scene.focus(noteBox)).height;
    const { y, height } = pageOf(scene.keyboardUp());
    assert.equal(y + height, scene.keyboardTop());
    scene.keyboardDown();
    assert.equal(pageOf(scene.show()).height, whole);
    scene.unmount();
    assert.equal(scene.listeners("keyboardDidShow"), 0);
  });

  it("and is left alone for a field in a window over it", () => {
    const scene = open("CoveredPage", {}, on);
    const whole = pageOf(scene.focus("Find a part")).height;
    assert.equal(pageOf(scene.keyboardUp()).height, whole);
    scene.unmount();
  });
});

describe("every page that keeps itself clear of the keyboard", () => {
  it("asks for its field too", () => {
    for (const file of [
      "shell/PhoneShell.tsx",
      "work-orders/WorkOrdersScreen.tsx",
      "work-orders/RouteRun.tsx",
      "pms/PmPages.tsx",
    ]) {
      const source = readFileSync(
        new URL(`../src/${file}`, import.meta.url),
        "utf8",
      );
      const pages = source
        .split(/(?=<(?:Sheet)?ScrollView\b)/)
        .filter((part) => /^<(Sheet)?ScrollView\b/.test(part))
        .filter((part) => part.includes("automaticallyAdjustKeyboardInsets"));
      assert.equal(pages.length, 1, file);
      assert.ok(pages[0]?.startsWith("<SheetScrollView"), file);
    }
  });
});
