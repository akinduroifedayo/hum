import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import {
  type Look,
  type Part,
  platforms,
  schemes,
  styleOf,
} from "./draw-part.ts";
import { asked, box, job, phone } from "./phone-ask-1362-draw.ts";
import { QUESTION, shows } from "./phone-ask-1362-samples.ts";
import { holds, isPress, saidBy } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How Ask Hum looks on phones (#1362, DESIGN.md, Ask Hum, Phones): the button,
// the strip and the sheet, at the phones' text sizes and in both themes.

type Case = Required<Pick<Look, "platform" | "scheme" | "fontScale">>;
const looks: Case[] = platforms.flatMap((platform) =>
  schemes.flatMap((scheme) =>
    [1, 1.5, 3.1].map((fontScale) => ({ platform, scheme, fontScale })),
  ),
);
const plain = looks.filter((look) => look.fontScale === 1);

const open = async (state: string, look: Case): Promise<Drawn> => {
  const show = shows[state];
  assert.ok(show, `no state ${state}`);
  return (await show(look)).draw();
};

const has = (outer: Part, inner: Part) => holds(outer.path, inner.path);
const hosts = (drawn: Drawn) =>
  drawn.parts.filter((p) => typeof p.type !== "function");
const texts = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "HumText" && saidBy(p).trim());
const icons = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "Icon");
const presses = (drawn: Drawn) =>
  drawn.parts.filter((p) => isPress(p) && p.props.style);
const around = (drawn: Drawn, part: Part) =>
  hosts(drawn)
    .filter((p) => has(p, part))
    .sort((a, b) => b.path.length - a.path.length);
const inkOf = (part: Part) =>
  (part.props.color ?? styleOf(part).color) as string;
const nameOf = (part: Part) =>
  String(part.props.label ?? part.props.accessibilityLabel);
const sizeOf = (part: Part) => {
  const { fontSize, lineHeight, fontWeight } = part.props.text as {
    fontSize: number;
    lineHeight: number;
    fontWeight: string;
  };
  return `${fontSize}/${lineHeight} ${fontWeight}`;
};
const bottom = (part: Part) => {
  const { y, height } = frame(part.node);
  return y + height;
};

/** Equal but for what laying out on whole pixels rounds off. */
const near = (actual: number, expected: number, what?: string) =>
  assert.ok(
    Math.abs(actual - expected) < 0.7,
    `${what ?? "a place"}: ${actual}, not ${expected}`,
  );
const under = (lower: Part, upper: Part, gap = 0) =>
  near(
    Math.min(frame(lower.node).y - bottom(upper), gap),
    gap,
    `${saidBy(lower) || nameOf(lower)} under the part above`,
  );

const said = (drawn: Drawn, words: string) => {
  const part = texts(drawn).find((p) => saidBy(p) === words);
  assert.ok(part, `it says ${words}: ${texts(drawn).map(saidBy).join(" | ")}`);
  return part;
};
const pressed = (drawn: Drawn, label: string | RegExp) => {
  const part = presses(drawn).find((p) =>
    typeof label === "string" ? nameOf(p) === label : label.test(nameOf(p)),
  );
  assert.ok(part, `there is a button ${label}`);
  return part;
};
const sheetOf = (drawn: Drawn) => {
  const part = hosts(drawn).find((p) =>
    String(p.props.testID).startsWith("sheet"),
  );
  assert.ok(part, "the sheet is open");
  return part;
};
/** The 1px lines that aren't a box's own outline. */
const linesIn = (drawn: Drawn, colors: { hairline: string }) =>
  hosts(drawn).filter((p) => {
    const { height, backgroundColor } = styleOf(p);
    return height === 1 && backgroundColor === colors.hairline;
  });
const filled = (drawn: Drawn, scheme: Case["scheme"]) =>
  presses(drawn)
    .filter((p) => styleOf(p).backgroundColor === humTheme[scheme].ctaPrimaryBg)
    .map(nameOf);

describe("every state of Ask Hum, at every size and in both themes", () => {
  for (const state of Object.keys(shows)) {
    it(`${state}: no words cut at the side, and every action is a full target`, async () => {
      for (const look of looks) {
        const drawn = await open(state, look);
        for (const part of texts(drawn)) {
          const { x, width } = frame(part.node);
          assert.ok(
            x >= -0.5 && x + width <= 390.5,
            `${saidBy(part)} runs ${x} to ${x + width} at ${JSON.stringify(look)}`,
          );
        }
        const least = look.platform === "ios" ? 44 : 48;
        for (const part of presses(drawn)) {
          const { width, height } = frame(part.node);
          const spare = 2 * Number(part.props.hitSlop ?? 0);
          assert.ok(
            height + spare >= least - 0.01 && width + spare >= least - 0.01,
            `${nameOf(part)} is ${width} by ${height} on ${look.platform}`,
          );
        }
      }
    });

    it(`${state}: words read at 4.5, icons at 3, 1px lines, no shadow, nothing faded`, async () => {
      for (const look of plain) {
        const colors = humTheme[look.scheme];
        const drawn = await open(state, look);
        for (const part of [...texts(drawn), ...icons(drawn)]) {
          const plate = around(drawn, part).find(
            (p) => typeof styleOf(p).backgroundColor === "string",
          );
          const ground = String(
            plate ? styleOf(plate).backgroundColor : colors.canvas,
          );
          const got = contrastRatio(inkOf(part), ground);
          assert.ok(
            got >= (part.type === "Icon" ? 3 : 4.5),
            `${part.props.name ?? saidBy(part)}: ${inkOf(part)} on ${ground} is ${got.toFixed(2)} in ${look.scheme}`,
          );
        }
        for (const part of hosts(drawn)) {
          const style = styleOf(part);
          for (const side of ["", "Top", "Bottom", "Left", "Right"]) {
            const line = style[`border${side}Width`];
            assert.ok(!line || line === 1, `a line of ${line} on ${part.path}`);
          }
          for (const shadow of ["boxShadow", "elevation", "shadowOpacity"])
            assert.ok(!style[shadow], `${shadow} on ${part.path}`);
          assert.ok((style.opacity ?? 1) === 1, `${part.path} is faded`);
        }
      }
    });
  }

  it("fills Send question when it can send, and nothing else ever", async () => {
    for (const look of plain)
      for (const state of Object.keys(shows))
        assert.deepEqual(
          filled(await open(state, look), look.scheme),
          state === "words typed" ? ["Send question"] : [],
          state,
        );
  });
});

describe("the sheet of Ask Hum", () => {
  it("is one plain surface, part way until something was asked", async () => {
    for (const look of plain) {
      const { surface } = humTheme[look.scheme];
      const empty = sheetOf(await open("nothing asked, on an asset", look));
      const talk = sheetOf(await open("one answer, four jobs", look));
      assert.deepEqual(
        [empty, talk].map((p) => [p.props.testID, styleOf(p).backgroundColor]),
        [
          ["sheet", surface],
          ["sheet, full", surface],
        ],
      );
    }
  });

  it("has its name in 17/22 over the subject in 14/20, with a line beneath", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const drawn = await open("one answer, four jobs", look);
      const title = texts(drawn).find(
        (p) => p.props.accessibilityRole === "header",
      );
      assert.ok(title && saidBy(title) === "Ask Hum");
      const subject = texts(drawn)[texts(drawn).indexOf(title) + 1];
      assert.ok(subject);
      assert.equal(saidBy(subject), "Line 3");
      assert.deepEqual(
        [sizeOf(title), sizeOf(subject), inkOf(subject)],
        ["17/22 600", "14/20 400", colors.textSecondary],
      );
      assert.deepEqual(subject.props.lines, { normal: 2, large: "wrap" });
      const header = around(drawn, title).find(
        (p) => styleOf(p).borderBottomWidth,
      );
      assert.ok(header);
      assert.equal(styleOf(header).borderBottomWidth, 1);
      assert.equal(styleOf(header).borderBottomColor, colors.hairline);
    }
  });

  it("gives its name a line of its own at large text", async () => {
    for (const platform of platforms)
      for (const fontScale of [1.5, 3.1]) {
        const drawn = await open("one answer, four jobs", {
          platform,
          fontScale,
          scheme: "light",
        });
        const title = texts(drawn).find(
          (p) => p.props.accessibilityRole === "header",
        );
        assert.ok(title);
        for (const name of ["New conversation", "Close"])
          assert.ok(
            frame(pressed(drawn, name).node).y >= bottom(title),
            `${name} stands under the name`,
          );
      }
  });

  it("keeps the last words clear of the question box", async () => {
    for (const look of looks) {
      const drawn = await open("nine jobs, all shown", look);
      const bar = hosts(drawn).find((p) => styleOf(p).borderTopWidth === 1);
      assert.ok(bar, "there is a bar");
      const colors = humTheme[look.scheme];
      assert.equal(styleOf(bar).backgroundColor, colors.surface);
      assert.equal(styleOf(bar).borderTopColor, colors.hairline);
    }
  });
});

describe("a question and its answer", () => {
  it("stand 16 apart: the question in its block, the answer in no box", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const drawn = await open("one answer, four jobs", look);
      const question = said(drawn, QUESTION);
      const block = around(drawn, question)[0];
      assert.ok(block);
      const style = styleOf(block);
      assert.deepEqual(
        [
          style.backgroundColor,
          style.borderRadius,
          style.maxWidth,
          style.paddingHorizontal,
          style.paddingVertical,
        ],
        [colors.focusBg, 12, "85%", 12, 8],
      );
      const at = frame(block.node);
      near(at.x + at.width, 390 - 16, "its right edge");
      const answer = texts(drawn).find((p) => /^4 matching/.test(saidBy(p)));
      assert.ok(answer, texts(drawn).map(saidBy).join(" | "));
      assert.deepEqual(
        [sizeOf(question), sizeOf(answer)],
        ["16/22 400", "16/22 400"],
      );
      near(frame(answer.node).y - bottom(block), 16, "the gap");
      for (const p of around(drawn, answer)) {
        const { borderWidth, borderRadius, backgroundColor } = styleOf(p);
        assert.ok(!borderWidth && !borderRadius, `a box at ${p.path}`);
        assert.ok(
          backgroundColor === undefined || backgroundColor === colors.surface,
          `a fill at ${p.path}`,
        );
      }
    }
  });

  it("stand 24 under the one before", async () => {
    for (const look of plain) {
      const drawn = await open("two questions, both suggestions used", look);
      const blocks = hosts(drawn).filter((p) => styleOf(p).maxWidth === "85%");
      assert.equal(blocks.length, 2);
      // The turns stand straight in the conversation, whose gap is between them.
      const [first, second] = blocks.map((p) => around(drawn, p)[1]);
      assert.ok(first && second);
      assert.equal(first.path, second.path);
      assert.equal(styleOf(first).gap, 24);
    }
  });

  it("list work orders with a line above, between and below, and no box", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const drawn = await open("one answer, four jobs", look);
      const rows = presses(drawn).filter((p) => /seal on feed/.test(nameOf(p)));
      assert.equal(rows.length, 4);
      const edges = linesIn(drawn, colors).map((p) => frame(p.node));
      assert.deepEqual(
        edges.map(({ x, width }) => [x, width]),
        Array.from({ length: 5 }, () => [16, 390 - 32]),
      );
      rows.forEach((row, i) => {
        const { x, y, width } = frame(row.node);
        assert.deepEqual([x, width], [0, 390], "a pressed row fills the width");
        near(y, Number(edges[i]?.y) + 1, "a row's top");
        near(bottom(row), Number(edges[i + 1]?.y), "a row's bottom");
        const { borderWidth, borderRadius, backgroundColor } = styleOf(row);
        assert.deepEqual(
          [borderWidth, borderRadius, backgroundColor],
          [undefined, undefined, undefined],
        );
        assert.ok(
          icons(drawn).some(
            (p) => has(row, p) && p.props.name === "chevron-right",
          ),
          "a chevron ends it",
        );
      });
    }
  });

  it("show a work order's title, then its quiet ID and facts", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const drawn = await open("one answer, four jobs", look);
      const title = said(drawn, "Replace the seal on feed pump 1");
      const facts = texts(drawn).find((p) => /^WO-0101 · \S/.test(saidBy(p)));
      assert.ok(facts, "the ID opens the line of facts");
      // Words within words lay out as one line, so the ID is read from there.
      const id = {
        ...facts,
        props: (
          [facts.props.children].flat() as { props?: Part["props"] }[]
        ).find((el) => el?.props)?.props,
      } as Part;
      assert.equal(saidBy(id), "WO-0101");
      assert.deepEqual(
        [title, id, facts].map((p) => [sizeOf(p), inkOf(p)]),
        [
          ["16/21 600", colors.textPrimary],
          ["13/18 400", colors.textSecondary],
          ["14/18 400", colors.textSecondary],
        ],
      );
      assert.equal(id.props.mono, true);
      under(facts, title);
      for (const part of [title, id, facts])
        assert.equal(part.props.lines, undefined, "it wraps in full");
    }
  });

  it("wrap a long title inside its row", async () => {
    for (const look of looks) {
      const on = phone(look);
      const long = `${"Replace the mechanical seal and flush line ".repeat(4)}`;
      on.server.answers[QUESTION] = {
        kind: "jobs",
        levels: null,
        before: null,
        orders: [job(1, { title: long.trim() })],
      };
      const drawn = await asked(on, QUESTION);
      const row = pressed(drawn, /flush line/);
      const title = said(drawn, long.trim());
      assert.ok(frame(title.node).height > 22 * look.fontScale);
      assert.ok(bottom(title) <= bottom(row));
    }
  });

  it("say under its row that a work order is on its way", async () => {
    for (const look of plain)
      for (const [state, words] of [
        [
          "a job on its way to this phone",
          "Getting this job. It opens when it arrives.",
        ],
        ["a job that hasn't come", undefined],
      ] as const) {
        const drawn = await open(state, look);
        const row = presses(drawn).find((p) =>
          texts(drawn).some(
            (q) =>
              has(p, q) &&
              (words
                ? saidBy(q) === words
                : /phone/.test(saidBy(q)) && !/feed pump/.test(saidBy(q))),
          ),
        );
        assert.ok(row, `${state}: ${texts(drawn).map(saidBy).join(" | ")}`);
        const lines = texts(drawn).filter(
          (p) =>
            has(row, p) && around(drawn, p).every((q) => q.type !== "HumText"),
        );
        assert.equal(lines.length, 3);
        const [, facts, note] = lines as [Part, Part, Part];
        under(note, facts);
        assert.equal(sizeOf(note), "14/18 400");
      }
  });

  it("hold a draft in an outline, 16 inside", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const drawn = await open("a draft", look);
      const title = said(drawn, "Check the seal after one week");
      const group = around(drawn, title)[0];
      assert.ok(group);
      const style = styleOf(group);
      assert.deepEqual(
        [
          style.borderWidth,
          style.borderColor,
          style.borderRadius,
          style.padding,
          style.backgroundColor,
        ],
        [1, colors.hairline, 12, 16, undefined],
      );
      assert.equal(sizeOf(title), "16/22 600");
      const review = pressed(drawn, "Review draft");
      const reject = pressed(drawn, "Reject draft");
      assert.ok(has(group, review) && has(group, reject));
      const button = styleOf(review);
      assert.deepEqual(
        [frame(review.node).height, button.borderRadius, button.borderWidth],
        [48, 12, 1],
      );
      assert.equal(button.borderColor, colors.hairlineStrong);
      assert.equal(styleOf(reject).borderWidth, undefined, "words alone");
      under(review, title, 8);
      under(reject, review, 8);
    }
  });
});

describe("the suggested questions", () => {
  it("are rows before the first question, between lines", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const drawn = await open("nothing asked, on a job, may plan", look);
      assert.equal(linesIn(drawn, colors).length, 4);
      const welcome = said(drawn, "What do you need to know?");
      assert.equal(sizeOf(welcome), "18/24 600");
      const help = texts(drawn).at(-1);
      assert.ok(help);
      assert.deepEqual(
        [sizeOf(help), inkOf(help)],
        ["14/18 400", colors.textSecondary],
      );
      assert.equal(
        icons(drawn).filter((p) => p.props.name === "chevron-right").length,
        3,
      );
    }
  });

  it("are outlined buttons after an answer, not pills", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const drawn = await open("one answer, four jobs", look);
      const chip = pressed(drawn, "Show P1 jobs for this asset");
      const { borderRadius, borderWidth, borderColor } = styleOf(chip);
      assert.deepEqual(
        [frame(chip.node).height, borderRadius, borderWidth, borderColor],
        [48, 12, 1, colors.hairlineStrong],
      );
    }
  });
});

describe("the question box", () => {
  const boxOf = (drawn: Drawn) => {
    const input = hosts(drawn).find((p) => p.props.testID === "input");
    assert.ok(input);
    const outline = around(drawn, input).find((p) => styleOf(p).borderWidth);
    assert.ok(outline);
    return { input, outline };
  };

  it("has a field's outline and today's height", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const { input, outline } = boxOf(
        await open("nothing asked, on an asset", look),
      );
      const { borderColor, borderRadius, backgroundColor } = styleOf(outline);
      assert.deepEqual(
        [borderColor, borderRadius, backgroundColor],
        [colors.controlLine, 12, colors.surface],
      );
      assert.ok(contrastRatio(colors.controlLine, colors.surface) >= 3);
      assert.equal(
        frame(outline.node).height,
        look.platform === "ios" ? 54 : 58,
      );
      const { fontSize, maxHeight } = styleOf(input);
      assert.deepEqual([fontSize, maxHeight], [16, 120]);
    }
  });

  it("takes the focus colour all round, and nothing moves", async () => {
    for (const look of plain) {
      const on = phone(look);
      const before = boxOf(await asked(on));
      box(on.draw()).onFocus();
      const after = boxOf(on.draw());
      const { borderColor, borderWidth } = styleOf(after.outline);
      assert.deepEqual(
        [borderColor, borderWidth],
        [humTheme[look.scheme].focus, 2],
      );
      assert.deepEqual(frame(after.outline.node), frame(before.outline.node));
      assert.deepEqual(frame(after.input.node), frame(before.input.node));
    }
  });

  it("has a quiet Send question until it can send", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const send = async (state: string) => {
        const drawn = await open(state, look);
        const button = pressed(drawn, "Send question");
        const icon = icons(drawn).find((p) => has(button, p));
        assert.ok(icon);
        return [styleOf(button).backgroundColor, inkOf(icon)];
      };
      const quiet = [colors.surfaceElevated, colors.textSecondary];
      assert.deepEqual(await send("nothing asked, on an asset"), quiet);
      assert.deepEqual(await send("checking, first time"), quiet);
      assert.deepEqual(await send("words typed"), [
        colors.ctaPrimaryBg,
        colors.ctaPrimaryFg,
      ]);
    }
  });
});

describe("the strip under the header", () => {
  it("is tinted with blue words, and plain once it has ended", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const strip = async (state: string) => {
        const drawn = await open(state, look);
        const part = presses(drawn).find((p) => nameOf(p) !== "Ask Hum");
        assert.ok(part);
        const words = texts(drawn).find((p) => has(part, p));
        assert.ok(words);
        return [
          styleOf(part).backgroundColor,
          styleOf(part).borderRadius,
          inkOf(words),
          ...icons(drawn)
            .filter((p) => has(part, p))
            .map((p) => p.props.name),
        ];
      };
      assert.deepEqual(await strip("minimized"), [
        colors.focusBg,
        12,
        colors.link,
        "ask",
      ]);
      assert.deepEqual(await strip("minimized, then ended"), [
        colors.surfaceElevated,
        12,
        colors.textPrimary,
        "ask",
        "close",
      ]);
    }
  });
});
