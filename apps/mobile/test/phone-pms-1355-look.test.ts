import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { pmDraftReviewCopy, pmDueView, pmStaleText } from "@hum/session";
import { humTheme, phoneSizes } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { fieldBox, formLook } from "../src/auth/look.ts";
import { pmCopy } from "../src/pms/copy.ts";
import { barShowsTitle } from "../src/shell/layout.ts";
import {
  type Look,
  type Part,
  platforms,
  schemes,
  styleOf,
} from "./draw-part.ts";
import { at, heard, saidBy } from "./phone-pms-1355-draw.ts";
import {
  draftReview,
  entries,
  lateDetail,
  ORDER,
  offRoute,
  page,
  pmList,
  rejectSheet,
  routeOpen,
  routePage,
  routeRow,
  row,
  setupPage,
  shows,
  triggerCards,
  wholes,
} from "./phone-pms-1355-samples.ts";
import { draftJson } from "./pm-draft-samples.ts";
import { now, pmRow } from "./pm-meter-519-samples.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How the PM and route screens look on phones (#1355, DESIGN.md, Phones):
// what each part is drawn as, at both phones' text sizes and in both themes.

mock.timers.enable({ apis: ["Date"], now: new Date(now) });

type Case = Required<Pick<Look, "platform" | "scheme" | "fontScale">>;
const looks: Case[] = platforms.flatMap((platform) =>
  schemes.flatMap((scheme) =>
    [1, 1.5, 3.1].map((fontScale) => ({ platform, scheme, fontScale })),
  ),
);
const plain = looks.filter((look) => look.fontScale === 1);

const has = (outer: Part, inner: Part) =>
  inner.path !== outer.path && inner.path.startsWith(outer.path);
/** The words on screen, without the ones drawn out of sight to be measured. */
const texts = (drawn: Drawn) => {
  const unseen = drawn.parts.filter((p) => styleOf(p).opacity === 0);
  return drawn.parts.filter(
    (p) =>
      p.type === "HumText" &&
      saidBy(p) !== "" &&
      !unseen.some((outer) => outer === p || has(outer, p)),
  );
};
const icons = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "Icon");
const words = (drawn: Drawn, text: string) => {
  const found = texts(drawn).find((p) => saidBy(p) === text);
  assert.ok(
    found,
    `no words ${text} in ${texts(drawn).map(saidBy).join(" | ")}`,
  );
  return found;
};
const iconNames = (drawn: Drawn) => icons(drawn).map((p) => p.props.name);
const inkOf = (part: Part) => part.props.color ?? styleOf(part).color;
/** Fills behind some words, other than the page and the card they stand on. */
const plates = (drawn: Drawn, part: Part, scheme: "light" | "dark") => {
  const { canvas, surface } = humTheme[scheme];
  return drawn.parts
    .filter((p) => has(p, part))
    .map((p) => styleOf(p).backgroundColor)
    .filter((fill) => fill && fill !== canvas && fill !== surface);
};
/** The icon on the same line as some words. */
const iconBeside = (drawn: Drawn, text: string) => {
  const line = frame(words(drawn, text).node);
  const found = icons(drawn).find((p) => {
    const box = frame(p.node);
    const middle = box.y + box.height / 2;
    return middle > line.y - 1 && middle < line.y + line.height + 1;
  });
  assert.ok(found, `no icon beside ${text}`);
  return found;
};

describe("every PM screen, at every size and in both themes", () => {
  for (const [name, show] of Object.entries({ ...shows, ...wholes })) {
    it(`${name}: no words cut at the side, and every action is a full target`, () => {
      for (const look of looks) {
        const drawn = show(at, look);
        for (const part of texts(drawn)) {
          const box = frame(part.node);
          assert.ok(
            box.x >= -0.5 && box.x + box.width <= 390.5,
            `${saidBy(part)} runs ${box.x} to ${box.x + box.width} at ${JSON.stringify(look)}`,
          );
        }
        const least = look.platform === "ios" ? 44 : 48;
        for (const part of drawn.parts)
          if (part.type === "Press" && part.props.style) {
            const { height } = frame(part.node);
            assert.ok(
              height >= least - 0.01,
              `${part.props.label} is ${height} high on ${look.platform}`,
            );
          }
      }
    });

    it(`${name}: words read at 4.5 and icons at 3 on what they stand on`, () => {
      for (const look of plain) {
        const colors = humTheme[look.scheme];
        const drawn = show(at, look);
        const fills = drawn.parts.filter(
          (p) => typeof styleOf(p).backgroundColor === "string",
        );
        for (const part of [...texts(drawn), ...icons(drawn)]) {
          const ink = inkOf(part);
          if (typeof ink !== "string") continue;
          const plate = fills
            .filter((p) => has(p, part))
            .sort((a, b) => b.path.length - a.path.length)[0];
          const grounds = plate
            ? [String(styleOf(plate).backgroundColor)]
            : [colors.canvas, colors.surface];
          for (const ground of grounds) {
            if (!/^#[0-9A-F]{6}$/i.test(ground)) continue;
            const got = contrastRatio(ink, ground);
            const least = part.type === "Icon" ? 3 : 4.5;
            assert.ok(
              got >= least,
              `${part.props.name ?? saidBy(part)}: ${ink} on ${ground} is ${got.toFixed(2)} in ${look.scheme}`,
            );
          }
        }
      }
    });
  }
});

describe("a PM's page", () => {
  it("puts the point, the open work order and the last outcome in one card", () => {
    for (const look of plain) {
      const drawn = shows.pageOpen(at, look);
      const cards = drawn.parts.filter((p) => styleOf(p).borderRadius === 18);
      const facts = ["Next due", "Open work order", "Last outcome"].map(
        (label) => words(drawn, label),
      );
      const card = cards.find((c) => facts.every((f) => has(c, f)));
      assert.ok(card, "one card holds the three facts");
      const tops = facts.map((f) => frame(f.node).y);
      assert.deepEqual(
        tops,
        [...tops].sort((a, b) => a - b),
      );
    }
  });

  it("gives a date and a meter a row each, and draws no progress bar", () => {
    for (const look of plain) {
      const drawn = shows.pageBoth(at, look);
      assert.equal(
        texts(drawn).filter((p) => saidBy(p) === "Next due").length,
        2,
      );
      assert.ok(iconNames(drawn).includes("calendar"));
      assert.ok(iconNames(drawn).includes("timer"));
      assert.deepEqual(
        drawn.parts.filter(
          (p) =>
            p.props.accessibilityRole === "progressbar" ||
            /%$/.test(String(styleOf(p).width ?? "")),
        ),
        [],
      );
    }
  });

  it("says its state once under its name, as an icon and words with no plate", () => {
    for (const look of plain)
      for (const [show, state] of [
        [wholes.pmOn, "On"],
        [wholes.pmPaused, "Paused"],
        [wholes.pmEnded, "Ended"],
      ] as const) {
        const drawn = show(at, look);
        const found = texts(drawn).filter((p) => saidBy(p) === state);
        assert.equal(found.length, 1, `${state} is said once`);
        const word = found[0] as Part;
        iconBeside(drawn, state);
        assert.deepEqual(plates(drawn, word, look.scheme), []);
      }
  });

  const late = (entry: keyof typeof entries) =>
    page(entries[entry], { detail: lateDetail });
  it("says late in words with an icon, in red ink", () => {
    for (const look of plain) {
      const drawn = late("open")(at, look);
      const line = words(drawn, "Late · still open");
      assert.equal(inkOf(line), humTheme[look.scheme].redlineText);
      assert.equal(iconBeside(drawn, "Late · still open").props.name, "alert");
    }
  });
  it("speaks late with its open work order, and opens that work order", () => {
    const opened: string[] = [];
    const drawn = page(entries.open, {
      detail: lateDetail,
      onOpenWorkOrder: (id) => opened.push(id),
    })(at);
    const row = drawn.parts.find(
      (p) =>
        p.type === "Press" &&
        String(p.props.label).startsWith("Open work order, "),
    );
    assert.ok(row, "the open work order is a button");
    assert.match(String(row.props.label), /, Late · still open, /);
    (row.props.onPress as () => void)();
    assert.deepEqual(opened, [ORDER]);
  });
  it("doesn't say late on a paused PM, before the server has said so, or for another work order", () => {
    const other = page(entries.open, {
      detail: { ...lateDetail, open: { ...lateDetail.open, id: "other" } },
    });
    for (const drawn of [late("pausedOpen")(at), shows.pageOpen(at), other(at)])
      assert.ok(!texts(drawn).some((p) => saidBy(p).startsWith("Late")));
  });
});

describe("what stands under Next due", () => {
  it("starts where the card above it starts", () => {
    for (const look of plain) {
      const drawn = shows.pageBoth(at, look);
      const notes = drawn.parts.filter(
        (p) => typeof p.type === "function" && p.type.name === "Footnote",
      );
      assert.ok(notes.length > 0, "a line under the two rows");
      for (const note of notes) {
        const line = words(drawn, saidBy(note));
        assert.notEqual(styleOf(line).textAlign, "center");
      }
    }
  });
});

describe("a route's page", () => {
  const audit = { maySee: true };
  const activity = (drawn: Drawn) => {
    const found = drawn.parts.find((p) => p.props.label === "Activity");
    assert.ok(found, "no Activity");
    return found.props.iconOnly;
  };
  it("gives Activity its icon alone where two buttons need the bar", () => {
    const three = routePage(routeOpen, { audit });
    const two = routePage(routeOpen, { audit, may: { skip: false } });
    const pressed = (drawn: Drawn) =>
      drawn.parts.filter((p) => p.type === "Press").map((p) => p.props.label);
    assert.ok(pressed(three(at)).includes("Skip cycle"));
    assert.ok(!pressed(two(at)).includes("Skip cycle"));
    assert.equal(activity(three(at)), true);
    assert.equal(activity(two(at)), false);
    assert.equal(activity(two(at, { platform: "android" })), true);
  });

  it("speaks the day the last cycle ended, as it shows it", () => {
    const drawn = shows.routePageOpen(at);
    const shown = texts(drawn).map(saidBy);
    const label = shown.indexOf("Last outcome");
    assert.ok(label >= 0, shown.join(" | "));
    const [, value, line] = shown.slice(label);
    assert.match(String(line), /^Mon 7 Dec/);
    const said = ["Last outcome", value, line].join(", ").replace(" · ", ", ");
    assert.ok(heard(drawn).includes(said), heard(drawn).join(" | "));
  });
});

describe("where a PM's and a route's code stands", () => {
  for (const [name, show, code] of [
    ["a PM", wholes.pmOn, "PM-0042"],
    ["a route", shows.routePage, "PM-0040"],
  ] as const)
    it(`${name}: in the top bar, and under the name where the bar has no room`, () => {
      for (const look of looks) {
        const drawn = show(at, look);
        assert.ok(
          drawn.parts.some(
            (p) => p.props.accessibilityLabel === `bar: ${code}`,
          ),
          "the bar holds the code",
        );
        const under = texts(drawn).some((p) => saidBy(p).startsWith(code));
        assert.equal(
          under,
          !barShowsTitle(look.platform, look.fontScale),
          JSON.stringify(look),
        );
      }
    });
});

describe("a route's checkpoints", () => {
  it("shows each one's number, in walk order", () => {
    for (const look of plain) {
      const numbers = texts(shows.routePageOpen(at, look))
        .filter((p) => /^\d$/.test(saidBy(p)))
        .sort((a, b) => frame(a.node).y - frame(b.node).y)
        .map(saidBy);
      assert.deepEqual(numbers, ["1", "2", "3", "4"]);
    }
  });
});

describe("the PM list", () => {
  it("shows each PM's state as an icon and a word with no plate", () => {
    for (const look of plain)
      for (const [show, state] of [
        [shows.rowDated, "On"],
        [shows.rowPaused, "Paused"],
        [shows.rowEnded, "Ended"],
      ] as const) {
        const drawn = show(at, look);
        iconBeside(drawn, state);
        assert.deepEqual(plates(drawn, words(drawn, state), look.scheme), []);
      }
  });

  it("wraps a PM's interval, and never cuts it", () => {
    for (const look of plain)
      for (const show of [shows.rowDated, shows.rowBoth, shows.rowPaused]) {
        const line = texts(show(at, look)).find((p) =>
          saidBy(p).startsWith("PM-0042 · Every "),
        );
        assert.ok(line, "the code and interval stand in one line of words");
        assert.equal(line.props.lines, undefined);
      }
  });

  it("draws the button beside the filters as high as they are", () => {
    for (const look of plain) {
      const drawn = pmList([entries.open])(at, look);
      const found = drawn.parts.find(
        (p) => p.type === "Press" && p.props.label === pmStaleText.entry(),
      );
      assert.ok(found, "no button beside the filters");
      assert.equal(
        frame(found.node).height,
        phoneSizes.target[look.platform],
        look.platform,
      );
    }
  });

  it("says once that a PM or a route is off, on screen and spoken", () => {
    const { offPm, offPaused, offMeter } = entries;
    for (const look of plain)
      for (const show of [
        row(offPm),
        row(offPaused),
        row(offMeter),
        routeRow(offRoute),
      ]) {
        const drawn = show(at, look);
        for (const said of [
          texts(drawn).map(saidBy).join(" | "),
          heard(drawn).join(" | "),
        ])
          assert.equal(said.split("Switched off").length - 1, 1, said);
      }
  });

  it("still says an import switched a PM off, and how the last cycle of one that is on ended", () => {
    const off = row(entries.offImported)(at);
    words(off, "Imported switched off for review");
    assert.ok(
      texts(shows.rowOpen(at)).some((p) =>
        /^Last\soutcome\s·\sOn\stime$/.test(saidBy(p)),
      ),
    );
  });

  it("names readings to check in amber beside the warning icon", () => {
    const meter = pmRow().meter;
    assert.ok(meter);
    for (const look of plain) {
      const drawn = at(
        "PmDueLine.tsx",
        "PmDueLine",
        look,
      )({
        view: pmDueView(
          pmRow({ meter: { ...meter, readings_to_check: 1 } }),
          now,
          "2026-12-09",
        ),
      });
      assert.equal(
        inkOf(words(drawn, "1 reading to check")),
        humTheme[look.scheme].textSecondary,
      );
      const mark = iconBeside(drawn, "1 reading to check");
      assert.equal(mark.props.name, "warning");
      assert.equal(mark.props.color, humTheme[look.scheme].amberText);
    }
  });
});

describe("a PM draft", () => {
  it("says AI before a value that is still Hum's, on both phones", () => {
    for (const platform of platforms) {
      const said = heard(shows.draftAi(at, { platform }), platform);
      assert.deepEqual(said.slice(0, 3), ["Interval", "AI", "Every 90 days"]);
    }
  });

  it("marks an AI value with the icon and a word, with no plate", () => {
    for (const look of plain) {
      const drawn = shows.draftAi(at, look);
      const mark = words(drawn, "AI");
      assert.equal(iconBeside(drawn, "AI").props.name, "sparkles");
      assert.deepEqual(plates(drawn, mark, look.scheme), []);
    }
  });

  it("puts Reject draft first, outlined, and fills Approve once no value is still marked AI", () => {
    // Every value decided, the required ones there, and no part to link.
    const decided = {
      counts: { drafted: 5, ai: 0, confirmed: 5, edited: 1, cleared: 1 },
      fields: draftJson()
        .fields.filter((f) => !f.key.startsWith("parts."))
        .map((f) => ({
          ...f,
          state: f.state === "ai" ? "confirmed" : f.state,
          value: f.key === "lead_days" ? 5 : f.value,
        })),
    };
    for (const look of plain) {
      const { ctaPrimaryBg, surface } = humTheme[look.scheme];
      const foot = (drawn: Drawn) =>
        drawn.parts
          .filter((p) => p.type === "Press")
          .slice(-2)
          .map((p) => [p.props.label, styleOf(p).backgroundColor ?? surface]);
      for (const [drawn, fill] of [
        [wholes.draft(at, look), surface],
        [draftReview(decided)(at, look), ctaPrimaryBg],
      ] as const)
        assert.deepEqual(foot(drawn), [
          [pmDraftReviewCopy.reject, surface],
          [pmDraftReviewCopy.approve, fill],
        ]);
    }
  });

  it("asks before it ends the draft, with the one red fill", () => {
    for (const look of plain) {
      const { redline } = humTheme[look.scheme];
      const [reject] = rejectSheet(at, look).parts.filter(
        (p) => p.type === "Press",
      );
      assert.equal(reject?.props.label, pmDraftReviewCopy.reject);
      assert.equal(styleOf(reject).backgroundColor, redline);
    }
  });

  it("has no dashed edge: that means a place to drop or capture", () => {
    for (const show of [wholes.draft, shows.draftNone, shows.draftConfirmed])
      for (const look of plain)
        assert.ok(
          show(at, look).parts.every(
            (p) => styleOf(p).borderStyle !== "dashed",
          ),
        );
  });
});

describe("the parts every screen shares, on the PM screens", () => {
  const list = pmList([entries.open, entries.offPm]);
  const cardsOf = (drawn: Drawn) =>
    drawn.parts.filter((p) => styleOf(p).borderRadius === 18);

  it("writes the words that act in a top bar in the colour of a link", () => {
    for (const look of plain) {
      const { link } = humTheme[look.scheme];
      assert.equal(inkOf(words(setupPage(at, look), pmCopy.done)), link);
      // Android has the round button instead.
      if (look.platform === "ios")
        assert.equal(inkOf(words(list(at, look), pmCopy.newPm)), link);
    }
  });

  it("starts a page's name and its folded headings where its cards start", () => {
    for (const look of plain.filter((l) => l.platform === "ios"))
      for (const [show, name] of [
        [list, "PMs"],
        [wholes.pmOn, "Compressor service"],
        [wholes.pmOn, "Cycle history · 1"],
        [shows.routePage, "Cycle history"],
      ] as const) {
        const drawn = show(at, look);
        const [card] = cardsOf(drawn);
        assert.ok(card, "a card");
        const start = frame(words(drawn, name).node).x;
        assert.equal(start, frame(card.node).x, name);
      }
  });

  it("puts the choice of trigger in a card with a line round it", () => {
    for (const look of plain) {
      const drawn = triggerCards(at, look);
      const [card] = cardsOf(drawn);
      assert.ok(card, "a card");
      assert.equal(styleOf(card).borderColor, humTheme[look.scheme].hairline);
      assert.ok(Number(styleOf(card).borderWidth) > 0);
      assert.equal(
        drawn.parts.filter((p) => p.type === "Press" && has(card, p)).length,
        3,
      );
    }
  });

  it("draws the search box as every other field is drawn", () => {
    for (const look of plain) {
      const drawn = list(at, look);
      const input = drawn.parts.find((p) => p.props.returnKeyType === "search");
      assert.ok(input, "the search field");
      const box = drawn.parts
        .filter((p) => has(p, input) && styleOf(p).borderWidth)
        .at(0);
      const { backgroundColor, borderColor, borderWidth } = styleOf(box);
      const field = fieldBox(humTheme[look.scheme], look.platform, {});
      assert.deepEqual(
        { backgroundColor, borderColor, borderWidth },
        {
          backgroundColor: field.backgroundColor,
          borderColor: field.borderColor,
          borderWidth: field.borderWidth,
        },
      );
    }
  });

  it("locks the choice of trigger and the form's rows while the form is sent", () => {
    const pressed: string[] = [];
    const drawnWhile = (busy: boolean) => {
      const extra = { useFormLook: () => formLook(busy) };
      return [
        triggerCards(at, {}, extra),
        at(
          "../asset-types/ui.tsx",
          "InfoRow",
          {},
          extra,
        )({
          label: "Checklist",
          value: "3 steps",
          onPress: () => pressed.push("row"),
        }),
      ];
    };
    for (const busy of [false, true])
      for (const drawn of drawnWhile(busy)) {
        const buttons = drawn.parts.filter((p) => p.type === "Press");
        assert.ok(buttons.length > 0);
        for (const button of buttons) {
          assert.equal(
            typeof button.props.onPress,
            busy ? "undefined" : "function",
          );
          const dim = drawn.parts.filter(
            (p) => has(p, button) && styleOf(p).opacity === 0.6,
          );
          assert.equal(dim.length, busy ? 1 : 0, "dimmed once");
        }
      }
  });
});
