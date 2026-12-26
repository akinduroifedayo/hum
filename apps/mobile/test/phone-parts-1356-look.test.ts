import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { largeTextScale } from "../src/shell/layout.ts";
import { type Look, type Part, styleOf } from "./draw-part.ts";
import { at, focused, said } from "./phone-parts-1356-draw.ts";
import { as, ok, type Show } from "./phone-parts-1356-samples.ts";
import {
  alone,
  counted,
  moved,
  none,
  onCount,
  onIssues,
  onMoves,
  onNotice,
  onRepair,
  onTransfers,
  page,
  shipment,
  shows,
  transferClient,
  usage,
} from "./phone-parts-1356-samples-moves.ts";
import { holds, isPress, saidBy, tap } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How parts and stock look on phones (#1356, DESIGN.md, Phones): what each part
// is drawn as, at the phones' text sizes and in both themes.

type Case = Required<Pick<Look, "platform" | "scheme" | "fontScale">>;
type Theme = Case["scheme"];
/**
 * Both phones and both themes at the normal size, the largest text before
 * things go under each other, and the largest of all.
 */
const looks: Case[] = [
  { platform: "ios", scheme: "light", fontScale: 1 },
  { platform: "android", scheme: "dark", fontScale: 1 },
  { platform: "android", scheme: "light", fontScale: 1.45 },
  { platform: "ios", scheme: "dark", fontScale: 3.1 },
];
const plain = looks.slice(0, 2);

const has = (outer: Part, inner: Part) => holds(outer.path, inner.path);
const isSheet = (p: Part) => p.type === "View" && p.props.testID === "sheet";
const named = (name: string) => (p: Part) =>
  typeof p.type === "function" && p.type.name === name;
/** The newest sheet, or the page while none is open. */
const inFront = (drawn: Drawn) => {
  const sheet = drawn.parts.findLast(isSheet);
  return sheet ? drawn.parts.filter((p) => has(sheet, p)) : drawn.parts;
};
/** What is on screen, without words that are only being measured. */
const onScreen = (drawn: Drawn) => {
  const front = inFront(drawn);
  const unseen = front.filter((p) => {
    const { opacity, display } = styleOf(p);
    return opacity === 0 || display === "none";
  });
  return front.filter((p) => !unseen.some((o) => o === p || has(o, p)));
};
const texts = (drawn: Drawn) =>
  onScreen(drawn).filter((p) => p.type === "HumText" && saidBy(p).trim());
const icons = (drawn: Drawn) =>
  onScreen(drawn).filter((p) => p.type === "Icon");
const inkOf = (part: Part) =>
  (part.props.color ?? styleOf(part).color) as string;
const words = (drawn: Drawn, text: string) => {
  const found = texts(drawn).find((p) => saidBy(p) === text);
  assert.ok(
    found,
    `no words ${text} in ${texts(drawn).map(saidBy).join(" | ")}`,
  );
  return found;
};
/** The host parts around `part`, from the nearest out. */
const around = (drawn: Drawn, part: Part) =>
  drawn.parts
    .filter((p) => typeof p.type !== "function" && has(p, part))
    .sort((a, b) => b.path.length - a.path.length);
const labelOf = (p: Part) =>
  String(p.props.label ?? p.props.accessibilityLabel ?? "");
const button = (drawn: Drawn, label: string) => {
  const found = onScreen(drawn).find(
    (p) => isPress(p) && labelOf(p) === label && p.props.style,
  );
  assert.ok(found, `no button ${label} in ${said(drawn).join(" | ")}`);
  return found;
};
/**
 * The buttons with the one coloured fill, of their own or in a circle. The dot
 * of a chosen radio is not one.
 */
const filled = (drawn: Drawn, scheme: Theme) => {
  const { ctaPrimaryBg } = humTheme[scheme];
  const blue = onScreen(drawn).filter(
    (p) =>
      typeof p.type !== "function" &&
      styleOf(p).backgroundColor === ctaPrimaryBg,
  );
  return onScreen(drawn).filter(
    (p) =>
      p.type === "Press" &&
      p.props.role !== "radio" &&
      p.props.style &&
      blue.some((fill) => fill === p || has(p, fill)),
  );
};
/** Where a part stands on the phone: a sheet is as wide as the phone. */
const boxOf = (drawn: Drawn, part: Part) => {
  const sheet = drawn.parts.findLast((p) => isSheet(p) && has(p, part));
  const { x, y, width, height } = frame(part.node);
  const left = x - (sheet ? frame(sheet.node).x : 0);
  return { x: left, y, right: left + width, bottom: y + height, width, height };
};
/** The grouped card around `part`: white, one thin line, corners of 18. */
const cardOf = (drawn: Drawn, part: Part, scheme: Theme) => {
  const card = around(drawn, part).find((p) => styleOf(p).borderWidth);
  assert.ok(card, `${labelOf(part) || saidBy(part)} stands in a card`);
  const { surface, hairline } = humTheme[scheme];
  const { backgroundColor, borderColor, borderWidth, borderRadius } =
    styleOf(card);
  assert.deepEqual(
    [backgroundColor, borderColor, borderWidth, borderRadius],
    [surface, hairline, 1, 18],
  );
  return card;
};
/** The 1px lines between a card's rows. */
const linesIn = (drawn: Drawn, card: Part) =>
  drawn.parts.filter((p) => has(card, p) && styleOf(p).height === 1).length;
const outlinedButton = (part: Part, scheme: Theme) => {
  const { surface, controlLine } = humTheme[scheme];
  const { backgroundColor, borderColor, borderWidth } = styleOf(part);
  assert.deepEqual(
    [backgroundColor, borderColor, borderWidth],
    [surface, controlLine, 1],
    `${labelOf(part)} is outlined`,
  );
};
const iconBefore = (drawn: Drawn, part: Part) => {
  const box = boxOf(drawn, part);
  return icons(drawn).find((p) => {
    const at = boxOf(drawn, p);
    const middle = (at.y + at.bottom) / 2;
    return (
      at.right <= box.x + 0.5 &&
      at.right > box.x - 12 &&
      middle > box.y &&
      middle < box.bottom
    );
  });
};
/** A state is its icon and words in one colour, on its card's own ground. */
const isStatusLine = (drawn: Drawn, state: Part, scheme: Theme) => {
  const { canvas, surface } = humTheme[scheme];
  const icon = iconBefore(drawn, state);
  assert.ok(icon, `an icon stands before ${saidBy(state)}`);
  assert.equal(inkOf(icon), inkOf(state));
  for (const p of around(drawn, state))
    assert.ok(
      [undefined, "transparent", canvas, surface].includes(
        styleOf(p).backgroundColor,
      ),
      `${saidBy(state)} has a plate of ${styleOf(p).backgroundColor}`,
    );
};
const show = (name: string, look: Look) => {
  const draw = shows[name];
  assert.ok(draw, `no screen ${name}`);
  return draw(at, look);
};
/** The same, with the screen itself, to go on with it. */
const kept = async (draw: Show, look: Look) => {
  let screen: ReturnType<typeof at> | undefined;
  const drawn = await draw((...how) => {
    screen = at(...how);
    return screen;
  }, look);
  assert.ok(screen);
  return { drawn, screen };
};
/** The bar at the foot of a sheet: solid, side to side, a line above it. */
const barOf = (drawn: Drawn, scheme: Theme) => {
  const bar = inFront(drawn).find((p) => styleOf(p).borderTopWidth === 1);
  assert.ok(bar, "there is a bar");
  const { surface, hairline } = humTheme[scheme];
  const { backgroundColor, borderTopColor } = styleOf(bar);
  assert.deepEqual([backgroundColor, borderTopColor], [surface, hairline]);
  const { x, width } = boxOf(drawn, bar);
  assert.deepEqual([x, width], [0, 390]);
  return bar;
};

describe("every parts and stock screen, at every size and in both themes", () => {
  for (const name of Object.keys(shows))
    it(name, async () => {
      for (const look of looks) {
        const drawn = await show(name, look);
        const colors = humTheme[look.scheme];
        const { platform, scheme, fontScale } = look;
        const where = `on ${platform}, ${scheme}, at ${fontScale}`;
        for (const part of texts(drawn)) {
          const { x, right } = boxOf(drawn, part);
          assert.ok(
            x >= -0.5 && right <= 390.5,
            `${saidBy(part)} runs ${x} to ${right} ${where}`,
          );
          const card = around(drawn, part).find((p) => styleOf(p).borderWidth);
          if (!card) continue;
          const [inner, outer] = [boxOf(drawn, part), boxOf(drawn, card)];
          assert.ok(
            inner.right <= outer.right + 0.5 &&
              inner.bottom <= outer.bottom + 0.5,
            `${saidBy(part)} runs out of its card ${where}`,
          );
        }

        const least = platform === "ios" ? 44 : 48;
        for (const part of onScreen(drawn)) {
          // A segment's target is the whole control it is part of, and what
          // is behind a menu closes it.
          if (!isPress(part) || !part.props.style || !labelOf(part)) continue;
          if (part.props.role === "tab") continue;
          // The shared sheet's own word at the right of its title.
          if (drawn.parts.some((p) => named("SheetBar")(p) && has(p, part)))
            continue;
          const { width, height } = boxOf(drawn, part);
          const spare = 2 * Number(part.props.hitSlop ?? 0) + 0.01;
          assert.ok(
            height + spare >= least && width + spare >= least,
            `${labelOf(part)} is ${width} by ${height} ${where}`,
          );
        }

        for (const part of [...texts(drawn), ...icons(drawn)]) {
          const ink = inkOf(part);
          if (typeof ink !== "string" || ink === colors.textMuted) continue;
          const plate = around(drawn, part).find(
            (p) => typeof styleOf(p).backgroundColor === "string",
          );
          const grounds = plate
            ? [String(styleOf(plate).backgroundColor)]
            : [colors.canvas, colors.surface];
          for (const ground of grounds) {
            if (!/^#[0-9A-F]{6}$/i.test(ground)) continue;
            const got = contrastRatio(ink, ground);
            assert.ok(
              got >= (part.type === "Icon" ? 3 : 4.5),
              `${part.props.name ?? saidBy(part)}: ${ink} on ${ground} is ${got.toFixed(2)} ${where}`,
            );
          }
        }

        const main = filled(drawn, scheme);
        assert.ok(
          main.length <= 1,
          `${main.map(labelOf).join(" and ")} are both filled`,
        );
        for (const part of inFront(drawn)) {
          const style = styleOf(part);
          // Only what is chosen has a line of 2, and a radio's or tick box's own.
          const ring = around(drawn, part).some(
            (p) => p.props.role === "radio" || p.props.role === "checkbox",
          );
          assert.ok(
            (style.borderWidth ?? 0) <=
              (style.borderColor === colors.link || ring ? 2 : 1),
            `${labelOf(part)} has a line of ${style.borderWidth}`,
          );
          for (const shadow of ["boxShadow", "elevation", "shadowOpacity"])
            assert.ok(!style[shadow], `${shadow} on ${part.path}`);
          // No tinted box, and no coloured bar beside a figure.
          const { amberBg, redlineBg, clearBg, amberText, redlineText } =
            colors;
          assert.ok(
            ![amberBg, redlineBg, clearBg, amberText, redlineText].includes(
              style.backgroundColor,
            ),
            `${part.path} is filled with ${style.backgroundColor}`,
          );
        }
      }
    });
});

/** The buttons whose label starts with one of these, from the top. */
const rowsOf = (drawn: Drawn, ...starts: string[]) =>
  onScreen(drawn)
    .filter((p) => p.type === "Press" && p.props.style)
    .filter((p) => starts.some((start) => labelOf(p).startsWith(start)))
    .sort((a, b) => frame(a.node).y - frame(b.node).y);

describe("the stock list", () => {
  const name = "stock: the list, by a storekeeper";
  it("is one card, 16 from the sides, a line between its rows", async () => {
    for (const look of plain) {
      const drawn = await show(name, look);
      const rows = rowsOf(drawn, "Oil filter", "Drive belt", "Bearing grease");
      assert.equal(rows.length, 3);
      const card = cardOf(drawn, rows[0] as Part, look.scheme);
      assert.ok(rows.every((row) => has(card, row)));
      const { x, right } = boxOf(drawn, card);
      assert.deepEqual([x, right], [16, 374]);
      assert.equal(linesIn(drawn, card), 2);
    }
  });

  it("warns with an icon and words when none is free, in the figure's colour", async () => {
    for (const look of looks) {
      const { amberText } = humTheme[look.scheme];
      const drawn = await show(name, look);
      const states = texts(drawn).filter((p) => saidBy(p) === "None free");
      assert.equal(states.length, 2, "two of the three have none free");
      for (const state of states) {
        isStatusLine(drawn, state, look.scheme);
        assert.equal(iconBefore(drawn, state)?.props.name, "warning");
        assert.equal(inkOf(state), amberText);
      }
      for (const figure of ["-2 ea", "0 kg"])
        assert.equal(inkOf(words(drawn, figure)), amberText);
      assert.notEqual(inkOf(words(drawn, "7 ea")), amberText);
    }
  });

  it("outlines Counts and fills only what adds something", async () => {
    for (const look of plain) {
      const drawn = await show(name, look);
      outlinedButton(button(drawn, "Counts"), look.scheme);
      assert.deepEqual(filled(drawn, look.scheme).map(labelOf), ["Add part"]);
    }
  });

  it("names a bin to count first, with its outlined button under it", async () => {
    for (const look of plain) {
      const drawn = await show("counts: due, by a storekeeper", look);
      const rows = rowsOf(drawn, "Oil filter, ");
      const counts = rowsOf(drawn, "Count bin, ");
      const card = cardOf(drawn, rows[0] as Part, look.scheme);
      assert.equal(linesIn(drawn, card), 2);
      for (const [i, row] of rows.entries()) {
        const count = counts[i] as Part;
        outlinedButton(count, look.scheme);
        assert.ok(has(card, row) && has(card, count));
        assert.ok(boxOf(drawn, count).y >= boxOf(drawn, row).bottom - 12);
        const first = texts(drawn).find((p) => has(row, p)) as Part;
        assert.ok(labelOf(row).includes(saidBy(first)), saidBy(first));
        assert.match(saidBy(first), /^A-0\d$/);
      }
      const sent = await show("counts: saved here and not sent", look);
      const waits = texts(sent).find((p) => iconBefore(sent, p));
      assert.ok(waits, "a count that waits says so");
      isStatusLine(sent, waits, look.scheme);
    }
  });
});

describe("a part's page", () => {
  const FIGURES = ["Available", "On hand", "Reserved", "On order"];
  /** The four figures of the whole part, which come first on the page. */
  const figures = (drawn: Drawn) =>
    FIGURES.map((label) => boxOf(drawn, words(drawn, label)));

  it("has its four figures in one card, two across, one at the largest text", async () => {
    for (const look of looks) {
      const drawn = await show("part: by a storekeeper", look);
      const card = cardOf(drawn, words(drawn, "Available"), look.scheme);
      for (const label of FIGURES)
        assert.ok(has(card, words(drawn, label)), label);
      const [free, onHand, reserved, onOrder] = figures(drawn);
      assert.ok(free && onHand && reserved && onOrder);
      assert.ok(reserved.y > free.bottom && onOrder.y > onHand.bottom);
      if (look.fontScale < largeTextScale) {
        assert.equal(onHand.y, free.y);
        assert.ok(onHand.x >= 195);
        assert.equal(onOrder.y, reserved.y);
      } else
        for (const one of [onHand, reserved, onOrder])
          assert.equal(one.x, free.x);
    }
  });

  it("warns on the part's own free count alone, with the icon", async () => {
    for (const look of plain) {
      const { amberText } = humTheme[look.scheme];
      const drawn = await show("part: more reserved than there is", look);
      const amber = [...texts(drawn), ...icons(drawn)].filter(
        (p) => inkOf(p) === amberText,
      );
      assert.deepEqual(amber.map((p) => p.props.name ?? saidBy(p)).sort(), [
        "-2 ea",
        "warning",
      ]);
      isStatusLine(drawn, words(drawn, "-2 ea"), look.scheme);
      const some = await show("part: by a storekeeper", look);
      assert.ok(!texts(some).some((p) => inkOf(p) === amberText));
    }
  });

  it("gives each bin a card of its own, its label first", async () => {
    for (const look of looks) {
      const drawn = await show("part: by a storekeeper", look);
      const labels = [
        "A-01 · Main store",
        "A-02 · Main store",
        "A-03 · Line 2 cage",
      ];
      const cards = labels.map((label) =>
        cardOf(drawn, words(drawn, label), look.scheme),
      );
      assert.equal(new Set(cards).size, 3);
      for (const [i, card] of cards.entries()) {
        const inside = texts(drawn)
          .filter((p) => has(card, p))
          .sort((a, b) => boxOf(drawn, a).y - boxOf(drawn, b).y)
          .map(saidBy);
        assert.equal(inside[0], labels[i]);
        assert.deepEqual(
          inside.filter((text) => FIGURES.includes(text)),
          FIGURES,
        );
      }
    }
  });

  // Nothing is listed until both are chosen, so neither may read as optional.
  it("asks for a day where nobody chose one, never Any day or Unavailable (#1363)", async () => {
    const drawn = await show("moves: all of them, no dates yet", {});
    const said = texts(drawn).map(saidBy);
    assert.equal(said.filter((text) => text === "Choose a day").length, 2);
    assert.ok(!said.includes("Any day") && !said.includes("Unavailable"));
  });

  // Two filters often differ only in their last words.
  it("gives a spare part's name every line it needs (#1363)", async () => {
    const drawn = await show("fit: three parts", {});
    const names = drawn.parts
      .filter(named("ListRow"))
      .map((p) => p.props)
      .filter((row) => typeof row.figure === "string");
    assert.equal(names.length, 3);
    for (const row of names) assert.equal(row.titleLines, "wrap");
  });

  // The database sends three places after the point. Details never showed them.
  it("shows a quantity without the zeros after its point", async () => {
    const read = ok({
      ...page([moved(1, "issue", "4.000"), moved(2, "return", "2.500")]),
      usage: { issued: "4.000", returned: "2.500", netUsed: "1.500" },
    });
    for (const look of plain) {
      const drawn = await onMoves({ suggestedUsage: usage, read })(at, look);
      const said = texts(drawn).map(saidBy);
      for (const figure of ["−4 ea", "+2.5 ea", "4 ea", "2.5 ea", "1.5 ea"])
        assert.ok(said.includes(figure), figure);
    }
  });

  it("puts each movement's amount at the right, its date free to wrap", async () => {
    for (const look of looks) {
      const drawn = await show("moves: a period", look);
      const rows = rowsOf(drawn, "Issue, ", "Return, ", "Receipt, ");
      const card = cardOf(drawn, rows[0] as Part, look.scheme);
      assert.ok(rows.every((row) => has(card, row)));
      const date = texts(drawn).find(
        (p) => has(rows[0] as Part, p) && saidBy(p).startsWith("Tue 8 Dec"),
      );
      assert.ok(date);
      assert.equal(date.props.lines, undefined);
      if (look.fontScale > 1) continue;
      const amount = words(drawn, "−3 ea");
      assert.ok(boxOf(drawn, amount).x > 250);
      assert.equal(
        boxOf(drawn, amount).y,
        boxOf(drawn, words(drawn, "Issue")).y,
      );
    }
  });
});

describe("the sheets of parts and stock", () => {
  it("keep every field clear of the keyboard, on both phones", async () => {
    let sheets = 0;
    for (const name of Object.keys(shows))
      for (const look of plain) {
        const drawn = await show(name, look);
        const sheet = drawn.parts.findLast(isSheet);
        const field = inFront(drawn).find((p) => p.props.testID === "input");
        // The bin count's own sheet moves up by itself.
        if (!sheet || !field || sheet.props.mayClose) continue;
        const room = drawn.parts.find(
          (p) => named("KeyboardRoom")(p) && has(p, field),
        );
        assert.ok(
          room,
          `${name} on ${look.platform}: no room for the keyboard`,
        );
        assert.notEqual(room.props.enabled, false, `${name}, ${look.platform}`);
        sheets++;
      }
    assert.ok(sheets > 60, `${sheets} sheets have a field`);
  });

  it("have the way on filled, in a bar with a line above it", async () => {
    for (const [name, label] of [
      ["issue: not saved", "Issue 1 ea"],
      ["return: some", "Return 1 ea"],
      ["transfers: a new one, filled in", "Dispatch 2 ea"],
      ["transfers: one on its way", "Receive 2 ea"],
      ["count: not saved", "Record count"],
      ["spares: one that failed the inspection", "Record inspection"],
      ["repair: a removal", "Record removal"],
      ["repair: a cost, chosen", "Link repair cost"],
    ] as const)
      for (const look of plain) {
        const drawn = await show(name, look);
        const [main, ...more] = filled(drawn, look.scheme);
        assert.ok(main, `${name}: nothing is filled`);
        assert.equal(labelOf(main), label);
        assert.equal(more.length, 0);
        assert.ok(has(barOf(drawn, look.scheme), main), name);
        const { x, width, height } = boxOf(drawn, main);
        assert.deepEqual([x, width, height], [16, 358, 56], name);
      }
  });

  it("keep a bin count's title and Cancel off the sheet's edges", async () => {
    for (const look of plain) {
      const drawn = await show("count: not saved", look);
      const cancel = onScreen(drawn).find(
        (p) => p.type === "Press" && labelOf(p) === "Cancel",
      );
      assert.ok(cancel);
      const boxes = [words(drawn, "Count bin"), cancel].map((p) =>
        boxOf(drawn, p),
      );
      assert.ok(boxes.every(({ x, right }) => x >= 16 && right <= 374));
    }
  });

  it("say what went wrong right above the button, where it is seen", async () => {
    for (const [name, label] of [
      ["issue: not saved", "Issue 1 ea"],
      ["return: too many", "Return 9 ea"],
      ["return: not saved", "Return 1 ea"],
      ["repair: a removal, not saved", "Record removal"],
      ["transfers: a new one, not sent", "Try again"],
    ] as const)
      for (const look of plain) {
        const drawn = await show(name, look);
        const bar = barOf(drawn, look.scheme);
        const note = icons(drawn).find((p) => has(bar, p));
        assert.ok(note, `${name}: the bar says what went wrong`);
        const { redlineText } = humTheme[look.scheme];
        assert.deepEqual(
          [note.props.name, inkOf(note)],
          ["alert", redlineText],
        );
        assert.ok(
          boxOf(drawn, note).bottom < boxOf(drawn, button(drawn, label)).y,
        );
      }
  });
});

describe("what a job took", () => {
  it("has the amount at the right, and a date that may wrap", async () => {
    for (const look of looks) {
      const drawn = await show("issues: what came back", look);
      const date = words(drawn, "Issued Dec 8, 2026, 9:30 AM");
      assert.equal(date.props.lines, undefined);
      const card = cardOf(drawn, date, look.scheme);
      assert.equal(linesIn(drawn, card), 3, "four issues, one card");
      if (look.fontScale > 1) continue;
      const amount = boxOf(drawn, words(drawn, "3 ea"));
      assert.ok(Math.abs(amount.right - (boxOf(drawn, card).right - 17)) < 1);
    }
  });

  it("opens what came back under both of its buttons", async () => {
    for (const look of plain) {
      const drawn = await show("issues: what came back", look);
      const history = button(drawn, "Return history");
      assert.equal(
        (history.props.state as { expanded?: boolean }).expanded,
        true,
      );
      const line = boxOf(drawn, history);
      const beside = rowsOf(drawn, "Return unused")
        .map((p) => boxOf(drawn, p))
        .find((box) => box.y === line.y);
      assert.ok(beside && beside.x > line.right, "both stand on one line");
      const credit = boxOf(drawn, words(drawn, "Credit"));
      assert.ok(credit.y > line.bottom);
      for (const label of ["Return history", "Return unused", "Issue part"])
        outlinedButton(button(drawn, label), look.scheme);
    }
  });
});

describe("taking a part", () => {
  const steps = ["Issue part", "Oil filter, P-1041"];
  const sheetOf = (look: Look, movements = {}, ...more: string[]) =>
    onIssues({ ...none, ...movements }, {}, {}, ...steps, ...more)(at, look);

  it("has one less and one more beside the quantity, under it at the largest text", async () => {
    for (const look of looks) {
      const drawn = await sheetOf(look);
      const field = onScreen(drawn).find((p) => p.props.testID === "input");
      assert.ok(field);
      const frameOf = around(drawn, field).find((p) => styleOf(p).borderWidth);
      assert.ok(frameOf);
      const box = boxOf(drawn, frameOf);
      const [less, more] = ["Decrease quantity", "Increase quantity"].map(
        (label) => boxOf(drawn, button(drawn, label)),
      );
      assert.ok(less && more);
      assert.equal(less.y, more.y);
      assert.ok(less.right < more.x);
      if (look.fontScale < largeTextScale) {
        assert.deepEqual([less.y, less.bottom], [box.y, box.bottom]);
        assert.ok(box.right < less.x);
      }
      const unit = texts(drawn).find(
        (p) => has(frameOf, p) && saidBy(p) === "ea",
      );
      assert.ok(unit, "the unit stands in the field");
    }
  });

  it("chooses a bin with one tap, and marks the chosen one", async () => {
    for (const look of plain) {
      const before = await sheetOf(look);
      const bin = (drawn: Drawn, name: string) => button(drawn, name);
      const marks = (drawn: Drawn, name: string) =>
        icons(drawn).filter((p) => has(bin(drawn, name), p)).length;
      const { role, state } = bin(before, "Main store / A-01").props;
      assert.deepEqual(
        [role, (state as { checked: boolean }).checked],
        ["radio", false],
      );
      const after = await sheetOf(look, {}, "Main store / A-01");
      assert.equal(
        (bin(after, "Main store / A-01").props.state as { checked: boolean })
          .checked,
        true,
      );
      const plainMarks = marks(after, "Main store / A-02");
      assert.ok(
        look.platform === "android" ||
          marks(after, "Main store / A-01") > plainMarks,
      );
      cardOf(after, bin(after, "Main store / A-01"), look.scheme);
    }
  });

  it("puts the cursor in the first field that is missing, and keeps nothing", async () => {
    const queued: unknown[] = [];
    const movements = {
      ...none,
      queue: (_site: string, intent: unknown) => queued.push(intent) > 0,
    };
    const start = ["Issue part", "Main store / A-01", "Cost centre"];
    const missing = async (...typed: [string, string][]) => {
      const from = focused.length;
      await onIssues(
        movements,
        alone,
        {},
        ...start,
        ...typed,
        "Issue 1 ea",
      )(at, {});
      return focused.slice(from);
    };
    assert.deepEqual(await missing(), ["Cost centre"]);
    assert.deepEqual(await missing(["Cost centre", "Line 2"]), ["Reason"]);
    assert.deepEqual(queued, []);
    assert.deepEqual(
      await missing(["Cost centre", "Line 2"], ["Reason", "Spare"]),
      [],
    );
    assert.equal(queued.length, 1);
  });

  it("is kept once, however often it is pressed", async () => {
    const queued: unknown[] = [];
    const drawn = await sheetOf(
      {},
      { queue: (_site: string, intent: unknown) => queued.push(intent) > 0 },
      "Main store / A-01",
    );
    tap(drawn, "Issue 1 ea");
    tap(drawn, "Issue 1 ea");
    assert.equal(queued.length, 1);
  });

  it("opens the camera over what was typed, which is still there after it", async () => {
    for (const look of plain) {
      const search = ["Search parts", "belt"] as [string, string];
      const open = (...more: string[]) =>
        onIssues(
          none,
          {},
          {},
          "Issue part",
          search,
          "Scan part",
          ...more,
        )(at, look);
      const camera = (drawn: Drawn) =>
        drawn.parts.find((p) => p.props.label === "(camera)");
      const scanning = await open();
      const shown = camera(scanning);
      const sheet = scanning.parts.findLast(isSheet);
      assert.ok(shown && sheet);
      assert.equal(has(sheet, shown), look.platform === "ios");
      const after = await open("(close camera)");
      assert.ok(!camera(after));
      assert.ok(
        said(after).some((line) => line.startsWith("Search parts = belt")),
        said(after).join(" | "),
      );
    }
  });
});

describe("a repair job's numbered spares", () => {
  it("are rows of one card, each with its outlined button under it", async () => {
    for (const look of plain) {
      const drawn = await show("repair: five", look);
      const numbers = ["MS-0007", "MS-0011", "DB-0102", "MS-0008"].map((text) =>
        words(drawn, text),
      );
      const card = cardOf(drawn, numbers[0] as Part, look.scheme);
      assert.equal(linesIn(drawn, card), 4);
      const buttons = rowsOf(drawn, "Record removal", "Link repair cost");
      assert.equal(buttons.length, 4);
      for (const [i, one] of buttons.entries()) {
        outlinedButton(one, look.scheme);
        assert.ok(has(card, one));
        const [number, next] = [numbers[i], numbers[i + 1]];
        assert.ok(number && boxOf(drawn, one).y >= boxOf(drawn, number).bottom);
        if (next) assert.ok(boxOf(drawn, one).bottom <= boxOf(drawn, next).y);
      }
    }
  });

  it("say where they stand with an icon and words", async () => {
    for (const look of looks) {
      const { amberText, textSecondary } = humTheme[look.scheme];
      const drawn = await show(
        "repair: a removal not sent yet, and one refused",
        look,
      );
      for (const [text, icon, ink] of [
        ["Pending", "clock", textSecondary],
        ["Could not load serialised spares.", "alert", amberText],
        ["Removed for repair", "archive", textSecondary],
      ] as const) {
        const state = words(drawn, text);
        isStatusLine(drawn, state, look.scheme);
        assert.equal(iconBefore(drawn, state)?.props.name, icon);
        assert.equal(inkOf(state), ink);
      }
    }
  });
});

describe("sending and counting", () => {
  it("keeps the sheet open while a removal is saved, and saves it once", async () => {
    for (const look of plain) {
      let sent = 0;
      const { drawn, screen } = await kept(
        onRepair(
          {
            serialRepair: () => {
              sent++;
              return new Promise(() => {});
            },
          },
          {},
          "Record removal",
        ),
        look,
      );
      const front = inFront(drawn);
      const press = front.find(
        (p) => isPress(p) && labelOf(p) === "Record removal",
      );
      assert.ok(press);
      (press.props.onPress as () => void)();
      (press.props.onPress as () => void)();
      const sheet = (await screen.show()).parts.findLast(isSheet);
      assert.ok(sheet);
      (sheet.props.onRequestClose as () => void)();
      assert.ok((await screen.show()).parts.some(isSheet), "it is still open");
      assert.equal(sent, 1);
    }
  });

  it("does nothing on Cancel while a count is saved, and saves it once", async () => {
    for (const look of plain) {
      let [closed, sent] = [0, 0];
      const drawn = await onCount(
        () => {
          sent++;
          return new Promise(() => {});
        },
        { onClose: () => closed++ },
        ...counted.slice(0, 2),
      )(at, look);
      tap(drawn, "Record count");
      tap(drawn, "Record count");
      tap(drawn, "Cancel");
      const sheet = drawn.parts.findLast(isSheet);
      assert.ok(sheet);
      assert.equal((sheet.props.mayClose as () => boolean)(), false);
      await new Promise(setImmediate);
      assert.deepEqual([closed, sent], [0, 1]);
    }
  });

  it("keeps the sheet open while a transfer is sent, and sends it once", async () => {
    for (const look of plain) {
      let sent = 0;
      const { screen } = await kept(
        onTransfers(
          {
            send: () => {
              sent++;
              return new Promise(() => {});
            },
          },
          {},
          "Transfer stock",
          "Destination bin, Choose…",
          "Main store / A-02",
          ["Quantity", "2"],
          "Dispatch 2 ea",
        ),
        look,
      );
      const sheet = (await screen.show()).parts.findLast(isSheet);
      assert.ok(sheet);
      (sheet.props.onRequestClose as () => void)();
      const after = await screen.show();
      assert.ok(after.parts.some(isSheet), "the sheet is still open");
      assert.equal(sent, 1);
    }
  });

  const cost = {
    original_currency: "CAD",
    receiving_currency: "USD",
    original_value: "36.00",
    rate: null,
    converted_value: null,
  };

  it("keeps a transfer opened from a notification open while it is sent", async () => {
    for (const look of plain) {
      let [closed, sent] = [0, 0];
      const { screen } = await kept(
        onNotice(
          {
            lookup: async () => shipment({ needs_rate: true, cost }),
            transfers: transferClient({
              rate: () => ({ id: "rate" }),
              send: () => {
                sent++;
                return new Promise(() => {});
              },
            }),
          },
          { onClose: () => closed++, session: as("Manager") },
          ["USD per CAD", "0.74"],
          "Record shipment rate",
        ),
        look,
      );
      const sheet = (await screen.show()).parts.findLast(isSheet);
      assert.ok(sheet);
      (sheet.props.onRequestClose as () => void)();
      assert.deepEqual([closed, sent], [0, 1]);
    }
  });

  // An iPhone doesn't open a second sheet while the first is sliding away, so
  // a sheet swapped for another in one go would leave nothing on the screen.
  it("shows a transfer from a notification in the sheet that waited for it", async () => {
    for (const look of plain)
      for (const fails of [false, true]) {
        let answer: (() => void) | undefined;
        const { drawn, screen } = await kept(
          onNotice({
            // Once it was found, its sheet reads it again.
            lookup: async () => {
              if (!answer)
                await new Promise<void>((go) => {
                  answer = go;
                });
              if (fails) throw new Error("not_found");
              return shipment();
            },
          }),
          look,
        );
        const waited = drawn.parts.filter(isSheet);
        assert.ok(said(drawn).includes("Loading transfers…"));
        answer?.();
        const after = await screen.show();
        assert.ok(!said(after).includes("Loading transfers…"));
        assert.deepEqual(
          after.parts.filter(isSheet).map((p) => p.props.nativeID),
          waited.map((p) => p.props.nativeID),
        );
        assert.equal(waited.length, 1);
      }
  });
});
