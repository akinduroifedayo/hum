import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme } from "@hum/tokens";
import { type Look, type Part, platforms, styleOf } from "./draw-part.ts";
import {
  closeOutSheet,
  inputs,
  type Screen,
  sheetParts,
  sheetProps,
} from "./phone-fields-1360-draw.ts";
import { states } from "./phone-fields-1360-states.ts";
import {
  around,
  button,
  has,
  inside,
  isTarget,
  looks,
  readable,
  right,
  said,
  set,
  texts,
  words,
} from "./phone-screen.ts";
import type { Drawn } from "./render-bar.ts";
import { reportScene } from "./report-problem-scene.ts";
import { frame } from "./yoga-style.ts";

// Close out's boxes and the work list's search are drawn as every other
// field (DESIGN.md *Forms and fields*, Phones), in every state they can be in.

const state = (name: string, look?: Look): Screen => {
  const open = states[name];
  assert.ok(open, `no state ${name}`);
  return open(look);
};
const boxOf = (drawn: Drawn, input: Part) =>
  around(drawn, input, (p) => styleOf(p).borderRadius !== undefined);
const inputOf = (drawn: Drawn, field = 0) => {
  const input = inputs(drawn)[field];
  assert.ok(input, `no field ${field}`);
  return input;
};
const bottom = (part: Part) => frame(part.node).y + frame(part.node).height;

/** What a screen reader says for each box, in each state that has one. */
const spoken: Record<string, readonly string[]> = {
  "typed, nothing yet": [
    "Problem, Required, kept as Other",
    "Cause, Required, kept as Other",
    "Remedy, Required, kept as Other",
  ],
  "note, nothing yet": ["Note (optional)"],
  "part, adding": ["Add a part"],
  "other, open": ["Problem, Other"],
  "other in a proposal, kept from before": ["Cause, Other"],
  "reason, nothing chosen": ["Reason (optional)"],
  "reason, Other": ["Reason, Required"],
  "follow-up, as Hum heard it": ["Follow-up"],
  "parts in a proposal, adding": ["Add a part"],
  "search, open": ["Find work, asset or location"],
};
const notes = [
  "note, nothing yet",
  "other, open",
  "other in a proposal, kept from before",
  "reason, nothing chosen",
  "reason, Other",
];
/** The words over the box, where they aren't the ones it is read by. */
const over: Record<string, string> = {
  "Problem, Required, kept as Other": "Problem · Required · kept as Other",
  "Cause, Required, kept as Other": "Cause · Required · kept as Other",
  "Remedy, Required, kept as Other": "Remedy · Required · kept as Other",
  "Problem, Other": "Problem",
  "Cause, Other": "Cause",
  "Reason, Required": "Reason · Required",
};

describe("one field on every screen", () => {
  it("is the shared box in every state, and nothing is cut", () => {
    for (const [name, open] of Object.entries(states))
      for (const look of looks) {
        const drawn = open(look).now();
        inside(drawn);
        const colors = humTheme[look.scheme];
        for (const input of inputs(drawn)) {
          const style = styleOf(boxOf(drawn, input));
          assert.equal(style.borderRadius, 12, name);
          assert.equal(style.backgroundColor, colors.surface, name);
          assert.ok(
            [colors.controlLine, colors.redlineText].includes(
              style.borderColor,
            ),
            `${name}: ${style.borderColor}`,
          );
          assert.equal(styleOf(input).fontSize, 16, name);
          assert.equal(styleOf(input).color, colors.textPrimary, name);
          readable(colors.textPrimary, [colors.surface]);
          readable(input.props.placeholderTextColor, [colors.surface]);
          readable(style.borderColor, [colors.surface, colors.canvas], 3);
        }
      }
  });

  it("stands on the page, not in a card", () => {
    const { surface } = humTheme.light;
    for (const name of [
      "typed, nothing yet",
      "note, nothing yet",
      "reason, nothing chosen",
      "follow-up, as Hum heard it",
      "search, open",
    ]) {
      const drawn = state(name).now();
      for (const input of inputs(drawn)) {
        const box = boxOf(drawn, input);
        const card = drawn.parts.find(
          (p) => has(p, box) && styleOf(p).backgroundColor === surface,
        );
        assert.equal(card, undefined, `${name} is in a card`);
      }
    }
  });

  it("says its name over the box, and aloud", () => {
    for (const [name, labels] of Object.entries(spoken))
      for (const look of looks) {
        const drawn = state(name, look).now();
        assert.deepEqual(
          inputs(drawn).map((p) => p.props.accessibilityLabel),
          labels,
          name,
        );
        if (name.startsWith("search")) continue;
        labels.forEach((label, i) => {
          const box = boxOf(drawn, inputOf(drawn, i));
          const line = texts(drawn)
            .filter((p) => said(p) === (over[label] ?? label))
            .findLast((p) => bottom(p) <= frame(box.node).y);
          assert.ok(line, `${label} isn't over its box`);
          set(line, "14/18");
          assert.equal(styleOf(line).fontWeight, "600", label);
          readable(line.props.color, [
            humTheme[look.scheme].surface,
            humTheme[look.scheme].canvas,
          ]);
        });
      }
  });

  it("starts at three lines for a long answer and one row for the rest", () => {
    for (const platform of platforms)
      for (const name of Object.keys(spoken)) {
        const drawn = state(name, { platform }).now();
        const row = platform === "ios" ? 52 : 56;
        const target = platform === "ios" ? 44 : 48;
        for (const input of inputs(drawn)) {
          const { height } = frame(boxOf(drawn, input).node);
          const least = notes.includes(name)
            ? row + 2 * 22
            : name.startsWith("search")
              ? target
              : row;
          assert.ok(
            Math.abs(height - least) <= 2,
            `${name}, ${platform}: ${height}, not ${least}`,
          );
        }
      }
  });

  it("is ready to type in where a press opened it", () => {
    for (const [name, ready] of [
      ["part, adding", true],
      ["other, open", true],
      ["search, open", true],
      ["note, nothing yet", undefined],
    ] as const)
      assert.equal(inputOf(state(name).now()).props.autoFocus, ready, name);
  });

  it("keeps lines where an answer can be long, and ends a part's name", () => {
    for (const platform of platforms) {
      for (const name of [...notes, "typed, nothing yet"]) {
        const { multiline, submitBehavior } = inputOf(
          state(name, { platform }).now(),
        ).props;
        assert.equal(multiline, true, name);
        assert.ok([undefined, "newline"].includes(submitBehavior as string));
      }
      const part = state("part, adding", { platform });
      part.type("Roller guide");
      part.submit();
      assert.equal(inputs(part.now()).length, 0);
      assert.ok(words(part.now(), "Roller guide"));
    }
  });
});

describe("what is wrong", () => {
  const inRed = (p: Part) => p.props.color === humTheme.light.redlineText;
  const cases: Record<string, readonly string[]> = {
    "typed, two missing": [
      "Add a cause. Pick one, or choose Other and say it in your own words.",
      "Add a remedy. Pick one, or choose Other and say it in your own words.",
    ],
    "note, refused": ["Use 2,000 characters or fewer."],
    "other, blank": ["Say it in your own words, or pick from the list."],
    "reason, Other and blank": [
      "Required with Other. Type why Ana can’t confirm.",
    ],
    "reason, too long": ["Use 500 characters or fewer."],
    "follow-up, blank": ["Enter a follow-up title."],
  };
  it("turns the box red and stands right under it", () => {
    for (const [name, errors] of Object.entries(cases))
      for (const look of looks) {
        const { redlineText, surface, canvas } = humTheme[look.scheme];
        const drawn = state(name, look).now();
        const wrong = inputs(drawn)
          .map((input) => boxOf(drawn, input))
          .filter((box) => styleOf(box).borderColor === redlineText);
        assert.equal(wrong.length, errors.length, name);
        errors.forEach((error, i) => {
          const line = words(drawn, error);
          const gap =
            frame(line.node).y - bottom(wrong[i] as (typeof wrong)[0]);
          assert.ok(gap >= 0 && gap <= 12, `${error} is ${gap} from its box`);
          assert.equal(line.props.color, redlineText);
          readable(redlineText, [surface, canvas]);
        });
      }
  });

  it("leaves the note alone when another field is refused", () => {
    const screen = closeOutSheet({
      work: "preventive",
      complete: () => ({ ok: false, field: "cause", problem: "too_long" }),
    });
    screen.tap("Complete");
    const drawn = screen.now();
    assert.equal(screen.did.length, 2, JSON.stringify(screen.did));
    const { borderColor } = styleOf(boxOf(drawn, inputOf(drawn)));
    assert.equal(borderColor, humTheme.light.controlLine);
  });

  it("goes once the answer is typed", () => {
    const { redlineText } = humTheme.light;
    for (const [name, text] of [
      ["other, blank", "Belt walked off"],
      ["reason, Other and blank", "Off sick today"],
      ["reason, too long", "Off sick today"],
      ["reason, changed meanwhile", "Off sick today"],
      ["follow-up, blank", "Order a pulley"],
      ["follow-up, too long", "Order a pulley"],
    ] as const) {
      const screen = state(name);
      screen.type(text);
      const drawn = screen.now();
      const { borderColor } = styleOf(boxOf(drawn, inputOf(drawn)));
      assert.notEqual(borderColor, redlineText, name);
      assert.equal(texts(drawn).filter(inRed).length, 0, name);
    }
  });

  it("is said once, where the box isn't the one to change", () => {
    const drawn = state("reason, changed meanwhile").now();
    const { redlineText } = humTheme.light;
    const box = boxOf(drawn, inputOf(drawn));
    assert.notEqual(styleOf(box).borderColor, redlineText);
    const red = texts(drawn).filter(inRed);
    assert.equal(red.length, 1, red.map(said).join(" | "));
  });
});

describe("the buttons in a box", () => {
  it("are full targets inside it", () => {
    const cases: Record<string, string> = {
      "part, adding": "Add",
      "search, open": "Close search",
      "search, words that match": "Clear search",
    };
    for (const [name, label] of Object.entries(cases))
      for (const look of looks) {
        const drawn = state(name, look).now();
        const box = boxOf(drawn, inputOf(drawn));
        const end = button(drawn, label);
        assert.ok(has(box, end), `${label} is outside the box`);
        isTarget(end, look.platform);
        assert.ok(right(frame(end.node)) <= right(frame(box.node)) + 0.5);
        assert.ok(
          frame(inputOf(drawn).node).width >= 100,
          `${name}: ${frame(inputOf(drawn).node).width} to type in`,
        );
      }
  });
});

describe("the sheet itself", () => {
  const sheet = (
    props: Record<string, unknown>,
    platform: (typeof platforms)[number] = "ios",
  ) =>
    reportScene({
      platform,
      fontScale: 1,
      file: "work-orders/CloseOutSheet.tsx",
      name: "CloseOutSheet",
      props,
      more: {
        ...sheetParts,
        outsideSheet: {
          scrollEnabled: true,
          overScrollMode: "auto",
          onScroll: () => {},
        },
        KeyboardRoom: ({ children }: { children: unknown }) => children,
      },
    });

  it("stands at half while a list over it scrolls by itself", () => {
    const scene = sheet(sheetProps([]));
    scene.show();
    assert.equal(scene.detent(), "half");
    assert.equal(scene.scrollEnabled(), false);
    scene.press("Problem, Required: Choose from the site list");
    assert.equal(scene.detent(), "half");
    assert.equal(scene.scrollEnabled(), true);
    scene.unmount();
  });

  // Android draws the list inside the sheet, which stands at full under it.
  it("leaves a list over it its own scroll on Android", () => {
    const scene = sheet(sheetProps([]), "android");
    const lists = (drawn: ReturnType<typeof scene.show>) =>
      drawn.parts
        .filter(
          ({ type }) =>
            typeof type === "function" && type.name === "ScrollView",
        )
        // Unset, React Native takes "auto".
        .map((part) => part.props.overScrollMode ?? "auto");
    assert.deepEqual(lists(scene.show()), ["never"]);
    const open = scene.press("Problem, Required: Choose from the site list");
    assert.deepEqual(lists(open), ["never", "auto"]);
    scene.unmount();
  });

  it("keeps what is typed as a draft when it is put away", () => {
    const cases = [
      {
        answers: { work: "preventive" },
        box: "Note (optional)",
        kept: { note: "Second belt this year" },
      },
      {
        answers: { listsKnown: false, online: false },
        box: "Cause, Required, kept as Other",
        kept: { cause: { key: "other", text: "Second belt this year" } },
      },
    ] as const;
    for (const { answers, box, kept } of cases) {
      const did: unknown[] = [];
      const scene = sheet(sheetProps(did, answers));
      scene.show();
      scene.focus(box);
      scene.type("Second belt this year");
      assert.deepEqual(did, []);
      scene.press("Cancel");
      assert.deepEqual(did, [{ save: kept }, "closed"]);
      scene.unmount();
    }
  });
});
