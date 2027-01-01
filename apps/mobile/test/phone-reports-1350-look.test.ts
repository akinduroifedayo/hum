import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme, phoneSizes } from "@hum/tokens";
import { type Look, type Part, platforms, styleOf } from "./draw-part.ts";
import { has, looks, readable, said, texts, typeName } from "./inbox-screen.ts";
import { complianceProps, planning } from "./phone-reports-1350-compliance.ts";
import { type CustomAsked, openCustom } from "./phone-reports-1350-custom.ts";
import {
  type Asked,
  backlog,
  dialogs,
  ok,
  overviewProps,
  pmSite,
  type Step,
  walk,
} from "./phone-reports-1350-samples.ts";
import { heard, isPress, tap } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How Reports, PM compliance and a report people built look on a phone (#1350,
// DESIGN.md › Reports pages › Phones). What they say and do is in
// phone-reports-1350.test.ts, the way back in phone-reports-1350-back.test.ts.

/** Picks what a sheet names exactly so, not a row of the page under it. */
const choose =
  (label: string): Step =>
  ({ drawn }) =>
    tap(drawn, label);
type Screen = (look: Look) => Promise<Drawn>;
const reports =
  (asked: () => Asked = () => ({}), ...steps: Step[]): Screen =>
  async (look) =>
    (
      await walk(
        "reports/ReportsOverview.tsx",
        "ReportsOverview",
        overviewProps(asked()),
        steps,
        look,
      )
    ).drawn;
const compliance =
  (
    over: Parameters<typeof complianceProps>[0] = {},
    ...steps: Step[]
  ): Screen =>
  async (look) =>
    (
      await walk(
        "pm-compliance/PmComplianceScreens.tsx",
        "PmComplianceReport",
        complianceProps(over),
        steps,
        look,
      )
    ).drawn;
const custom =
  (asked: () => CustomAsked = () => ({}), ...steps: Step[]): Screen =>
  async (look) =>
    (await openCustom(asked(), steps, look)).drawn;

const screens: Record<string, Screen> = {
  Reports: reports(),
  "Reports, one priority": reports(undefined, "All priorities", choose("P2")),
  "Reports, nothing open": reports(() => ({
    live: async () => ok(backlog([])),
    compliance: pmSite([]),
  })),
  "Reports, PM compliance lost": reports(() => ({
    compliance: pmSite([], { down: true }),
  })),
  "PM compliance": compliance(),
  "PM compliance, one crew": compliance(
    {},
    "Crew and PM",
    "Crew, All",
    "Packaging crew",
  ),
  "PM compliance, nothing due": compliance({ cycles: [], off: false }),
  "PM compliance, its own dates": compliance(
    {},
    "Range: Last 30 days",
    "Choose dates",
  ),
  "PM compliance, the PMs behind it": compliance(
    {},
    "Cycles in range",
    "Due cycles, 10",
  ),
  // The largest text has no weeks: it lists by date.
  "PM compliance, by week": (look) =>
    compliance({}, ...(look.fontScale === 1 ? ["By week"] : []))(look),
  "PM compliance, cycles in range": compliance({}, "Cycles in range"),
  "PM compliance, its scope": compliance({}, "Scope"),
  "PM compliance, an exception": compliance(
    {},
    "Document exception for Palletizer PZ-2",
  ),
  "PM recovery": compliance({}, "More", "PM work needing attention"),
  "A report": custom(),
  "A report, its second page": custom(undefined, "Every chart"),
  "A report, one priority": custom(undefined, "Priority", "P1"),
  "A report, combined records": custom(() => ({ combined: true })),
};
const inkOf = (part: Part) => part.props.color ?? styleOf(part).color;
/** A small button is pressed a little outside its edge too. */
const isTarget = (part: Part, { platform }: Look) => {
  const { width, height } = frame(part.node);
  const spare = 2 * Number(part.props.hitSlop ?? 0);
  const least = phoneSizes.fact.tappable[platform ?? "ios"] - 0.01;
  assert.ok(
    width + spare >= least && height + spare >= least,
    `${part.props.label} is ${width + spare} by ${height + spare} on ${platform}`,
  );
};
/** The fills behind a part, from the nearest out. */
const grounds = (drawn: Drawn, part: Part) =>
  drawn.parts
    .filter((p) => typeof p.type !== "function" && has(p, part))
    .sort((a, b) => b.path.length - a.path.length)
    .map((p) => styleOf(p).backgroundColor)
    .filter((fill) => /^#[0-9A-F]{6}$/i.test(String(fill)));
const plain = looks.filter(({ fontScale }) => fontScale === 1);

describe("every page of Reports", () => {
  for (const [name, show] of Object.entries(screens)) {
    it(`${name}: words stay on the phone, and every action is a full target`, async () => {
      for (const look of looks.filter(({ scheme }) => scheme === "light")) {
        const drawn = await show(look);
        const strips = drawn.parts.filter((p) => p.props.horizontal === true);
        for (const part of texts(drawn)) {
          if (/\/(WordWidths|TitleWord)>/.test(part.path)) continue;
          if (strips.some((strip) => has(strip, part))) continue;
          const box = frame(part.node);
          assert.ok(
            box.x >= -0.5 && box.x + box.width <= 390.5,
            `${said(part)} runs ${box.x} to ${box.x + box.width} at ${JSON.stringify(look)}`,
          );
        }
        // A segment's target is the whole control it is part of, and the
        // sheets' own bar is a shared part.
        for (const part of drawn.parts)
          if (
            isPress(part) &&
            part.props.label &&
            part.props.style &&
            part.props.role !== "tab" &&
            !part.path.includes("/SheetBar>")
          )
            isTarget(part, look);
      }
    });

    it(`${name}: a row has one mark for where it leads`, async () => {
      for (const platform of platforms) {
        const drawn = await show({ platform, scheme: "light", fontScale: 1 });
        const marks = drawn.parts.filter(
          (p) =>
            typeName(p) === "Icon" && /^chevron/.test(String(p.props.name)),
        );
        for (const part of drawn.parts)
          if (isPress(part) && part.props.label)
            assert.ok(
              marks.filter((mark) => has(part, mark)).length < 2,
              `${part.props.label} has two on ${platform}`,
            );
      }
    });

    it(`${name}: words read at 4.5 and icons at 3 on what they stand on`, async () => {
      for (const look of plain) {
        const colors = humTheme[look.scheme];
        const drawn = await show(look);
        for (const part of drawn.parts) {
          if (!["HumText", "Icon"].includes(typeName(part))) continue;
          const ink = inkOf(part);
          // What can't be pressed now is muted.
          if (typeof ink !== "string" || ink === colors.textMuted) continue;
          const plate = grounds(drawn, part)[0];
          readable(
            ink,
            plate ? [plate] : [colors.canvas, colors.surface],
            typeName(part) === "Icon" ? 3 : 4.5,
          );
        }
      }
    });

    it(`${name}: one filled button at most, cards 16 from the sides with a 1px line and no lift`, async () => {
      for (const look of plain) {
        const colors = humTheme[look.scheme];
        const drawn = await show(look);
        const filled = drawn.parts.filter(
          (p) =>
            isPress(p) && styleOf(p).backgroundColor === colors.ctaPrimaryBg,
        );
        assert.ok(filled.length <= 1, `${filled.map((p) => p.props.label)}`);
        for (const part of drawn.parts) {
          const style = styleOf(part);
          for (const shadow of ["boxShadow", "elevation", "shadowOpacity"])
            assert.ok(!style[shadow], `${shadow} on ${part.path}`);
          for (const edge of ["Left", "Top"])
            assert.ok(
              (style[`border${edge}Width`] ?? 0) <= 1,
              `a coloured edge on ${part.path}`,
            );
          if (style.borderRadius !== phoneSizes.card.radius) continue;
          assert.equal(style.borderWidth, 1, part.path);
          // On an iPhone the tab gives Reports its 16; the other pages are
          // drawn with their own.
          const tab = name.startsWith("Reports") && look.platform === "ios";
          const side = tab ? 0 : phoneSizes.sidePadding;
          const { x, width } = frame(part.node);
          assert.ok(Math.abs(x - side) < 0.5, `a card at ${x}`);
          assert.ok(
            Math.abs(width - (390 - 2 * side)) < 0.5,
            `a card ${width} wide`,
          );
        }
      }
    });
  }
});

const lines = (drawn: Drawn, inner: string) =>
  texts(drawn).filter((p) => said(p) === inner);
const theOne = (drawn: Drawn, text: string) => {
  const [found] = lines(drawn, text);
  assert.ok(found, `no ${text} in ${texts(drawn).map(said).join(" | ")}`);
  return found;
};
const everyLook = (name: string, test: (look: Look) => Promise<void>) => {
  for (const look of looks)
    it(`${name}, ${look.platform} ${look.scheme}${look.fontScale > 1 ? " largest text" : ""}`, () =>
      test(look));
};

describe("a measure’s figure", () => {
  everyLook(
    "is 24/32 under its name, with what changed below it",
    async (look) => {
      const colors = humTheme[look.scheme ?? "light"];
      const page = await screens.Reports?.(look);
      assert.ok(page);
      for (const [drawn, name, value, below] of [
        [page, "Open backlog", "12", "Up from 9"],
        [page, "PM compliance", "60%", "3 of 5 on time"],
        [page, "Labour to clear", "77.5 h", "Up from 43.0 h"],
      ] as const) {
        const figure = lines(drawn, value).find(
          (p) => (p.props.text as { fontSize?: number })?.fontSize === 24,
        );
        assert.ok(figure, `${value} in ${texts(drawn).map(said).join(" | ")}`);
        const { fontSize, lineHeight, fontWeight } = figure.props
          .text as Record<string, unknown>;
        assert.deepEqual([fontSize, lineHeight, fontWeight], [24, 32, "600"]);
        assert.equal(inkOf(figure), colors.textPrimary);
        const y = (p: Part) => frame(p.node).y;
        assert.ok(
          lines(drawn, name).some((p) => y(p) < y(figure)),
          `${name} stands above ${value}`,
        );
        assert.ok(
          texts(drawn).some((p) => said(p) === below && y(p) > y(figure)),
          `${below} stands below ${value}`,
        );
      }
    },
  );
});

describe("the filters", () => {
  const row = (drawn: Drawn, first: string) => {
    const chip = drawn.parts.find(
      (p) =>
        isPress(p) && String(p.props.label).startsWith(first) && p.props.style,
    );
    assert.ok(chip, `${first} in ${heard(drawn).join(" | ")}`);
    const box = drawn.parts
      .filter((p) => typeof p.type !== "function" && has(p, chip))
      .sort((a, b) => b.path.length - a.path.length)
      .find((p) => styleOf(p).flexWrap === "wrap");
    assert.ok(box, `${first} stands in a row that wraps`);
    return {
      box,
      labels: drawn.parts
        .filter((p) => isPress(p) && p.props.style && has(box, p))
        .map((p) => String(p.props.label)),
    };
  };
  everyLook("are one row that wraps, Clear filters last", async (look) => {
    const one = await screens["Reports, one priority"]?.(look);
    assert.ok(one);
    const mine = row(one, "Priority: P2");
    assert.deepEqual(mine.labels, [
      "Priority: P2",
      "All assets",
      "All locations",
      "Anyone or no one",
      "Clear filters",
    ]);
    if (look.fontScale === 1)
      assert.ok(
        Math.round(frame(mine.box.node).height) <=
          3 * phoneSizes.target[look.platform ?? "ios"] + 2 * 8,
        `the filters are ${frame(mine.box.node).height} high`,
      );
  });
  everyLook("say nothing of clearing while none is on", async (look) => {
    const drawn = await screens.Reports?.(look);
    assert.ok(drawn);
    assert.equal(row(drawn, "All priorities").labels.length, 4);
  });
  for (const platform of platforms)
    it(`${platform}: a priority picked on the chart is taken off by its chip`, async () => {
      const look = { platform, scheme: "light", fontScale: 1 } as const;
      const picked = ["P2, now 5, 22 Nov 2026 4"];
      const on = await reports(undefined, ...picked)(look);
      assert.ok(heard(on).includes("[Remove filter, P2] chosen"));
      const off = await reports(
        undefined,
        ...picked,
        "Remove filter, P2",
      )(look);
      const plainly = await reports()(look);
      assert.deepEqual(heard(off), heard(plainly));
    });
});

describe("the charts", () => {
  for (const look of plain) {
    const on = `${look.platform} ${look.scheme}`;
    it(`a row of a two-way table that opens points right, then down, ${on}`, async () => {
      const mark = async (...steps: Step[]) => {
        const drawn = await custom(undefined, "Every chart", ...steps)(look);
        const line = drawn.parts.find(
          (p) =>
            isPress(p) &&
            p.props.onPress &&
            String(p.props.label).startsWith("Line 3"),
        );
        assert.ok(line, heard(drawn).join("\n"));
        const names = drawn.parts
          .filter((p) => typeName(p) === "Icon" && has(line, p))
          .map((p) => p.props.name);
        return [line.props.state, ...names];
      };
      // One mark, on an iPhone too, where a row that leads on has its own.
      assert.deepEqual(await mark(), [{ expanded: false }, "chevron-right"]);
      assert.deepEqual(await mark("Line 3, Total"), [
        { expanded: true },
        "chevron-down",
      ]);
    });
    it(`an author’s unfinished column is an outline, the finished ones are filled, ${on}`, async () => {
      const drawn = await screens["A report, its second page"]?.(look);
      assert.ok(drawn);
      const bars = (text: string) => {
        const at = drawn.parts.find(
          (p) =>
            typeof p.type !== "function" &&
            String(p.props.accessibilityLabel).startsWith(text),
        );
        assert.ok(at, text);
        return drawn.parts
          .filter((p) => has(at, p) && typeof p.type !== "function")
          .map(styleOf)
          .filter(({ height, width }) => height && String(width).endsWith("%"));
      };
      const open = bars("Mon 21 Dec to Tue 22 Dec so far, On time");
      const done = bars("Mon 14 Dec to Sun 20 Dec, On time");
      assert.ok(open.length > 0 && done.length > 0);
      for (const { borderStyle, borderWidth, backgroundColor } of open)
        assert.deepEqual(
          [borderStyle, borderWidth, backgroundColor],
          ["dashed", 1.5, undefined],
        );
      for (const { borderStyle, backgroundColor } of done) {
        assert.equal(borderStyle, undefined);
        assert.ok(backgroundColor);
      }
    });

    it(`the two PM compliance charts name the last period by the same day, ${on}`, async () => {
      const last = async (view: string) => {
        const drawn = await compliance({}, "Cycles in range", view)(look);
        return texts(drawn)
          .map(said)
          .filter((words) => /^\d+ \w+ so far$/.test(words));
      };
      const [timeline, comparison] = [
        await last("Timeline"),
        await last("Comparison"),
      ];
      assert.ok(timeline.length > 0 && comparison.length > 0);
      assert.deepEqual(
        [...new Set([...timeline, ...comparison])],
        ["22 Dec so far"],
      );
    });
  }
});

describe("a line with one reading", () => {
  const dots = (drawn: Drawn) =>
    drawn.parts.filter((p) => typeName(p) === "Circle");
  /** The phone says how wide each part came out. */
  const laidOut: Step = ({ drawn }) => {
    for (const { props } of drawn.parts)
      if (props.onLayout)
        (props.onLayout as (event: object) => void)({
          nativeEvent: { layout: { x: 0, y: 0, width: 326, height: 160 } },
        });
  };
  everyLook("is a dot with its figure beside it", async (look) => {
    const drawn = await custom(
      () => ({ net: { alone: true } }),
      "Every chart",
      laidOut,
    )(look);
    assert.equal(dots(drawn).length, 1);
    const beside = lines(drawn, "67%").find(
      (p) => styleOf(p).position === "absolute",
    );
    assert.ok(beside, texts(drawn).map(said).join(" | "));
    const { x, width } = frame(beside.node);
    assert.ok(x >= 0 && x + width <= 390, `it runs ${x} to ${x + width}`);
  });
  it("has no figure on it with more than one", async () => {
    for (const look of plain) {
      const drawn = await custom(undefined, "Every chart", laidOut)(look);
      assert.ok(dots(drawn).length > 1);
      assert.ok(!texts(drawn).some((p) => styleOf(p).position === "absolute"));
    }
  });
});

describe("a date", () => {
  const day = new Date(2026, 10, 30, 12);
  const pick = {
    "PM compliance’s own dates": {
      open: async (look: Look) =>
        walk(
          "pm-compliance/PmComplianceScreens.tsx",
          "PmComplianceReport",
          complianceProps(),
          ["Range: Last 30 days", "Choose dates"],
          look,
        ),
      field: "First day, Mon 23 Nov 2026",
      after: "First day, Mon 30 Nov 2026",
    },
    "a report’s own dates": {
      open: async (look: Look) =>
        openCustom({}, ["Period", "Choose dates"], look),
      field: "First day, ",
      after: "First day, Mon 30 Nov 2026",
    },
    "the day the late work moves to": {
      open: async (look: Look) =>
        walk(
          "pm-compliance/PmComplianceScreens.tsx",
          "PmComplianceReport",
          { ...complianceProps(), planning },
          ["More", "PM work needing attention", "Select all", "Change"],
          look,
        ),
      field: "Day, Leave as it is",
      after: "Day, Mon 30 Nov 2026",
    },
  };
  for (const [name, { open, field, after }] of Object.entries(pick))
    for (const platform of platforms)
      it(`${name}: is chosen in the phone’s own picker, ${platform}`, async () => {
        const { drawn, show } = await open({
          platform,
          scheme: "light",
          fontScale: 1,
        });
        const label = drawn.parts
          .filter(isPress)
          .map(({ props }) => String(props.label))
          .find((spoken) => spoken.startsWith(field));
        assert.ok(label, heard(drawn).join(" | "));
        dialogs.length = 0;
        tap(drawn, label);
        const calendar = (await show()).parts.find(
          ({ type, props }) =>
            typeof type !== "function" && props.display === "inline",
        );
        const asked = platform === "android" ? dialogs.at(-1) : calendar?.props;
        assert.ok(asked, "a picker");
        assert.equal(Boolean(calendar), platform === "ios");
        assert.equal(asked.mode, "date");
        (asked.onValueChange as (event: object, day: Date) => void)({}, day);
        assert.ok(
          heard(await show()).some((line) => line.includes(after)),
          `no ${after}`,
        );
      });

  // Two iPhone calendars are longer than the sheet they stand in.
  for (const name of [
    "PM compliance’s own dates",
    "a report’s own dates",
  ] as const)
    it(`${name}: one calendar is open at a time on iPhone (#1363)`, async () => {
      const page = await pick[name].open({
        platform: "ios",
        scheme: "light",
        fontScale: 1,
      });
      let { drawn } = page;
      const field = (day: string) => {
        const found = drawn.parts.find(
          (p) => isPress(p) && String(p.props.label).startsWith(day),
        );
        assert.ok(found, day);
        return found.props;
      };
      const open = () => ({
        calendars: drawn.parts.filter(
          ({ type, props }) =>
            typeof type !== "function" && props.display === "inline",
        ).length,
        fields: ["First day", "Last day"].filter(
          (day) => (field(day).state as { expanded: boolean }).expanded,
        ),
      });
      const press = async (day: string) => {
        tap(drawn, String(field(day).label));
        drawn = await page.show();
        return open();
      };
      assert.deepEqual(open(), { calendars: 0, fields: [] });
      for (const day of ["First day", "Last day", "First day"])
        assert.deepEqual(await press(day), { calendars: 1, fields: [day] });
      assert.deepEqual(await press("First day"), { calendars: 0, fields: [] });
      assert.deepEqual(await press("Last day"), {
        calendars: 1,
        fields: ["Last day"],
      });
    });
});

describe("a section with nothing in it", () => {
  for (const platform of platforms)
    it(`${platform}: is a sentence in its own card, and the rest works`, async () => {
      const look = { platform, scheme: "light", fontScale: 1 } as const;
      const cards = (drawn: Drawn, text: string) =>
        drawn.parts.filter(
          (p) =>
            typeof p.type !== "function" &&
            styleOf(p).borderColor &&
            styleOf(p).backgroundColor &&
            has(p, theOne(drawn, text)),
        ).length;
      const empty = await screens["Reports, nothing open"]?.(look);
      const lost = await screens["Reports, PM compliance lost"]?.(look);
      assert.ok(empty && lost);
      // One card each: no card stands inside another.
      assert.equal(cards(empty, "Backlog is clear"), 1);
      assert.equal(cards(lost, "PM compliance didn’t load"), 1);
      const due = await reports(
        () => ({ compliance: pmSite([], { down: true }) }),
        "PMs due",
      )(look);
      assert.equal(cards(due, "Couldn’t load these cycles"), 1);
      theOne(lost, "77.5 h");
    });
});
