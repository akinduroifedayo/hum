import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { themeForScheme } from "@hum/tokens";
import { styleOf } from "./draw-part.ts";
import { does, shows } from "./phone-assets-scene.ts";
import {
  as,
  context,
  history,
  hours,
  may,
  meterOf,
  NOW,
  placeRecord,
  reading,
  steady,
  strokes,
  TZ,
  washTank,
} from "./phone-record-scene.ts";
import type { Drawn } from "./render-bar.ts";

// What a person does on a meter's page, its sheets and an asset's meters on
// phones (#1354): DESIGN.md "Asset and meters" and "Meters and readings".

mock.timers.enable({ apis: ["Date", "setTimeout"], now: NOW });

const none = () => {};
const colors = themeForScheme("light");
const labels = (drawn: Drawn) =>
  drawn.parts
    .filter((p) => p.type === "Press" || p.props.accessible)
    .map((p) => String(p.props.label ?? p.props.accessibilityLabel));
const button = (drawn: Drawn, label: string) => {
  const found = drawn.parts.find(
    (p) => p.type === "Press" && p.props.label === label,
  );
  assert.ok(found, `no ${label} in ${does(drawn).join(" | ")}`);
  return found;
};
const tap = (drawn: Drawn, label: string) =>
  (button(drawn, label).props.onPress as (() => void) | undefined)?.();
const box = (drawn: Drawn, label: string) => {
  const found = drawn.parts.find(
    (p) =>
      typeof p.type === "function" &&
      p.type.name === "TextInput" &&
      p.props.accessibilityLabel === label,
  );
  assert.ok(found, `no box ${label}`);
  return found;
};
const pageOf = (
  view: object,
  over: object = {},
  platform: "ios" | "android" = "ios",
) => {
  const show = placeRecord("meters/MeterPage.tsx", "MeterPage", { platform });
  return () =>
    show({
      context: context(),
      asset: washTank,
      view,
      actions: may("Planner"),
      onBack: none,
      openActivity: none,
      ...over,
    });
};
const settled = () => new Promise((done) => setImmediate(done));

describe("a meter's page on phones (#1354)", () => {
  it("speaks each figure with its name and the words under it", () => {
    const said = labels(pageOf(hours())());
    assert.ok(said.includes("Last confirmed, 4,223 hr, 13 Dec 09:41"));
    assert.ok(
      said.includes(
        "Forecast, 18.6 hr a day, Average use per day, last 30 days, Oil change, about Mon 4 Jan 2027",
      ),
    );
  });

  it("speaks a rollover with its figures, and a reading with what holds it", () => {
    const waiting = reading("r7", 4950, 15, {
      local: true,
      sync: "saved_on_device" as never,
    });
    const said = labels(pageOf(meterOf([...history, waiting]))());
    assert.ok(
      said.some((words) => /^4,950 hr, .*, Saved on device$/.test(words)),
    );
    assert.ok(
      labels(pageOf(hours())()).includes(
        "Rollover, 4,167 hr to 0 hr, 10 Dec 09:41, Dana Lee",
      ),
    );
  });

  it("gives a long figure in the history a second line", () => {
    const drawn = pageOf(hours())();
    const figure = drawn.parts.find(
      (p) => p.type === "HumText" && p.props.children === "4,130 hr",
    );
    assert.ok(figure);
    const { lines } = figure.props;
    assert.equal(
      typeof lines === "object" && lines ? Object.values(lines)[0] : lines,
      2,
      JSON.stringify(lines),
    );
  });

  it("strikes a void reading out and keeps it quiet", () => {
    const drawn = pageOf(hours())();
    const figure = (value: string) => {
      const found = drawn.parts.find(
        (p) => p.type === "HumText" && p.props.children === value,
      );
      assert.ok(found, `no ${value}`);
      return found;
    };
    const lined = (value: string) =>
      styleOf(figure(value)).textDecorationLine === "line-through";
    assert.equal(lined("9,037 hr"), true);
    assert.equal(lined("4,130 hr"), false);
    assert.notEqual(
      figure("9,037 hr").props.color,
      figure("4,130 hr").props.color,
    );
  });

  it("goes back to every reading from a list with none in it", () => {
    const draw = pageOf(meterOf([reading("r1", 4000, 0)]));
    tap(draw(), "To check 0");
    const whole = "4,000 hr, 1 Dec 09:41 · Sam Ortiz · Typed";
    assert.ok(!does(draw()).includes(whole));
    tap(draw(), "Show all readings");
    assert.ok(!does(draw()).includes("Show all readings"));
    assert.ok(does(draw()).includes(whole));
  });

  it("takes a reading's menu to its void form or to the activity", () => {
    const gone: string[] = [];
    const draw = pageOf(
      hours(),
      {
        onBack: () => gone.push("back"),
        openActivity: () => gone.push("activity"),
      },
      "android",
    );
    tap(draw(), "Actions for 4,130 hr");
    tap(draw(), "Void reading…");
    assert.ok(box(draw(), "Reason"));
    assert.equal(gone.length, 0);

    const again = pageOf(
      hours(),
      {
        onBack: () => gone.push("back"),
        openActivity: () => gone.push("activity"),
      },
      "android",
    );
    tap(again(), "Actions for 4,130 hr");
    tap(again(), "Show in Activity");
    assert.deepEqual(gone, ["back", "activity"]);
  });

  it("Android: confirms the latest reading to check, and shows it is busy", async () => {
    const sent: unknown[][] = [];
    let answer: (value: unknown) => void = none;
    let synced = 0;
    const draw = pageOf(
      meterOf([
        ...history,
        reading("r8", 5200, 16, { status: "flagged", flag: "high_use" }),
      ]),
      {
        context: context({
          api: {
            decide: (...args: unknown[]) => {
              sent.push(args);
              return new Promise((done) => {
                answer = done;
              });
            },
          },
          synced: () => {
            synced += 1;
          },
        }),
      },
      "android",
    );
    assert.ok(shows(draw()).some((words) => words.startsWith("5,200 hr on")));
    tap(draw(), "Confirm");
    await settled();
    assert.deepEqual(sent, [
      ["meter-1", { kind: "confirm", reading_id: "r8" }],
    ]);
    assert.equal(
      (button(draw(), "Confirm").props.state as { busy?: boolean }).busy,
      true,
    );
    answer({ kind: "ok", value: null });
    await settled();
    assert.equal(synced, 1);
  });
});

describe("the sheets a meter's readings open on phones (#1354)", () => {
  const sheetOf = (name: string, props: object) => {
    const show = placeRecord("meters/MeterSheets.tsx", name, {});
    return () =>
      show({
        context: context(),
        asset: washTank,
        view: hours(),
        reading: history.at(-1),
        onReset: none,
        onClose: none,
        ...props,
      });
  };

  it("confirms only with a connection", () => {
    const state = (online: boolean) =>
      button(
        sheetOf("CheckSheet", { context: context({ online }) })(),
        "Confirm",
      ).props.state as { disabled?: boolean } | undefined;
    assert.equal(state(false)?.disabled, true);
    assert.notEqual(state(true)?.disabled, true);
  });

  it("goes from a rollover to its form", () => {
    let reset = 0;
    const drawn = sheetOf("CheckSheet", {
      onReset: () => {
        reset += 1;
      },
    })();
    const row = drawn.parts.find(
      (p) =>
        p.type === "Press" &&
        String(p.props.label).startsWith("It rolled over"),
    );
    assert.ok(row, does(drawn).join(" | "));
    (row.props.onPress as () => void)();
    assert.equal(reset, 1);
  });

  it("types a unit for a counter only, and says when it is missing", () => {
    const draw = sheetOf("MeterForm", { view: null, actions: may("Admin") });
    assert.equal(box(draw(), "Unit").props.editable, false);
    tap(draw(), "Counter");
    assert.equal(box(draw(), "Unit").props.editable, true);
    const before = shows(draw());
    tap(draw(), "Save");
    const problems = shows(draw()).filter((words) => !before.includes(words));
    assert.equal(problems.length, 2, problems.join(" | "));
  });

  it("asks for a first reading only from someone who may record one", () => {
    const actions = may("Admin");
    const boxes = (startingReading: boolean) =>
      does(
        sheetOf("MeterForm", {
          view: null,
          actions: { ...actions, startingReading },
        })(),
      ).filter((label) => label.startsWith("Starting reading"));
    assert.equal(boxes(true).length, 1);
    assert.equal(boxes(false).length, 0);
  });
});

describe("an asset's meters on phones (#1354)", () => {
  const groupOf = (over: Record<string, unknown> = {}) => {
    const show = placeRecord("meters/MetersGroup.tsx", "MetersGroup", {});
    return () =>
      show({
        context: context(over),
        asset: washTank,
        retired: false,
        openActivity: none,
      });
  };
  const empty = (role: "Planner" | "Technician") =>
    groupOf({ store: { views: [] }, session: as(role) })();

  it("offers a first meter only to someone who may add one", () => {
    assert.ok(does(empty("Planner")).includes("Add meter"));
    assert.ok(!does(empty("Technician")).includes("Add meter"));
  });

  it("opens a meter's page from its row", () => {
    const draw = groupOf();
    const row = does(draw()).find((label) => label.startsWith("Run hours, "));
    assert.ok(row);
    assert.ok(!does(draw()).includes("Back to Wash tank"));
    tap(draw(), row);
    assert.ok(does(draw()).includes("Back to Wash tank"));
  });

  it("shows both of two plans that read the same", () => {
    const plan = (id: string) => ({
      id,
      code: "PM-0001",
      title: "Oil change",
      mode: "floating" as const,
      meter_interval: 500,
      next_due_reading: 4500,
      next_due_on: null,
      state: "on" as const,
    });
    const drawn = groupOf({
      store: { views: [meterOf(history, { plans: [plan("p1"), plan("p2")] })] },
    })();
    const lines = drawn.parts.filter(
      (p) =>
        p.type === "HumText" && String(p.props.children).includes("Oil change"),
    );
    assert.equal(lines.length, 2);
    assert.equal(lines[0]?.props.children, lines[1]?.props.children);
    // React would drop one of two lines that have one key.
    assert.notEqual(lines[0]?.path, lines[1]?.path);
  });

  it("shows and speaks a reading that is not sent yet", () => {
    const waiting = reading("r7", 4950, 15, {
      local: true,
      sync: "saved_on_device" as never,
    });
    const drawn = groupOf({
      store: { views: [meterOf([...history, waiting])] },
    })();
    assert.ok(shows(drawn).includes("Saved on device"));
    assert.ok(
      does(drawn).some((label) =>
        /^Run hours, .*, Saved on device$/.test(label),
      ),
    );
  });

  it("says that it is loading, and tries again after it failed", () => {
    const loading = groupOf({ store: { views: [] }, load: "loading" })();
    assert.ok(
      loading.parts.some(
        (p) => p.props.accessibilityLabel === "Loading readings",
      ),
      loading.parts.map((p) => p.props.accessibilityLabel).join(" | "),
    );
    let tried = 0;
    const failed = groupOf({
      store: { views: [] },
      load: "failed",
      retry: () => {
        tried += 1;
      },
    })();
    tap(failed, "Try again");
    assert.equal(tried, 1);
  });
});

describe("recording readings on phones (#1354)", () => {
  const recordOf = (over: Record<string, unknown> = {}) => {
    const show = placeRecord(
      "meters/RecordReadingsSheet.tsx",
      "RecordReadingsSheet",
      {},
    );
    return () =>
      show({
        context: context(over),
        asset: washTank,
        views: [
          steady(),
          strokes([reading("s1", 800, 0), reading("s2", 900, 10)]),
        ],
        onClose: none,
      });
  };
  const type = (draw: () => Drawn, label: string, words: string) => {
    (box(draw(), label).props.onChangeText as (words: string) => void)(words);
    draw();
  };
  const leave = (draw: () => Drawn, label: string) =>
    (box(draw(), label).props.onBlur as (event: object) => void)({});
  const wrong = "Use numbers only, like 14,298.";

  it("says a wrong number after the box is left, not while typing", () => {
    const draw = recordOf();
    type(draw, "Run hours, hr", "4x");
    assert.ok(!shows(draw()).includes(wrong));
    leave(draw, "Run hours, hr");
    assert.ok(shows(draw()).includes(wrong), shows(draw()).join(" | "));
  });

  it("keeps the last reading in sight under a wrong number", () => {
    const draw = recordOf();
    const last = shows(draw()).find((words) => words.includes("4,223"));
    assert.ok(last, shows(draw()).join(" | "));
    type(draw, "Run hours, hr", "4x");
    leave(draw, "Run hours, hr");
    const now = shows(draw());
    assert.ok(now.includes(wrong));
    assert.equal(now.filter((words) => words.includes("4,223")).length, 1);
  });

  it("warns about an unusual number as soon as the box is left", () => {
    const draw = recordOf();
    type(draw, "Run hours, hr", "9000");
    const before = shows(draw());
    leave(draw, "Run hours, hr");
    const after = shows(draw()).filter((words) => !before.includes(words));
    assert.equal(after.length, 3, after.join(" | "));
  });

  it("explains a lower number to a counter, not to an hour meter", () => {
    const said = (label: string, words: string) => {
      const draw = recordOf();
      type(draw, label, words);
      leave(draw, label);
      return shows(draw());
    };
    const next =
      "If the meter was replaced or rolled over, a Team lead, Planner or Supervisor records that next.";
    assert.ok(said("Strokes, strokes", "100").includes(next));
    assert.ok(!said("Run hours, hr", "100").includes(next));
  });

  it("fills a bar for each number that is typed", () => {
    const filled = (draw: () => Drawn) =>
      draw().parts.filter((p) => {
        const look = styleOf(p);
        return look.height === 4 && look.backgroundColor === colors.focus;
      }).length;
    const draw = recordOf();
    assert.equal(filled(draw), 0);
    type(draw, "Run hours, hr", "4300");
    assert.equal(filled(draw), 1);
  });

  it("marks a scanned label with its own icon", () => {
    const icons = (scan: unknown) =>
      recordOf({ scan })()
        .parts.filter((p) => p.type === "Icon")
        .map((p) => p.props.name);
    assert.ok(!icons(null).includes("scan"));
    assert.ok(
      icons({ assetId: "a1", at: NOW - 60_000 }).includes("scan"),
      icons({ assetId: "a1", at: NOW - 60_000 }).join(" | "),
    );
  });
});

describe("the words by a meter's chart on phones (#1354)", () => {
  const chartOf = (view: object) =>
    placeRecord("meters/UseChart.tsx", "UseChart", { platform: "android" })({
      view,
      timeZone: TZ,
    });

  it("speaks that the chosen reading is left out", () => {
    const said = (view: object) =>
      chartOf(view)
        .parts.map((p) =>
          JSON.stringify([
            p.props.accessibilityValue,
            p.props.accessibilityLabel,
            p.props.said,
          ]),
        )
        .join(" ");
    assert.match(said(hours()), /Excluded from forecast/);
    assert.doesNotMatch(said(steady()), /Excluded from forecast/);
  });

  it("keeps a gap between the readings of one day, and an outline open", () => {
    const drawn = chartOf(
      meterOf([
        reading("r1", 4000, 0),
        reading("r2", 4180, 11),
        ...[0, 1, 2, 3, 4, 5].map((n) =>
          reading(`d${n}`, 4300 + n, 12 + n / 24, {
            status: "flagged",
            flag: "high_use",
            flag_rate: 12,
          }),
        ),
      ]),
    );
    const outlines = drawn.parts
      .filter((p) => p.props.stroke === colors.dataLimit)
      .map(({ props }) => {
        const { x, width, strokeWidth } = props as Record<string, number>;
        assert.ok(x !== undefined && width && strokeWidth);
        assert.ok(width > strokeWidth, `${width} inside ${strokeWidth}`);
        return [x - strokeWidth / 2, x + width + strokeWidth / 2] as const;
      });
    assert.equal(outlines.length, 6);
    for (const [i, [from]] of outlines.entries())
      if (i) {
        const gap = from - (outlines[i - 1]?.[1] ?? 0);
        assert.ok(gap > 0.4, `${gap} between two columns`);
      }
  });

  it("still shows a column for each of forty readings of one day", () => {
    const columns = chartOf(
      meterOf([
        reading("r1", 4000, 0),
        reading("r2", 4180, 11),
        ...Array.from({ length: 40 }, (_, n) =>
          reading(`d${n}`, 4300 + n, 12 + n / 48, {
            status: "flagged",
            flag: "high_use",
            flag_rate: 12,
          }),
        ),
      ]),
    ).parts.filter((p) => p.props.stroke === colors.dataLimit);
    assert.equal(columns.length, 40);
    for (const { props } of columns) {
      const { width, strokeWidth } = props as Record<string, number>;
      assert.ok(width && strokeWidth);
      assert.ok(width + strokeWidth >= 0.99, `${width + strokeWidth} wide`);
    }
  });

  it("makes today's date the strong one of the three", () => {
    const drawn = chartOf(hours());
    const weight = (words: string) => {
      const found = drawn.parts.find(
        (p) => p.type === "HumText" && p.props.children === words,
      );
      assert.ok(found, `no ${words}`);
      return [found.props.text, found.props.color];
    };
    assert.notDeepEqual(weight("20 Dec"), weight("20 Nov"));
    assert.deepEqual(weight("5 Dec"), weight("20 Nov"));
  });
});
