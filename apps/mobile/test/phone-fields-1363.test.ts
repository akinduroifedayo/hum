import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { dayWithYear, spokenText } from "@hum/session";
import { humTheme, phoneSizes, phoneType } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { firstRun, server as serverCopy } from "../src/auth/copy.ts";
import { atNoon, dateRoom, openingDay } from "../src/auth/date-field.ts";
import * as fieldLook from "../src/auth/look.ts";
import { calendarDay } from "../src/pm-compliance/model.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import {
  type Look,
  type Part,
  platforms,
  schemes,
  stage,
  styleOf,
} from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The shared fields, dates, choices and sheets of #1363, drawn from their
// shipped source: DESIGN.md "Forms and fields" and "Dates and times", Phones.

const sizes = [1, 1.5, 3.1];
const looks: Required<Pick<Look, "platform" | "scheme" | "fontScale">>[] =
  platforms.flatMap((platform) =>
    schemes.flatMap((scheme) =>
      sizes.map((fontScale) => ({ platform, scheme, fontScale })),
    ),
  );

const auth = "auth/ui.tsx";
const dates = "auth/DateField.tsx";
const types = "asset-types/ui.tsx";
const sheets = "shell/SiteSheet.tsx";
const press = () => {};

const said = (part: Part): string => {
  const read = (el: unknown): string =>
    Array.isArray(el)
      ? el.map(read).join("")
      : typeof el === "string" || typeof el === "number"
        ? String(el)
        : "";
  return read(part.props.children);
};
const texts = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "HumText");
const words = (drawn: Drawn, text: string) => {
  const found = texts(drawn).find((p) => said(p) === text);
  assert.ok(found, `no words ${text}`);
  return found;
};
const noWords = (drawn: Drawn, text: string) =>
  assert.ok(!texts(drawn).some((p) => said(p) === text), `${text} is shown`);
const icons = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "Icon");
const icon = (drawn: Drawn, name: string) => {
  const found = icons(drawn).find((p) => p.props.name === name);
  assert.ok(found, `no icon ${name}`);
  return found;
};
const pressable = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "Press");
const button = (drawn: Drawn, label: string) => {
  const found = pressable(drawn).find((p) => p.props.label === label);
  assert.ok(found, `no button ${label}`);
  return found;
};
const tap = (part: Part) => (part.props.onPress as () => void)();
const named = (drawn: Drawn, name: string) => {
  const found = drawn.parts.find(
    (p) => typeof p.type === "function" && p.type.name === name,
  );
  assert.ok(found, `no ${name}`);
  return found;
};
const hosts = (drawn: Drawn) =>
  drawn.parts.filter((p) => typeof p.type !== "function");
/** The host part with this corner radius, the outermost first. */
const cornered = (drawn: Drawn, radius: number, key = "borderRadius") =>
  hosts(drawn)
    .filter((p) => styleOf(p)[key] === radius)
    .at(-1);

const right = (box: { x: number; width: number }) => box.x + box.width;
const bottom = (box: { y: number; height: number }) => box.y + box.height;
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) <= 0.51, `${what}: ${a}, not ${b}`);
const isTarget = (box: { height: number }, platform: string) =>
  assert.ok(
    box.height >= (platform === "ios" ? 44 : 48) - 0.01,
    `${box.height} high`,
  );
const inside = (drawn: Drawn) => {
  for (const part of texts(drawn)) {
    // The words measured off screen, never seen.
    if (drawn.parts.some((p) => styleOf(p).width === 10000 && has(p, part)))
      continue;
    const box = frame(part.node);
    assert.ok(
      box.x >= -0.5 && right(box) <= 390.5,
      `${said(part)} is cut: ${box.x} to ${right(box)}`,
    );
  }
};
const has = (outer: Part, inner: Part) =>
  inner.path !== outer.path && inner.path.startsWith(outer.path);

/** What a person types in: as tall as its lines and its padding. */
function TextInput(props: Record<string, unknown>) {
  return h("View", {
    style: props.style,
    children: h("View", { style: { height: 22 } }),
  });
}

/** A form that is being sent, and the fields it is asked to keep in view. */
const form = (busy = false, shown: unknown[] = []) => ({
  ...fieldLook,
  t,
  spokenText,
  firstRun,
  serverCopy,
  TextInput,
  useFormLook: () => fieldLook.formLook(busy),
  RevealField: "reveal",
  TextScaleOverride: "scale",
  useContext: (context: string) =>
    context === "reveal"
      ? (_: unknown, on: boolean) => shown.push(on)
      : undefined,
});

const place = (
  name: string,
  look: Look = {},
  { busy, shown }: { busy?: boolean; shown?: unknown[] } = {},
) => stage(auth, name, { ...look, extra: { ...form(busy, shown) } });

const input = (drawn: Drawn) => named(drawn, "TextInput").props;
const fieldBox = (drawn: Drawn) => {
  const box = cornered(drawn, 12);
  assert.ok(box, "no field box");
  return box;
};

describe("a field", () => {
  it("is a box of its own under its label, on both phones", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = place(
        "Field",
        look,
      )({
        label: "Meter name",
        value: "",
        placeholder: "Pump hours",
        onChangeText: press,
      });
      const label = words(drawn, "Meter name");
      assert.deepEqual(label.props.text, {
        ...phoneType[look.platform].rowMeta,
      });
      assert.equal(styleOf(label).fontWeight, "600");
      assert.equal(label.props.color, colors.textPrimary);
      const box = fieldBox(drawn);
      const style = styleOf(box);
      assert.equal(style.borderWidth, 1);
      assert.equal(style.borderColor, colors.controlLine);
      assert.equal(style.backgroundColor, colors.surface);
      assert.equal(style.minHeight, look.platform === "ios" ? 52 : 56);
      near(
        frame(box.node).y - bottom(frame(label.node)),
        6,
        "between the label and the box",
      );
      if (look.fontScale === 1)
        near(
          frame(box.node).height,
          look.platform === "ios" ? 52 : 56,
          "field height",
        );
      const typed = input(drawn);
      assert.equal(styleOf(named(drawn, "TextInput")).fontSize, 16);
      // The label is said once, by the field itself.
      assert.equal(typed.accessibilityLabel, "Meter name");
      assert.equal(label.props.accessible, false);
      assert.equal(
        label.props.importantForAccessibility,
        "no-hide-descendants",
      );
      for (const ground of [colors.surface, colors.canvas])
        assert.ok(contrastRatio(style.borderColor, ground) >= 3);
      for (const ink of [colors.textPrimary, typed.placeholderTextColor])
        assert.ok(contrastRatio(ink as string, colors.surface) >= 4.5);
      inside(drawn);
    }
  });

  it("has a 2 px ring while it is typed in, and stays in view", () => {
    for (const platform of platforms)
      for (const scheme of schemes) {
        const colors = humTheme[scheme];
        const shown: unknown[] = [];
        const show = place("Field", { platform, scheme }, { shown });
        const props = { label: "Name", value: "Pump", onChangeText: press };
        const before = show(props);
        const was = styleOf(named(before, "TextInput"));
        (input(before).onFocus as (e: object) => void)({});
        assert.deepEqual(shown, [true]);
        const drawn = show(props);
        const style = styleOf(fieldBox(drawn));
        assert.equal(style.borderWidth, 2);
        assert.equal(style.borderColor, colors.focus);
        assert.ok(contrastRatio(colors.focus, colors.surface) >= 3);
        // The thicker outline moves no words.
        const now = styleOf(named(drawn, "TextInput"));
        assert.equal(now.paddingHorizontal + 2, was.paddingHorizontal + 1);
        assert.equal(now.paddingVertical + 2, was.paddingVertical + 1);
        (input(drawn).onBlur as (e: object) => void)({});
        assert.deepEqual(shown, [true, false]);
        assert.equal(styleOf(fieldBox(show(props))).borderWidth, 1);
      }
  });

  it("stays in view in a step as well, where it grows with its words", () => {
    const shown: unknown[] = [];
    const show = stage("work-orders/step-blocks.tsx", "StepInput", {
      extra: form(false, shown),
    });
    const props = { label: "Note", value: "", onChange: press };
    const drawn = show(props);
    assert.deepEqual(shown, [], "a field at rest moves nothing");
    (input(drawn).onFocus as () => void)();
    assert.equal(shown.at(-1), true);
    const typing = shown.length;
    show({ ...props, value: "Two lines", multiline: true });
    assert.ok(shown.length > typing, "it grew out of view");
    assert.ok(shown.every(Boolean));
    (input(show(props)).onBlur as () => void)();
    assert.equal(shown.at(-1), false);
  });

  it("says what is wrong under it, with the alert icon, in place of its help", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const props = {
        label: "Runs per week",
        value: "200",
        help: "Between 1 and 168.",
        onChangeText: press,
      };
      const calm = place("Field", look)(props);
      assert.equal(
        words(calm, "Between 1 and 168.").props.color,
        colors.textSecondary,
      );
      assert.equal(icons(calm).length, 0);
      const error = "Enter a number from 1 to 168.";
      const drawn = place("Field", look)({ ...props, error });
      const line = words(drawn, error);
      assert.equal(line.props.color, colors.redlineText);
      assert.equal(icon(drawn, "alert").props.color, colors.redlineText);
      noWords(drawn, "Between 1 and 168.");
      assert.equal(styleOf(fieldBox(drawn)).borderColor, colors.redlineText);
      assert.ok(
        frame(line.node).y >= bottom(frame(fieldBox(drawn).node)),
        "the error is not under the field",
      );
      const live = drawn.parts.find(
        (p) => p.props.accessibilityLiveRegion === "polite",
      );
      assert.ok(live && has(live, line), "the error is not announced");
      for (const ground of [colors.surface, colors.canvas])
        assert.ok(contrastRatio(colors.redlineText, ground) >= 4.5);
      inside(drawn);
    }
  });

  it("has its unit inside at the right, and in its spoken name", () => {
    for (const look of looks) {
      const props = {
        label: "Interval",
        value: "30",
        unit: "days",
        onChangeText: press,
      };
      const drawn = place("Field", look)(props);
      const unit = words(drawn, "days");
      assert.equal(unit.props.color, humTheme[look.scheme].textSecondary);
      assert.equal(unit.props.accessible, false);
      const box = frame(fieldBox(drawn).node);
      assert.ok(right(frame(unit.node)) <= right(box) - 1);
      assert.ok(right(frame(unit.node)) >= right(box) - 20, "not at the end");
      assert.deepEqual(styleOf(named(drawn, "TextInput")).fontVariant, [
        "tabular-nums",
      ]);
      assert.equal(input(drawn).accessibilityLabel, "Interval, days");
      const spoken = place(
        "Field",
        look,
      )({
        ...props,
        spoken: "Every, in days",
      });
      assert.equal(input(spoken).accessibilityLabel, "Every, in days");
      inside(drawn);
    }
  });

  it("keeps a long unit on its line, and half the box for the figure in large text", () => {
    for (const look of looks) {
      const drawn = place(
        "Field",
        look,
      )({
        label: "Open the work order",
        value: "14",
        unit: "days before",
        onChangeText: press,
      });
      const box = frame(fieldBox(drawn).node);
      const unit = frame(words(drawn, "days before").node);
      if (look.fontScale === 1) {
        // One line of 22, though it takes more than half the box.
        assert.ok(unit.height < 2 * 22 - 1, `${unit.height} high`);
      } else
        assert.ok(unit.width <= box.width / 2 + 0.51, `${unit.width} wide`);
      const figure = frame(named(drawn, "TextInput").node);
      assert.ok(figure.width > 0 && right(figure) <= unit.x + 0.51);
      inside(drawn);
    }
  });

  it("is plain words, not a greyed box, where nobody can change it", () => {
    for (const look of looks) {
      const drawn = place(
        "Field",
        look,
      )({
        label: "Code",
        value: "PMP",
        editable: false,
      });
      assert.ok(!drawn.parts.some((p) => styleOf(p).borderWidth));
      const value = words(drawn, "PMP");
      assert.equal(value.props.color, humTheme[look.scheme].textPrimary);
      assert.equal(value.props.accessibilityLabel, "Code, PMP");
      assert.ok(
        !drawn.parts.some(
          (p) => typeof p.type === "function" && p.type.name === "TextInput",
        ),
      );
    }
  });

  it("grows a note from three lines to eight, then scrolls", () => {
    for (const { platform, fontScale } of looks) {
      const drawn = place("Field", { platform, fontScale })({
        label: "Note",
        value: "",
        multiline: true,
        onChangeText: press,
      });
      const style = styleOf(named(drawn, "TextInput"));
      const text = (height: number) => height - 2 * style.paddingVertical;
      near(text(style.minHeight), 3 * 22 * fontScale, "least");
      near(text(style.maxHeight), 8 * 22 * fontScale, "most");
      assert.equal(style.textAlignVertical, "top");
    }
  });

  it("dims and takes no typing or press while the form is sent", () => {
    const busy = { busy: true };
    const field = place(
      "Field",
      {},
      busy,
    )({
      label: "Name",
      value: "Pump",
      onChangeText: press,
    });
    assert.equal(input(field).editable, false);
    assert.equal(input(field).value, "Pump");
    assert.ok(hosts(field).some((p) => styleOf(p).opacity === 0.6));
    const search = place(
      "SearchField",
      {},
      busy,
    )({
      label: "Find",
      value: "pu",
      onChangeText: press,
    });
    assert.equal(input(search).editable, false);
    assert.equal(pressable(search).length, 0);
    for (const [name, props] of [
      ["ChoiceField", { label: "Site", value: "North", onPress: press }],
      [
        "SegmentedField",
        {
          label: "Units",
          choices: [{ value: "us", label: "US" }],
          value: "us",
          onChange: press,
        },
      ],
      ["ServerRow", { name: "Hum Cloud", onChange: press }],
    ] as const) {
      const drawn = place(name, {}, busy)(props);
      assert.ok(
        pressable(drawn).every((p) => !p.props.onPress),
        name,
      );
      assert.ok(
        hosts(drawn).some((p) => styleOf(p).opacity === 0.6),
        name,
      );
    }
  });
});

describe("two short numbers", () => {
  it("share a row, and stand one under the other at large text", () => {
    for (const { platform, fontScale } of looks) {
      const drawn = place("FieldPair", { platform, fontScale })({
        children: ["From", "To"].map((key) =>
          h("View", { key, testID: key, style: { height: 80 } }),
        ),
      });
      const [from, to] = ["From", "To"].map((id) => {
        const part = drawn.parts.find((p) => p.props.testID === id);
        assert.ok(part);
        return frame(part.node);
      });
      assert.ok(from && to);
      if (fontScale === 1) {
        assert.equal(from.y, to.y);
        near(from.width, to.width, "equal widths");
        near(to.x - right(from), 12, "between them");
      } else {
        assert.equal(from.x, to.x);
        near(from.width, 390, "the whole width");
        assert.ok(to.y >= bottom(from) + 16);
      }
    }
  });
});

describe("a search field", () => {
  it("has a magnifier, its name, and a full target that clears it", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      let value = "pump";
      const show = place("SearchField", look);
      const props = () => ({
        label: "Search assets",
        value,
        onChangeText: (next: string) => {
          value = next;
        },
      });
      const drawn = show(props());
      const box = fieldBox(drawn);
      assert.equal(styleOf(box).borderColor, colors.controlLine);
      isTarget(frame(box.node), look.platform);
      assert.equal(icon(drawn, "search").props.size, 18);
      assert.equal(input(drawn).accessibilityLabel, "Search assets");
      assert.equal(input(drawn).placeholder, "Search assets");
      const clear = button(drawn, "Clear search");
      isTarget(frame(clear.node), look.platform);
      assert.ok(right(frame(clear.node)) <= right(frame(box.node)) + 0.5);
      tap(clear);
      assert.equal(value, "");
      const empty = show(props());
      assert.equal(pressable(empty).length, 0);
      isTarget(frame(fieldBox(empty).node), look.platform);
    }
  });

  it("leaves a code as typed, and checks spelling only where words are kept", () => {
    const props = { label: "Search", value: "", onChangeText: press };
    const typed = input(place("SearchField")(props));
    assert.equal(typed.autoCorrect, false);
    assert.equal(typed.autoCapitalize, "none");
    assert.equal(typed.spellCheck, false);
    const kept = place("SearchField")({ ...props, spellCheck: true });
    assert.equal(input(kept).spellCheck, true);
  });

  it("shows where the typing goes", () => {
    for (const scheme of schemes) {
      const show = place("SearchField", { scheme });
      const props = { label: "Search", value: "", onChangeText: press };
      (input(show(props)).onFocus as (e: object) => void)({});
      const style = styleOf(fieldBox(show(props)));
      assert.equal(style.borderWidth, 2);
      assert.equal(style.borderColor, humTheme[scheme].focus);
    }
  });
});

describe("a field that opens a list", () => {
  it("looks like a field, with the way in at its end and the answer said", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      let opened = 0;
      const drawn = place(
        "ChoiceField",
        look,
      )({
        label: "Asset type",
        value: "Centrifugal pump",
        onPress: () => opened++,
      });
      const field = button(drawn, "Asset type, Centrifugal pump");
      const style = styleOf(field);
      assert.equal(style.borderRadius, 12);
      assert.equal(style.borderColor, colors.controlLine);
      const box = frame(field.node);
      const least = look.platform === "ios" ? 52 : 56;
      if (look.fontScale === 1) near(box.height, least, "height");
      else assert.ok(box.height >= least);
      const arrow = frame(icon(drawn, "chevron-down").node);
      near(right(box) - right(arrow), 16, "arrow to the edge");
      tap(field);
      assert.equal(opened, 1);
      inside(drawn);
    }
  });
});

describe("one of a few short words", () => {
  const choices = [
    { value: "us", label: "US" },
    { value: "metric", label: "Metric" },
    { value: "both", label: "Both" },
  ];
  const show = (look: Look, more: object = {}) =>
    place(
      "SegmentedField",
      look,
    )({
      label: "Units",
      choices,
      value: "metric",
      onChange: press,
      ...more,
    });

  it("is a row of equal buttons, the chosen one outlined in blue", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = show(look);
      const boxes = choices.map(({ label }) =>
        frame(button(drawn, label).node),
      );
      for (const box of boxes) {
        assert.ok(box.height >= 47.99);
        near(box.width, boxes[0]?.width ?? 0, "equal widths");
      }
      if (look.fontScale === 1)
        for (const box of boxes) assert.equal(box.y, boxes[0]?.y);
      const chosen = styleOf(button(drawn, "Metric"));
      assert.equal(chosen.borderWidth, 2);
      assert.equal(chosen.borderColor, colors.link);
      assert.equal(chosen.backgroundColor, colors.focusBg);
      const other = styleOf(button(drawn, "US"));
      assert.equal(other.borderWidth, 1);
      assert.equal(other.borderColor, colors.controlLine);
      assert.ok(contrastRatio(colors.link, colors.focusBg) >= 4.5);
      for (const label of ["US", "Metric"]) {
        const part = button(drawn, label);
        const word = texts(drawn).find((p) => has(part, p));
        assert.equal(
          word?.props.color,
          label === "Metric" ? colors.link : colors.textPrimary,
        );
      }
      inside(drawn);
    }
  });

  it("is a named choice of one, and says which", () => {
    const picked: string[] = [];
    const drawn = show({}, { onChange: (v: string) => picked.push(v) });
    const group = drawn.parts.find(
      (p) => p.props.accessibilityRole === "radiogroup",
    );
    assert.equal(group?.props.accessibilityLabel, "Units");
    const states = choices.map(({ label }) => {
      const part = button(drawn, label);
      assert.equal(part.props.role, "radio");
      return (part.props.state as { checked: boolean }).checked;
    });
    assert.deepEqual(states, [false, true, false]);
    tap(button(drawn, "Both"));
    assert.deepEqual(picked, ["both"]);
  });

  it("stacks its buttons before a word would split", () => {
    const long = ["Preventive", "Corrective", "Inspection"].map((label) => ({
      value: label,
      label,
    }));
    const drawn = show({ fontScale: 3.1 }, { choices: long });
    const [first, second] = long.map(({ label }) =>
      frame(button(drawn, label).node),
    );
    assert.ok(first && second);
    assert.equal(first.x, second.x);
    assert.ok(second.y >= bottom(first));
  });
});

describe("the mark on a chosen option", () => {
  const mark = (look: Look, chosen: boolean, many: boolean) =>
    stage(sheets, "ChosenMark", look)({ chosen, many });

  it("is a blue tick on iPhone", () => {
    for (const scheme of schemes)
      for (const many of [false, true]) {
        const tick = icon(mark({ scheme }, true, many), "check").props;
        assert.equal(tick.size, 20);
        assert.equal(tick.color, humTheme[scheme].link);
      }
  });

  it("is a blue radio or tick box on Android, outlined when off", () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const look: Look = { platform: "android", scheme };
      const shape = (chosen: boolean, many: boolean) => {
        const drawn = mark(look, chosen, many);
        const [box] = hosts(drawn).filter((p) => styleOf(p).borderWidth);
        assert.ok(box);
        return { drawn, box: styleOf(box) };
      };
      const [radio, box] = [shape(true, false), shape(true, true)];
      assert.ok(radio.box.borderRadius * 2 >= radio.box.width, "a circle");
      assert.ok(box.box.borderRadius * 2 < box.box.width, "a square");
      assert.equal(radio.box.borderColor, colors.link);
      assert.ok(
        hosts(radio.drawn).some(
          (p) =>
            styleOf(p).backgroundColor === colors.link &&
            styleOf(p).width < radio.box.width,
        ),
        "no dot",
      );
      assert.equal(box.box.backgroundColor, colors.link);
      assert.equal(icon(box.drawn, "check").props.color, colors.surface);
      assert.ok(contrastRatio(colors.surface, colors.link) >= 3);
      for (const many of [false, true]) {
        const off = shape(false, many);
        assert.equal(off.box.borderColor, colors.controlLine);
        assert.equal(off.box.backgroundColor, undefined);
        assert.equal(hosts(off.drawn).length, 1);
      }
    }
  });
});

const slot =
  (style: object = {}) =>
  (props: { style?: unknown; children?: unknown }) =>
    h("View", { style: [style, props.style], children: props.children });

/** What the sheets need of the phone: the window, the keyboard and the bars. */
const phone = {
  ...form(),
  filterOptions,
  t,
  typePage: { cancel: "Cancel" },
  fieldForm: { close: "Close" },
  useBottomInset: () => 34,
  useBack: press,
  Modal: slot({ width: 390, height: 800 }),
  KeyboardAvoidingView: slot(),
  KeyboardRoom: slot(),
  SafeAreaProvider: slot({ flex: 1 }),
  SafeAreaView: slot(),
  Screen: slot(),
  ScrollView: (props: { contentContainerStyle?: unknown; children: unknown }) =>
    h("View", {
      style: { flexGrow: 1, flexShrink: 1 },
      children: h("View", {
        style: [{ flexShrink: 0 }, props.contentContainerStyle],
        children: props.children,
      }),
    }),
  SheetDismiss: slot({ width: 48, height: 48 }),
};

describe("a sheet of choices", () => {
  const show = (count: number, look: Look = {}, more: object = {}) => {
    const drawIt = stage(types, "OptionSheet", {
      ...look,
      extra: phone,
      more: [auth, sheets],
    });
    const props = {
      title: "Asset type",
      options: Array.from({ length: count }, (_, i) => ({
        id: `o${i}`,
        label: `Type ${i + 1}`,
      })),
      selected: "o1",
      onPick: press,
      onClose: press,
      ...more,
    };
    return () => drawIt(props);
  };
  const row = (drawn: Drawn, n: number) => button(drawn, `Type ${n}`);

  it("marks the chosen row and no other, and says so", () => {
    for (const platform of platforms)
      for (const scheme of schemes)
        for (const count of [3, 6]) {
          const link = humTheme[scheme].link;
          const drawn = show(count, { platform, scheme })();
          for (let n = 1; n <= count; n++) {
            const part = row(drawn, n);
            const chosen = n === 2;
            const blue = hosts(drawn).some(
              (p) =>
                has(part, p) &&
                (p.props.color === link || styleOf(p).borderColor === link),
            );
            assert.equal(blue, chosen, `row ${n}`);
            assert.deepEqual(
              part.props.state,
              platform === "ios" ? { selected: chosen } : { checked: chosen },
            );
            assert.equal(
              part.props.role,
              platform === "ios" ? "button" : "radio",
            );
            assert.ok(
              frame(part.node).height >= (platform === "ios" ? 52 : 56) - 0.01,
            );
          }
        }
  });

  it("has a search and how many match once there are more than seven", () => {
    for (const platform of platforms) {
      noInput(show(7, { platform })());
      const list = show(12, { platform });
      const drawn = list();
      assert.equal(input(drawn).accessibilityLabel, "Search, Asset type");
      noWords(drawn, "12 / 12");
      (input(drawn).onChangeText as (v: string) => void)("Type 1");
      const found = list();
      const count = words(found, "4 / 12");
      assert.equal(count.props.accessibilityLiveRegion, "polite");
      assert.equal(count.props.tabular, true);
      (input(found).onChangeText as (v: string) => void)("valve");
      words(list(), "No matching options");
    }
  });

  it("has round corners of 18, and a full Cancel button on iPhone", () => {
    let closed = 0;
    const short = show(3, {}, { onClose: () => closed++ })();
    assert.ok(cornered(short, 18), "the short iPhone list");
    const cancel = button(short, "Cancel");
    assert.equal(frame(cancel.node).height, 56);
    tap(cancel);
    assert.equal(closed, 1);
    assert.ok(cornered(show(9)(), 18), "the long iPhone list");
    const android = show(3, { platform: "android" })();
    assert.ok(cornered(android, 18, "borderTopLeftRadius"));
    assert.ok(cornered(android, 18, "borderTopRightRadius"));
  });
});

const noInput = (drawn: Drawn) =>
  assert.ok(
    !drawn.parts.some(
      (p) => typeof p.type === "function" && p.type.name === "TextInput",
    ),
    "a search field",
  );

describe("a form in a sheet", () => {
  const show = (look: Look, more: object = {}) =>
    stage(types, "FormSheet", { ...look, extra: phone, more: [auth, sheets] })({
      title: "Add a meter",
      onClose: press,
      children: h("View", { testID: "fields", style: { height: 200 } }),
      ...more,
    });

  it("has its buttons in a solid bar with a line above it", () => {
    for (const platform of platforms)
      for (const scheme of schemes)
        for (const bottomSheet of [false, true]) {
          const colors = humTheme[scheme];
          const drawn = show(
            { platform, scheme },
            {
              bottom: bottomSheet,
              footer: h("View", { testID: "save", style: { height: 56 } }),
            },
          );
          const save = drawn.parts.find((p) => p.props.testID === "save");
          const bar = hosts(drawn).find((p) => styleOf(p).borderTopWidth === 1);
          assert.ok(save && bar && has(bar, save), "the bar holds its button");
          const style = styleOf(bar);
          assert.equal(style.borderTopColor, colors.hairline);
          assert.equal(style.backgroundColor, colors.surface);
          for (const key of Object.keys(style))
            assert.doesNotMatch(key, /shadow|elevation/i);
        }
  });

  it("keeps clear of the phone's bottom edge, but not over a keyboard that covers it", () => {
    const under = (platform: "ios" | "android", keyboard: boolean) => {
      const drawn = stage(types, "FormSheet", {
        platform,
        extra: {
          ...phone,
          useBottomInset: () => 34,
          useKeyboardShown: () => keyboard,
        },
        more: [auth, sheets],
      })({
        title: "Add a meter",
        onClose: press,
        children: h("View", { style: { height: 200 } }),
        footer: h("View", { testID: "save", style: { height: 56 } }),
      });
      const save = drawn.parts.find((p) => p.props.testID === "save");
      const bar = hosts(drawn).find((p) => styleOf(p).borderTopWidth === 1);
      assert.ok(save && bar);
      return bottom(frame(bar.node)) - bottom(frame(save.node));
    };
    for (const platform of platforms) {
      near(under(platform, false), 34, platform);
      near(under(platform, true), 16, `${platform}, keyboard up`);
    }
  });

  it("keeps the confirm on Android at 48, and says when it is off or busy", () => {
    let saved = 0;
    const confirm = {
      label: "Save",
      disabled: false,
      busy: false,
      onPress: () => saved++,
    };
    const android: Look = { platform: "android" };
    const on = button(show(android, { confirm }), "Save");
    assert.equal(styleOf(on).borderRadius, 12);
    assert.equal(frame(on.node).height, 48);
    tap(on);
    assert.equal(saved, 1);
    for (const state of [{ disabled: true }, { busy: true }]) {
      const off = button(
        show(android, { confirm: { ...confirm, ...state } }),
        "Save",
      );
      assert.equal(off.props.onPress, undefined);
      assert.deepEqual(off.props.state, {
        disabled: true,
        busy: Boolean("busy" in state),
      });
    }
  });
});

describe("a date", () => {
  /** What Android's dialog was opened with, latest last. */
  type Picker = {
    mode: string;
    accentColor?: string;
    value: Date;
    minimumDate?: Date;
    maximumDate?: Date;
    onValueChange: (event: object, date: Date) => void;
  };
  function DateTimePicker() {
    return h("View", { style: { height: 330 } });
  }
  const opened: Picker[] = [];
  const parts = (busy?: boolean) => ({
    ...form(busy),
    openingDay,
    atNoon,
    dateRoom,
    dayWithYear,
    calendarDay,
    DateTimePicker,
    DateTimePickerAndroid: {
      open: (picker: Picker) => opened.push(picker),
    },
  });
  const day = (
    name: "DateField" | "DateRow",
    look: Look = {},
    extra: Record<string, unknown> = parts(),
  ) => stage(dates, name, { ...look, extra, more: [auth] });
  const props = {
    label: "Due",
    value: "2026-12-23",
    today: "2026-12-01",
    onChange: press,
  };
  const noCalendar = (drawn: Drawn) =>
    assert.ok(
      !drawn.parts.some((p) => p.type === DateTimePicker),
      "the calendar is open",
    );

  it("is in words with the calendar icon, in a field of its own", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = day("DateField", look)(props);
      words(drawn, "Due");
      const value = words(drawn, dayWithYear("2026-12-23"));
      assert.match(said(value), /23/);
      assert.equal(value.props.color, colors.textPrimary);
      const box = hosts(drawn).find((p) => styleOf(p).borderWidth === 1);
      assert.ok(box);
      assert.equal(styleOf(box).borderColor, colors.controlLine);
      assert.equal(styleOf(box).borderRadius, 12);
      const least = look.platform === "ios" ? 52 : 56;
      if (look.fontScale === 1) near(frame(box.node).height, least, "height");
      const open = button(drawn, `Due, ${said(value)}`);
      isTarget(frame(open.node), look.platform);
      assert.ok(has(open, icon(drawn, "calendar")));
      inside(drawn);
    }
  });

  it("is a row under a machine's facts too: two of them make a range", () => {
    for (const look of looks) {
      const drawn = day("DateRow", look)({ ...props, onClear: press });
      const value = words(drawn, dayWithYear("2026-12-23"));
      const open = button(drawn, `Due, ${said(value)}`);
      isTarget(frame(open.node), look.platform);
      assert.ok(!drawn.parts.some((p) => styleOf(p).borderRadius));
      const label = frame(words(drawn, "Due").node);
      if (look.fontScale === 1)
        assert.ok(frame(value.node).x >= right(label), "at the row's end");
      else
        assert.ok(
          frame(value.node).y >= bottom(label) - 0.51,
          "under its label",
        );
      inside(drawn);
    }
  });

  it("opens the iPhone calendar in place, and a tapped day counts at once", () => {
    for (const name of ["DateField", "DateRow"] as const) {
      const picked: string[] = [];
      const show = day(name);
      const at = {
        ...props,
        minimum: "2026-12-10",
        maximum: "2027-01-31",
        onChange: (value: string) => picked.push(value),
      };
      const label = `Due, ${dayWithYear("2026-12-23")}`;
      const closed = show(at);
      noCalendar(closed);
      assert.deepEqual(button(closed, label).props.state, { expanded: false });
      tap(button(closed, label));
      const open = show(at);
      assert.deepEqual(button(open, label).props.state, { expanded: true });
      noWords(open, "Use this date");
      const picker = named(open, "DateTimePicker").props as unknown as Picker;
      assert.equal(picker.mode, "date");
      assert.equal(picker.accentColor, humTheme.light.link);
      assert.equal(calendarDay(picker.value), "2026-12-23");
      assert.equal(calendarDay(picker.minimumDate as Date), "2026-12-10");
      assert.equal(calendarDay(picker.maximumDate as Date), "2027-01-31");
      picker.onValueChange({}, atNoon("2026-12-24"));
      assert.deepEqual(picked, ["2026-12-24"]);
      // Closing it without a tap changes nothing.
      tap(button(open, label));
      noCalendar(show(at));
      assert.deepEqual(picked, ["2026-12-24"]);
    }
  });

  it("is Hum's blue in light, and the phone's own in dark, where today's number is white on it", () => {
    for (const [scheme, blue] of [
      ["light", humTheme.light.link],
      ["dark", undefined],
    ] as const) {
      for (const name of ["DateField", "DateRow"] as const) {
        const show = day(name, { scheme });
        tap(button(show(props), `Due, ${dayWithYear("2026-12-23")}`));
        const picker = named(show(props), "DateTimePicker").props;
        assert.equal(picker.accentColor, blue, name);
      }
      if (blue) assert.ok(contrastRatio("#FFFFFF", blue) >= 4.5);
    }
    assert.ok(contrastRatio("#FFFFFF", humTheme.dark.link) < 3);
  });

  it("opens Android's own dialog, with the same limits", () => {
    opened.length = 0;
    const picked: string[] = [];
    const show = day("DateField", { platform: "android" });
    const at = {
      ...props,
      minimum: "2026-12-10",
      onChange: (value: string) => picked.push(value),
    };
    const label = `Due, ${dayWithYear("2026-12-23")}`;
    const field = button(show(at), label);
    assert.equal(field.props.state, undefined);
    tap(field);
    noCalendar(show(at));
    const [picker] = opened;
    assert.ok(picker);
    assert.equal(calendarDay(picker.minimumDate as Date), "2026-12-10");
    assert.equal(picker.maximumDate, undefined);
    picker.onValueChange({}, atNoon("2026-12-28"));
    assert.deepEqual(picked, ["2026-12-28"]);
  });

  it("can take the day it opens on while there is none", () => {
    const picked: string[] = [];
    const show = day("DateField");
    const empty = {
      ...props,
      value: "",
      empty: "No date",
      minimum: "2026-12-10",
      onChange: (value: string) => picked.push(value),
    };
    const drawn = show(empty);
    assert.equal(
      words(drawn, "No date").props.color,
      humTheme.light.textSecondary,
    );
    tap(button(drawn, "Due, No date"));
    tap(button(show(empty), "Use this date"));
    assert.deepEqual(picked, ["2026-12-10"]);
    noCalendar(show(empty));
  });

  it("has Clear where the date is optional, and only then", () => {
    for (const name of ["DateField", "DateRow"] as const)
      for (const platform of platforms) {
        let cleared = 0;
        const show = day(name, { platform });
        const optional = { ...props, onClear: () => cleared++ };
        const clear = button(show(optional), "Clear, Due");
        const box = frame(clear.node);
        isTarget(box, platform);
        assert.ok(right(box) <= 390.5);
        tap(clear);
        assert.equal(cleared, 1);
        for (const other of [props, { ...optional, value: "" }])
          assert.ok(
            !pressable(show(other)).some((p) => p.props.label === "Clear, Due"),
          );
      }
  });

  it("is quiet and takes no press while it is off", () => {
    for (const name of ["DateField", "DateRow"] as const) {
      const drawn = day(name)({ ...props, onClear: press, disabled: true });
      const value = words(drawn, dayWithYear("2026-12-23"));
      assert.equal(value.props.color, humTheme.light.textSecondary);
      assert.equal(words(drawn, "Clear").props.color, humTheme.light.textMuted);
      assert.equal(pressable(drawn).length, 2);
      assert.ok(pressable(drawn).every((p) => !p.props.onPress));
    }
  });

  it("dims, closes its calendar and takes no press while the form is sent", () => {
    for (const name of ["DateField", "DateRow"] as const)
      for (const platform of platforms) {
        let busy = false;
        const show = day(
          name,
          { platform },
          { ...parts(), useFormLook: () => fieldLook.formLook(busy) },
        );
        const at = { ...props, onClear: press };
        const label = `Due, ${dayWithYear("2026-12-23")}`;
        tap(button(show(at), label));
        busy = true;
        const sent = show(at);
        noCalendar(sent);
        words(sent, dayWithYear("2026-12-23"));
        assert.equal(pressable(sent).length, 2);
        assert.ok(pressable(sent).every((p) => !p.props.onPress));
        const dimmed = hosts(sent).filter((p) => styleOf(p).opacity === 0.6);
        assert.equal(dimmed.length, 1, "dimmed once");
      }
  });

  it("lets nobody end a guest's stay, or start a rate, before today", () => {
    opened.length = 0;
    const guest = stage("people/GuestEndDate.tsx", "GuestEndDate", {
      platform: "android",
      extra: parts(),
      more: [dates, auth],
    })({ today: "2026-12-24", value: "", onChange: press });
    tap(button(guest, "Access ends after, Choose an end date"));
    assert.equal(calendarDay(opened[0]?.minimumDate as Date), "2026-12-24");
    const labour = readFileSync(
      new URL("../src/labour/LabourSettingsScreen.tsx", import.meta.url),
      "utf8",
    );
    const from = labour.split("<DateField")[1]?.split("/>")[0] ?? "";
    assert.match(from, /mobile\.labour\.appliesFrom/);
    assert.match(from, /minimum=\{today\}/);
  });

  it("says what is wrong with an end before its start", () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const error = "The end is before the start.";
      const drawn = day("DateField", { scheme })({ ...props, error });
      assert.equal(words(drawn, error).props.color, colors.redlineText);
      const box = hosts(drawn).find((p) => styleOf(p).borderWidth === 1);
      assert.equal(styleOf(box).borderColor, colors.redlineText);
      words(drawn, dayWithYear("2026-12-23"));
    }
  });

  it("opens on the day chosen, else today, inside its limits", () => {
    const today = "2026-12-24";
    const at = (value: string, minimum?: string, maximum?: string) =>
      openingDay({ value, today, minimum, maximum });
    assert.equal(at("2026-11-02"), "2026-11-02");
    assert.equal(at(""), today);
    assert.equal(at("not a day"), today);
    assert.equal(at("", "2027-01-05"), "2027-01-05");
    assert.equal(at("", undefined, "2026-12-01"), "2026-12-01");
    assert.equal(at("2026-11-02", "2026-12-01"), "2026-12-01");
  });
});

describe("a section of settings", () => {
  const show = (look: Look, more: object = {}) =>
    stage(sheets, "SheetSection", { ...look, extra: { spokenText } })({
      title: "How dates show",
      foot: "Everyone at this site sees them this way.",
      children: h("View", { testID: "row", style: { height: 52 } }),
      ...more,
    });

  it("is a grouped card under its name and over its help", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = show(look);
      const title = words(drawn, "How dates show");
      assert.equal(title.props.accessibilityRole, "header");
      assert.equal(styleOf(title).textTransform, undefined);
      assert.equal(title.props.color, colors.textPrimary);
      const foot = words(drawn, "Everyone at this site sees them this way.");
      assert.equal(foot.props.color, colors.textSecondary);
      const card = cornered(drawn, phoneSizes.card.radius);
      assert.ok(card);
      const style = styleOf(card);
      assert.equal(style.borderWidth, 1);
      assert.equal(style.borderColor, colors.hairline);
      assert.equal(style.backgroundColor, colors.surface);
      const box = frame(card.node);
      assert.ok(bottom(frame(title.node)) <= box.y);
      assert.ok(bottom(box) <= frame(foot.node).y);
      const row = drawn.parts.find((p) => p.props.testID === "row");
      assert.ok(row && has(card, row));
      inside(drawn);
    }
  });

  it("names a set of choices", () => {
    const group = (drawn: Drawn) =>
      drawn.parts.find((p) => p.props.accessibilityRole === "radiogroup");
    assert.equal(
      group(show({}, { radioGroup: true }))?.props.accessibilityLabel,
      "How dates show",
    );
    assert.equal(group(show({})), undefined);
  });
});

describe("signing in", () => {
  it("shows the server as one row in a grouped card, with Change in blue", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      let changed = 0;
      const drawn = place(
        "ServerRow",
        look,
      )({
        name: "Hum Cloud",
        onChange: () => changed++,
      });
      const card = cornered(drawn, phoneSizes.card.radius);
      assert.equal(styleOf(card).backgroundColor, colors.surface);
      assert.equal(styleOf(card).borderColor, colors.hairline);
      const row = button(drawn, serverCopy.spokenRow("Hum Cloud"));
      isTarget(frame(row.node), look.platform);
      assert.equal(words(drawn, serverCopy.change).props.color, colors.link);
      assert.equal(words(drawn, "Hum Cloud").props.color, colors.textSecondary);
      tap(row);
      assert.equal(changed, 1);
      inside(drawn);
    }
  });

  it("draws the setup steps done and under way in blue", () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const drawn = place("StepHeader", { scheme })({ step: 1 });
      const bars = hosts(drawn)
        .map(styleOf)
        .filter((style) => style.height === 3);
      assert.deepEqual(
        bars.map((style) => style.backgroundColor),
        [colors.link, colors.link, colors.hairlineStrong],
      );
      assert.ok(contrastRatio(colors.link, colors.canvas) >= 3);
      const progress = drawn.parts.find(
        (p) => p.props.accessibilityRole === "progressbar",
      );
      assert.deepEqual(progress?.props.accessibilityValue, {
        min: 1,
        max: 3,
        now: 2,
      });
    }
  });
});
