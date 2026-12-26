import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme, type Scheme } from "@hum/tokens";
import { weekCopy } from "../src/work-orders/week-lock.ts";
import {
  type Look,
  type Part,
  platforms,
  schemes,
  styleOf,
} from "./draw-part.ts";
import {
  around,
  button,
  has,
  inside as insideAll,
  isTarget,
  looks,
  paint,
  press,
  pressable,
  readable,
  right,
  said,
  set,
  texts,
  typeName,
  words,
} from "./inbox-screen.ts";
import { alerts, at, scrolls } from "./phone-week-1359-draw.ts";
import {
  crews,
  lockedRows,
  type Over,
  openWeek,
  order,
  placed,
  backlog as waiting,
} from "./phone-week-1359-samples.ts";
import {
  credited,
  LINE,
  markFile,
  markStands,
  uncredited,
} from "./program-mark.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How the planner's week and its sheets look (#1359, DESIGN.md > Planner's
// week > Phones). What they say and do is in phone-week-1359.test.ts.

const locked = { rows: lockedRows };
const BACKLOG = "Backlog 5 · 3 PMs to place";
const LONG =
  "Packaging hall mechanical and electrical first response crew, nights and weekends";
const longCrew = {
  crews: crews.map((c) => (c.id === "c-a" ? { ...c, name: LONG } : c)),
};
const PAIR =
  "2 PMs on one asset, Case Sealer CS-3, 1.5 hours, both on time, shared window Tue 15 to Sat 19";
const TODAY = "Today, Wed 16 Dec, 9.25 / 16 h";
/** Wednesday with 17 h more on Crew A than the site has. */
const flooded = [
  ...placed,
  order("wo-1010", { title: "Rebuild the drive", estimated_hours: 17 }),
];
const busyThursday = placed.map((o) =>
  o.id === "wo-1007" ? { ...o, estimated_hours: 7.5 } : o,
);

const opened = async (look: Look, over: Over, ...labels: string[]) => {
  const week = await openWeek(look, over);
  return (await week.tap(...labels)).drawn;
};
const parts = (drawn: Drawn, outer: Part) =>
  drawn.parts.filter((p) => has(outer, p));
const icons = (drawn: Drawn, outer: Part) =>
  parts(drawn, outer).filter((p) => typeName(p) === "Icon");
/** The words in a box, without a line's own inner words. */
const lines = (drawn: Drawn, outer: Part) =>
  texts(drawn)
    .filter((p) => has(outer, p))
    .filter((p) => !texts(drawn).some((round) => has(round, p)))
    .map(said);
const card = (drawn: Drawn, inner: Part) =>
  around(drawn, inner, (p) => styleOf(p).borderWidth === 1);
const line = (drawn: Drawn, text: string) => {
  const found = texts(drawn).find((p) => said(p) === text);
  assert.ok(found, `no ${text}`);
  return around(drawn, found, (p) => icons(drawn, p).length > 0);
};
/** Every word is on the phone; the day strip scrolls at large text. */
const inside = (drawn: Drawn) => {
  const strips = drawn.parts.filter((p) => p.props.horizontal === true);
  insideAll({
    ...drawn,
    parts: drawn.parts.filter((p) => !strips.some((strip) => has(strip, p))),
  });
};
const everyLook = (
  name: string,
  test: (look: (typeof looks)[number]) => unknown,
) => {
  for (const look of looks)
    it(`${name}, ${look.platform} ${look.scheme}${look.fontScale > 1 ? " largest text" : ""}`, async () => {
      await test(look);
    });
};

describe("the week’s day strip", () => {
  const days = (drawn: Drawn) =>
    pressable(drawn).filter((p) =>
      /(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+ Dec, /.test(String(p.props.label)),
    );
  /** The parts of one day that are a plain painted box. */
  const marks = (drawn: Drawn, day: Part) =>
    parts(drawn, day)
      .filter((p) => typeName(p) === "View")
      .map(styleOf);

  everyLook("has seven buttons a finger can hit", async (look) => {
    const { drawn } = await openWeek(look);
    const strip = days(drawn);
    assert.equal(strip.length, 7);
    for (const day of strip) {
      isTarget(day, look.platform);
      assert.ok(frame(day.node).height >= 61.9, String(day.props.label));
      assert.equal(lines(drawn, day).length, 2, "a weekday and a date");
      const track = marks(drawn, day).find((s) => s.width === "68%");
      assert.equal(track?.height, 4);
      assert.equal(track?.borderRadius, undefined, "square ends");
    }
    assert.deepEqual(
      strip.map((day) => lines(drawn, day).join(" ")),
      ["Mon 14", "Tue 15", "Wed 16", "Thu 17", "Fri 18", "Sat 19", "Sun 20"],
    );
  });

  for (const scheme of schemes) {
    const colors = humTheme[scheme];
    it(`marks the chosen day, and today when it isn’t chosen, ${scheme}`, async () => {
      const week = await openWeek({ scheme });
      const look = (label: string) => {
        const day = button(week.drawn, label);
        const [, date] = texts(week.drawn).filter((p) => has(day, p));
        assert.ok(date);
        const under = marks(week.drawn, day).filter(
          (s) => s.height === 2 && s.position === "absolute",
        );
        return {
          fill: styleOf(day).backgroundColor,
          date: date.props.color,
          weight: (date.props.text as { fontWeight: string }).fontWeight,
          under: under.map((s) => s.backgroundColor),
          said: (day.props.state as { selected: boolean }).selected,
        };
      };
      const chosen = {
        fill: colors.focusBg,
        date: colors.textPrimary,
        weight: "600",
        under: [colors.link],
        said: true,
      };
      const plain = {
        fill: undefined,
        date: colors.textPrimary,
        weight: "400",
        under: [],
        said: false,
      };
      assert.deepEqual(look(TODAY), chosen);
      assert.deepEqual(look("Thu 17 Dec, 4 / 16 h"), plain);
      await week.tap("Thu 17 Dec, 4 / 16 h");
      assert.deepEqual(look("Thu 17 Dec, 4 / 16 h"), chosen);
      assert.deepEqual(look(TODAY), { ...plain, date: colors.link });
      readable(colors.textPrimary, [colors.focusBg, colors.canvas]);
      readable(colors.textSecondary, [colors.focusBg, colors.canvas]);
      readable(colors.link, [colors.canvas]);
      readable(colors.link, [colors.focusBg], 3);
    });

    it(`draws a day over capacity full, in the limit colour, and says so, ${scheme}`, async () => {
      const { drawn } = await openWeek({ scheme }, { orders: flooded });
      const fill = (label: string) => {
        const drawnBar = marks(drawn, button(drawn, label)).filter(
          (s) => s.height === 4 && s.width !== "68%",
        );
        return drawnBar.map((s) => [s.width, s.backgroundColor]);
      };
      assert.deepEqual(fill("Today, Wed 16 Dec, 26.25 / 16 h, 10.25 h over"), [
        ["100%", colors.dataLimit],
      ]);
      assert.deepEqual(fill("Thu 17 Dec, 4 / 16 h"), [
        ["25%", colors.dataSeries1],
      ]);
      assert.deepEqual(fill("Fri 18 Dec, 0 / 8 h"), []);
      const over = line(drawn, "10.25 h over");
      assert.deepEqual(
        icons(drawn, over).map((p) => [p.props.name, p.props.color]),
        [["warning", colors.amberText]],
      );
      readable(
        colors.dataSeries1,
        [colors.canvas, colors.focusBg, colors.surface],
        3,
      );
      readable(
        colors.dataLimit,
        [colors.canvas, colors.focusBg, colors.surface],
        3,
      );
    });
  }

  it("draws no bar on a day with nothing available", async () => {
    const { drawn } = await openWeek({}, { shifts: [] });
    const strip = days(drawn);
    assert.equal(strip.length, 7);
    for (const day of strip) {
      assert.match(String(day.props.label), / \/ 0 h/);
      assert.deepEqual(
        marks(drawn, day).filter(
          (s) => s.height === 4 && s.backgroundColor !== undefined,
        ),
        [],
      );
    }
  });
});

describe("the week’s crew cards", () => {
  everyLook("hold a crew’s whole name and its hours", async (look) => {
    const { drawn } = await openWeek(look, longCrew);
    inside(drawn);
    const name = words(drawn, LONG);
    assert.equal(name.props.lines, undefined);
    assert.equal(name.props.numberOfLines, undefined);
    set(name, "16/22", "600");
    const hours = words(drawn, "9 / 8 h");
    assert.equal(card(drawn, name), card(drawn, hours));
    if (look.fontScale > 1)
      assert.ok(frame(hours.node).y > frame(name.node).y, "under the name");
    else
      assert.ok(
        frame(hours.node).x >= right(frame(name.node)) - 0.5,
        "beside the name",
      );
  });

  for (const platform of platforms)
    for (const scheme of schemes)
      it(`are one card with a row for each job, ${platform} ${scheme}`, async () => {
        const colors = humTheme[scheme];
        const { drawn } = await openWeek({ platform, scheme });
        const box = card(drawn, words(drawn, "Crew A"));
        assert.equal(styleOf(box).backgroundColor, colors.surface);
        assert.equal(styleOf(box).borderColor, colors.hairline);
        assert.equal(styleOf(box).shadowOpacity, undefined);
        const rows = pressable(drawn).filter((p) => has(box, p));
        assert.deepEqual(
          rows.map((p) => String(p.props.label).split(",").slice(0, 2).join()),
          [
            "2 PMs on one asset, Case Sealer CS-3",
            "Corrective, Fix the leak on the filler",
            "PM, Monthly gearbox oil check",
          ],
        );
        const edge = frame(words(drawn, "Crew A").node).x;
        for (const row of rows) {
          isTarget(row, platform);
          assert.equal(styleOf(row).borderWidth, undefined, "no box in a box");
          assert.equal(styleOf(row).backgroundColor, undefined);
          assert.equal(
            icons(drawn, row).some((p) => p.props.name === "chevron-right"),
            platform === "ios",
          );
        }
        // A line over each row, in from the side to where the words start.
        const inset = parts(drawn, box).filter(
          (p) =>
            styleOf(p).height === 1 &&
            styleOf(p).backgroundColor === colors.hairline,
        );
        assert.equal(inset.length, rows.length);
        for (const each of inset) assert.equal(frame(each.node).x, edge);
      });

  it("say when a crew is over its shift, in amber with the icon", async () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const { drawn } = await openWeek({ scheme });
      assert.equal(words(drawn, "9 / 8 h").props.color, colors.amberText);
      const over = line(drawn, "+1 h");
      assert.deepEqual(
        icons(drawn, over).map((p) => [p.props.name, p.props.color]),
        [["warning", colors.amberText]],
      );
      assert.equal(
        words(drawn, "0.25 / 8 h").props.color,
        colors.textPrimary,
        "a quarter of an hour, as it was entered",
      );
    }
  });

  it("keep the full words for what isn’t ready", async () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const { drawn } = await openWeek({ scheme });
      const text = "Not ready · Parts kitted, Permit or lockout";
      assert.equal(words(drawn, text).props.color, colors.amberText);
      assert.deepEqual(
        icons(drawn, line(drawn, text)).map((p) => p.props.name),
        ["warning"],
      );
      readable(colors.amberText, [colors.surface, colors.canvas]);
    }
  });
});

describe("a break-in", () => {
  for (const scheme of schemes) {
    const colors = humTheme[scheme];
    it(`is the mark and its word in redline on the week, ${scheme}`, async () => {
      const { drawn } = await openWeek({ scheme }, locked);
      assert.equal(words(drawn, "Break-in").props.color, colors.redlineText);
      assert.deepEqual(
        icons(drawn, line(drawn, "Break-in")).map((p) => [
          p.props.name,
          p.props.color,
        ]),
        [["break-in", colors.redlineText]],
      );
      const row = pressable(drawn).find((p) =>
        String(p.props.label).includes("Fix the leak"),
      );
      assert.match(String(row?.props.label), /break-in/);
      readable(colors.redlineText, [colors.surface, colors.canvas]);
    });

    it(`is quiet beside its reason in Schedule changes, ${scheme}`, async () => {
      const drawn = await opened(
        { scheme },
        locked,
        "Week options",
        "Schedule changes · 6",
      );
      const word = words(drawn, "Break-in");
      assert.equal(word.props.color, colors.textSecondary);
      const row = around(
        drawn,
        words(drawn, "Fix the leak on the filler"),
        (p) => icons(drawn, p).some((i) => i.props.size === 20),
      );
      assert.ok(has(row, word));
      assert.deepEqual(
        icons(drawn, row).map((p) => [
          p.props.name,
          p.props.size === 20,
          p.props.color,
        ]),
        [
          ["break-in", true, colors.redlineText],
          ["break-in", false, colors.textSecondary],
        ],
      );
    });
  }
});

describe("the pinned Backlog bar", () => {
  everyLook("is one solid row with a line over it", async (look) => {
    const colors = humTheme[look.scheme];
    const { drawn } = await openWeek(look);
    const row = button(drawn, BACKLOG);
    isTarget(row, look.platform);
    assert.equal(styleOf(row).backgroundColor, undefined, "no blue fill");
    const bar = around(drawn, row, (p) => styleOf(p).borderTopWidth === 1);
    assert.equal(styleOf(bar).backgroundColor, colors.surface);
    assert.equal(styleOf(bar).borderTopColor, colors.hairline);
    assert.equal(pressable(drawn).filter((p) => has(bar, p)).length, 1);
    assert.deepEqual(lines(drawn, row), [BACKLOG]);
    assert.equal(words(drawn, BACKLOG).props.color, colors.textPrimary);
    inside(drawn);
  });

  it("leaves the page without a filled button", async () => {
    for (const scheme of schemes) {
      const { drawn } = await openWeek({ scheme });
      for (const p of pressable(drawn))
        assert.notEqual(
          styleOf(p).backgroundColor,
          humTheme[scheme].ctaPrimaryBg,
          String(p.props.label),
        );
    }
  });
});

describe("the Backlog sheet", () => {
  everyLook("is one card, and its actions are words", async (look) => {
    const colors = humTheme[look.scheme];
    const drawn = await opened(look, {}, BACKLOG);
    inside(drawn);
    const box = card(drawn, words(drawn, "Weekly filter change"));
    assert.equal(styleOf(box).backgroundColor, colors.surface);
    for (const title of [
      "Repair the case sealer door",
      "Trace the air leak",
      "Clean the sensor heads",
    ])
      assert.equal(card(drawn, words(drawn, title)), box, title);
    for (const label of ["Choose shift", "Choose shift for both"]) {
      assert.equal(paint(drawn, label, look.scheme), "text");
      isTarget(button(drawn, label), look.platform);
      assert.ok(has(box, button(drawn, label)));
    }
    isTarget(button(drawn, "Open work order"), look.platform);
    for (const p of pressable(drawn).filter((p) => has(box, p))) {
      assert.equal(styleOf(p).borderWidth, undefined, "no box in a box");
      assert.equal(styleOf(p).backgroundColor, undefined);
    }
    // Every row's words and actions start on one edge.
    const edge = frame(words(drawn, "Weekly filter change").node).x;
    for (const p of pressable(drawn).filter((p) => has(box, p))) {
      const first = texts(drawn).find((t) => has(p, t));
      assert.ok(first);
      assert.ok(
        Math.abs(frame(first.node).x - edge) < 0.5,
        `${said(first)} starts at ${frame(first.node).x}, not ${edge}`,
      );
    }
  });

  it("gives a status its icon and its word", async () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const drawn = await opened({ scheme }, {}, BACKLOG);
      for (const [word, icon] of [
        ["To plan", "status-to-plan"],
        ["Planned", "status-planned"],
      ] as const) {
        const status = line(drawn, word);
        assert.deepEqual(
          icons(drawn, status).map((p) => p.props.name),
          [icon],
        );
        readable(words(drawn, word).props.color, [colors.surface]);
      }
    }
  });
});

describe("the placement sheet", () => {
  for (const platform of platforms)
    for (const scheme of schemes)
      it(`has one filled button, 56 high in the pinned bar, ${platform} ${scheme}`, async () => {
        const colors = humTheme[scheme];
        const drawn = await opened(
          { platform, scheme },
          {},
          BACKLOG,
          "Choose shift",
        );
        const filled = pressable(drawn).filter(
          (p) => styleOf(p).backgroundColor === colors.ctaPrimaryBg,
        );
        assert.equal(filled.length, 1);
        const [confirm] = filled as [Part];
        assert.ok(Math.abs(frame(confirm.node).height - 56) < 0.1);
        const bar = around(
          drawn,
          confirm,
          (p) => styleOf(p).borderTopWidth === 1,
        );
        assert.equal(styleOf(bar).backgroundColor, colors.surface);
      });

  everyLook("warns when a crew goes over, and still places", async (look) => {
    const colors = humTheme[look.scheme];
    const drawn = await opened(
      look,
      { orders: [...busyThursday, ...waiting] },
      BACKLOG,
      "Choose shift",
      "Thu 17 Dec",
    );
    inside(drawn);
    const hours = "7.5 / 8 h → 9.5 / 8 h · +1.5 h";
    assert.equal(words(drawn, hours).props.color, colors.amberText);
    assert.deepEqual(
      icons(drawn, line(drawn, hours)).map((p) => p.props.name),
      ["warning"],
    );
    const confirm = pressable(drawn).find(
      (p) => styleOf(p).backgroundColor === colors.ctaPrimaryBg,
    );
    assert.ok(confirm, "the button is live");
    for (const p of pressable(drawn).filter((p) =>
      /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+ Dec$/.test(String(p.props.label)),
    ))
      isTarget(p, look.platform);
  });

  it("brings the reason into view when it is missing, and sends nothing", async () => {
    const week = await openWeek({}, locked);
    await week.tap(BACKLOG, "Choose shift");
    scrolls.length = 0;
    await week.tap("Confirm schedule");
    words(week.drawn, weekCopy.moveReasonMissing);
    assert.deepEqual(scrolls, [{ y: Number.POSITIVE_INFINITY }]);
    scrolls.length = 0;
    await week.tap("Confirm schedule");
    assert.deepEqual(
      scrolls,
      [{ y: Number.POSITIVE_INFINITY }],
      "and again, when the page was scrolled away from it",
    );
    assert.deepEqual(week.asked, []);
    await week.type("Reason for the change", "Oil arrives Friday");
    assert.ok(
      !texts(week.drawn).some((p) => said(p) === weekCopy.moveReasonMissing),
    );
    assert.equal(scrolls.length, 1, "typing doesn’t move the page");
    await week.tap("Confirm schedule");
    assert.ok(JSON.stringify(week.asked).includes("Oil arrives Friday"));
  });
});

describe("what is missing, and a long crew name, in the placement sheet", () => {
  everyLook("are there in full", async (look) => {
    const colors = humTheme[look.scheme];
    const drawn = await opened(
      look,
      longCrew,
      BACKLOG,
      "Plan work order",
      LONG,
    );
    inside(drawn);
    const missing = words(drawn, "Not ready · Parts kitted");
    assert.equal(missing.props.color, colors.amberText);
    assert.ok(
      has(card(drawn, words(drawn, "9 / 8 h → 9.25 / 8 h · +1.25 h")), missing),
      "beside the hours it warns about",
    );
    const crew = button(drawn, LONG);
    isTarget(crew, look.platform);
    const name = texts(drawn).find((p) => has(crew, p) && said(p) === LONG);
    assert.ok(name);
    assert.equal(name.props.numberOfLines, undefined, "it wraps");
  });
});

describe("a pair of PMs", () => {
  it("says what isn’t ready on the week, drawn and aloud", async () => {
    const missing = waiting.find((o) => o.id === "wo-2604")?.readiness ?? [];
    const { drawn } = await openWeek(
      {},
      {
        orders: placed.map((o) =>
          o.id === "wo-2557" ? { ...o, readiness: missing } : o,
        ),
      },
    );
    const row = pressable(drawn).find((p) =>
      String(p.props.label).startsWith("2 PMs on one asset"),
    );
    assert.ok(row, "no pair");
    assert.ok(lines(drawn, row).includes("Not ready · Parts kitted"));
    assert.equal(row.props.label, `${PAIR}, not ready: Parts kitted`);
  });

  everyLook("lists its work in one card", async (look) => {
    const drawn = await opened(look, {}, PAIR);
    inside(drawn);
    const sheet = words(drawn, "Grease the infeed bearings");
    const box = card(drawn, sheet);
    assert.equal(card(drawn, words(drawn, "Check the belt tension")), box);
    for (const row of pressable(drawn).filter((p) => has(box, p)))
      isTarget(row, look.platform);
    const status = line(drawn, "Both on time");
    assert.equal(icons(drawn, status).length, 1);
    for (const row of pressable(drawn).filter((p) => has(box, p)))
      assert.deepEqual(lines(drawn, row).slice(2), [
        String(row.props.label).includes("2556") ? "1 h" : "0.5 h",
        "Scheduled",
        "Due Wed 16 Dec",
        "On time Tue 15 – Sat 19 Dec",
      ]);
  });
});

describe("Draft week", () => {
  const placements = [
    {
      work_order_id: "wo-2604",
      day: "2026-12-17",
      shift_id: "s-day",
      crew_id: "c-a",
      reason: "Room on this shift.",
    },
    {
      work_order_id: "wo-2602",
      day: "2026-12-17",
      shift_id: "s-day",
      crew_id: "c-a",
      reason: "Room on this shift.",
    },
  ];
  const drafts = (placed: typeof placements) => ({
    draft: async () => ({
      kind: "ok",
      value: { kind: "placements", placements: placed, held: [] },
    }),
  });
  const draft = {
    orders: [...busyThursday, ...waiting],
    api: drafts(placements),
  };
  everyLook("counts a quarter of an hour over", async (look) => {
    const colors = humTheme[look.scheme];
    const drawn = await opened(look, draft, "Week options", "Draft week");
    inside(drawn);
    const over = texts(drawn).find((p) => /8\.25 \/ 8 h/.test(said(p)));
    assert.ok(over, texts(drawn).map(said).join(" | "));
    assert.match(said(over), /0\.25 h over/);
    assert.equal(over.props.color, colors.amberText);
    const box = card(drawn, words(drawn, "Repair the case sealer door"));
    assert.equal(card(drawn, words(drawn, "Clean the sensor heads")), box);
    const missing = words(drawn, "Not ready · Parts kitted");
    assert.ok(has(box, missing));
    assert.equal(missing.props.color, colors.amberText);
    const edits = pressable(drawn).filter((p) =>
      String(p.props.label).startsWith("Edit placement"),
    );
    assert.equal(edits.length, 2);
    for (const edit of edits) {
      assert.equal(paint(drawn, String(edit.props.label), look.scheme), "text");
      isTarget(edit, look.platform);
    }
  });

  everyLook("asks before a moved placement is dropped", async (look) => {
    const week = await openWeek(look, draft);
    await week.tap("Week options", "Draft week");
    const edit = "Edit placement, WO-2604, Repair the case sealer door";
    const asked = alerts.length;
    await week.tap(edit, "Cancel", edit, "Draft week");
    assert.equal(alerts.length, asked);
    await week.tap(edit, "Sun 20 Dec", "Cancel");
    assert.equal(alerts.length, asked + 1);
    words(week.drawn, "Working that day: Weekend shift");
    alerts
      .at(-1)
      ?.buttons.find((button) => button.text === "Discard")
      ?.onPress?.();
    await week.settle();
    await week.tap(edit);
  });

  /** How far the icon in front of these words stands in from their line. */
  const inset = (drawn: Drawn, words: string) => {
    const row = line(drawn, words);
    const [icon] = icons(drawn, row);
    assert.ok(icon);
    return frame(icon.node).x - frame(row.node).x;
  };
  everyLook("starts the icon of what is wrong on the edge", async (look) => {
    const week = await openWeek(look, draft);
    await week.tap("Week options", "Draft week");
    assert.equal(inset(week.drawn, "1 placement needs changes"), 0);
    await week.tap("Edit placement, WO-2604, Repair the case sealer door");
    assert.equal(inset(week.drawn, "Not ready · Parts kitted"), 0);
    // The day shift doesn't run on a Sunday.
    await week.tap("Sun 20 Dec");
    for (const problem of [
      "Day shift is off on Sun 20 Dec. It works Mon 14 – Fri 18 and Mon 21 – Fri 25.",
      "Working that day: Weekend shift",
    ])
      assert.equal(inset(week.drawn, problem), 0, problem);
    const unsent = await openWeek(look, {
      orders: [...placed, ...waiting],
      api: {
        ...drafts(placements.slice(1)),
        confirm: async () => ({ kind: "unreachable" }),
      },
    });
    await unsent.tap("Week options", "Draft week", "Confirm Draft week");
    assert.equal(
      inset(unsent.drawn, "Couldn’t confirm the draft. Nothing was scheduled."),
      0,
    );
  });
});

describe("Schedule changes", () => {
  everyLook("holds its records and its changes on cards", async (look) => {
    const colors = humTheme[look.scheme];
    const drawn = await opened(
      look,
      locked,
      "Week options",
      "Schedule changes · 6",
    );
    inside(drawn);
    const boxes = new Set(
      ["Swap the labeller belt", "Fix the leak on the filler"].map((title) =>
        card(drawn, words(drawn, title)),
      ),
    );
    assert.equal(boxes.size, 1, "one card, not a stack of boxes");
    const [box] = [...boxes] as [Part];
    assert.equal(styleOf(box).backgroundColor, colors.surface);
  });

  it("says what waits on this phone with the clock, not colour alone", async () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const drawn = await opened(
        { scheme },
        {
          ...locked,
          orders: [
            ...placed.map((o) =>
              o.id === "wo-2562" ? { ...o, scheduled_day: "2026-12-18" } : o,
            ),
            ...waiting,
          ],
          pending: new Map([
            [
              "wo-2562",
              { sync: "saved_on_device", reason: "Oil arrives Friday" },
            ],
          ]) as Over["pending"],
        },
        "Week options",
        "Schedule changes · 7",
      );
      const clock = drawn.parts.filter(
        (p) => typeName(p) === "Icon" && p.props.name === "clock",
      );
      assert.equal(clock.length, 1);
      assert.equal(clock[0]?.props.color, colors.amberText);
      readable(colors.amberText, [colors.surface]);
    }
  });
});

describe("words in colour on the week", () => {
  for (const scheme of schemes)
    it(`stay easy to read, ${scheme}`, () => {
      const colors: Record<string, string> = humTheme[scheme as Scheme];
      for (const ink of ["amberText", "redlineText", "link", "clearText"])
        readable(colors[ink], [
          colors.surface,
          colors.canvas,
          colors.surfaceElevated,
        ]);
    });
});

describe("a program's words in the Backlog sheet (#1475)", () => {
  const sheet = (over: object, look: Look) =>
    at(
      "work-orders/WeekBacklogSheet.tsx",
      "WeekBacklogList",
      { ...look, more: [markFile] },
      markStands,
    )({
      entries: [
        {
          kind: "single",
          card: {
            order: order("wo-12", {
              title: "Outfeed bearing is hot",
              status: "approved",
              ...over,
            }),
            pm: null,
            hours: 2,
            ready: true,
            unmetLabels: [],
            needsPlanFirst: false,
          },
        },
      ],
      count: 1,
      weekStart: "2026-12-14",
      canSchedule: true,
      onPlace: press,
      onOpenOrder: press,
      onClose: press,
    });

  it("draws the name under the title, and none under a person's", () => {
    for (const look of looks) {
      credited(sheet({ title_by: LINE }, look), "Outfeed bearing is hot");
      uncredited(sheet({}, look));
    }
  });
});
