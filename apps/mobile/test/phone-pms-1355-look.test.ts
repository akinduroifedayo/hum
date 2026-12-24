import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { pmDraftReviewCopy, pmDueView } from "@hum/session";
import { humTheme } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { barShowsTitle } from "../src/shell/layout.ts";
import {
  type Look,
  type Part,
  platforms,
  schemes,
  styleOf,
} from "./draw-part.ts";
import { at, saidBy } from "./phone-pms-1355-draw.ts";
import {
  entries,
  lateDetail,
  page,
  shows,
  wholes,
} from "./phone-pms-1355-samples.ts";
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
  it("doesn't say late on a paused PM, or before the server has said so", () => {
    for (const drawn of [late("pausedOpen")(at), shows.pageOpen(at)])
      assert.ok(!texts(drawn).some((p) => saidBy(p).startsWith("Late")));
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

describe("the PM list", () => {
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
  it("marks an AI value with the icon and a word, with no plate", () => {
    for (const look of plain) {
      const drawn = shows.draftAi(at, look);
      const mark = words(drawn, "AI");
      assert.equal(iconBeside(drawn, "AI").props.name, "sparkles");
      assert.deepEqual(plates(drawn, mark, look.scheme), []);
    }
  });

  it("puts Reject draft first, outlined, then Approve and save PM", () => {
    for (const look of plain) {
      const drawn = wholes.draft(at, look);
      const foot = drawn.parts
        .filter((p) => p.type === "Press")
        .slice(-2)
        .map((p) => p.props.label);
      assert.deepEqual(foot, [
        pmDraftReviewCopy.reject,
        pmDraftReviewCopy.approve,
      ]);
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
