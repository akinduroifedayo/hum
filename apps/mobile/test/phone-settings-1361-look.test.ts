import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { assetTypeProblemMessages as optionProblems } from "@hum/session";
import { humTheme, phoneSizes } from "@hum/tokens";
import { fieldOrder, wrongChoice } from "../src/asset-types/form.ts";
import { touchTarget } from "../src/shell/layout.ts";
import { type Look, type Part, platforms, styleOf } from "./draw-part.ts";
import {
  button,
  has,
  readable,
  said,
  texts,
  typeName,
} from "./inbox-screen.ts";
import { dimmed, isPress } from "./phone-requests-1358-draw.ts";
import {
  chooseDay,
  NOW,
  seen,
  sent,
  wentTo,
} from "./phone-settings-1361-draw.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How asset types, an agent's page, AI settings and Labour and cost look on a
// phone (#1361, DESIGN.md › Pages and panels › Phones). What they say and do is
// in phone-settings-1361.test.ts.

mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
const { agentShows, aiShows, LABOUR, labour, labourShown, labourShows, luis } =
  await import("./phone-settings-1361-samples.ts");
const { conveyor, drive, menu, typePage, typeShows } = await import(
  "./phone-settings-1361-types.ts"
);
const shows = { ...typeShows, ...agentShows, ...aiShows, ...labourShows };

const looks = [
  { platform: "ios", scheme: "light" },
  { platform: "ios", scheme: "dark" },
  { platform: "android", scheme: "light" },
] as const;
type Show = (look: Look) => Promise<unknown>;
const drawnBy = async (show: Show | undefined, look: Look): Promise<Drawn> => {
  assert.ok(show);
  await show(look);
  assert.ok(seen.drawn);
  return seen.drawn;
};
const screen = (name: string, look: Look) => drawnBy(shows[name], look);
const onEach = (name: string, test: (look: Look) => Promise<void>) => {
  for (const look of looks)
    it(`${name}, ${look.platform} ${look.scheme}`, () => test(look));
};

const inkOf = (part: Part) => part.props.color ?? styleOf(part).color;
/** The fills behind a part, from the nearest out. */
const grounds = (drawn: Drawn, part: Part) =>
  drawn.parts
    .filter((p) => typeof p.type !== "function" && has(p, part))
    .sort((a, b) => b.path.length - a.path.length)
    .map((p) => styleOf(p).backgroundColor)
    .filter((fill) => /^#[0-9A-F]{6}$/i.test(String(fill)));
/** The innermost sheet a part is in, or the page. */
const layerOf = (drawn: Drawn, part: Part) =>
  drawn.parts
    .filter((p) => typeName(p) === "Modal" && has(p, part))
    .map((p) => p.path)
    .sort((one, other) => other.length - one.length)[0] ?? "page";
/** What a pushed page covers is not read, pressed or seen. */
const covered = (drawn: Drawn, part: Part) =>
  drawn.parts.some(
    (p) => p.props.accessibilityElementsHidden === true && has(p, part),
  );
/** The blue or red of a filled button, in light or dark. */
const fills = [
  humTheme.light.ctaPrimaryBg,
  humTheme.dark.ctaPrimaryBg,
  "#D73431",
].map((fill) => fill.toUpperCase());
const filled = (part: Part) =>
  isPress(part) &&
  fills.includes(String(styleOf(part).backgroundColor).toUpperCase());
const line = (drawn: Drawn, words: string) => {
  const found = texts(drawn).find((p) => said(p) === words);
  assert.ok(found, `no ${words} in ${texts(drawn).map(said).join(" | ")}`);
  return found;
};
const isCode = (part: Part) =>
  part.props.mono === true || /mono/i.test(String(part.props.type));

describe("Every settings screen", () => {
  for (const name of Object.keys(shows))
    onEach(name, async (look) => {
      const drawn = await screen(name, look);
      const colors = humTheme[look.scheme ?? "light"];
      const least = touchTarget[look.platform ?? "ios"].size - 0.01;
      const strips = drawn.parts.filter((p) => p.props.horizontal === true);
      const main: Record<string, unknown[]> = {};
      for (const part of drawn.parts) {
        if (covered(drawn, part)) continue;
        const type = typeName(part);
        const style = styleOf(part);
        const { x, width, height } = frame(part.node);

        // Words stay on the phone; a strip of tabs or filters scrolls.
        if (
          type === "HumText" &&
          !/\/(WordWidths|TitleWord)>/.test(part.path) &&
          !strips.some((strip) => has(strip, part))
        )
          assert.ok(
            x >= -0.5 && x + width <= 390.5,
            `${said(part)} runs ${x} to ${x + width}`,
          );

        // A full target, but for the shared bar of a sheet and the round
        // button, whose size is the shared part's own.
        if (
          isPress(part) &&
          part.props.label &&
          part.props.style &&
          part.props.onPress &&
          part.props.role !== "tab" &&
          width + height > 0 &&
          !/\/(SheetBar|Fab)>/.test(part.path) &&
          !/^(Create|Add|Remove|Save|Cancel|Close)$/.test(
            layerOf(drawn, part) === "page" ? "" : String(part.props.label),
          )
        ) {
          const spare = 2 * Number(part.props.hitSlop ?? 0);
          assert.ok(
            width + spare >= least && height + spare >= least,
            `${part.props.label} is ${width + spare} by ${height + spare}`,
          );
        }
        if (filled(part)) {
          const layer = layerOf(drawn, part);
          main[layer] = [...(main[layer] ?? []), part.props.label];
        }

        // Words read at 4.5 and icons at 3 on what they stand on. What can't
        // be pressed now is muted.
        const ink = inkOf(part);
        if (
          ["HumText", "Icon"].includes(type) &&
          typeof ink === "string" &&
          ink !== colors.textMuted
        ) {
          const plate = grounds(drawn, part)[0];
          readable(
            ink,
            plate ? [plate] : [colors.canvas, colors.surface],
            type === "Icon" ? 3 : 4.5,
          );
        }

        // One 1px line and no lift; a card of a page is 16 from the sides.
        for (const shadow of ["boxShadow", "elevation", "shadowOpacity"])
          assert.ok(!style[shadow], `${shadow} on ${part.path}`);
        for (const edge of ["Left", "Top"])
          assert.ok(
            Number(style[`border${edge}Width`] ?? 0) <= 1,
            `a coloured edge on ${part.path}`,
          );
        if (
          style.borderRadius === phoneSizes.card.radius &&
          layerOf(drawn, part) === "page" &&
          width > 0
        ) {
          assert.equal(style.borderWidth, 1, part.path);
          assert.ok(Math.abs(x - phoneSizes.sidePadding) < 0.5, `card at ${x}`);
          assert.ok(
            Math.abs(width - (390 - 2 * phoneSizes.sidePadding)) < 0.5,
            `a card ${width} wide`,
          );
        }

        // The code font is for codes: a site's, an asset's or a key's ending.
        if (type === "HumText" && isCode(part))
          assert.match(said(part), /^(DP02|AST-\d{4}|…?\w{4})$/);
      }
      for (const labels of Object.values(main))
        assert.ok(labels.length <= 1, `${labels} are all filled`);
    });
});

/** What a line says in code letters: all of it, or the words set inside it. */
const codeIn = (part: Part): string[] => {
  if (isCode(part)) return [said(part)];
  return [part.props.children].flat(3).flatMap((child) => {
    const inside = child as Part | null;
    return typeof inside === "object" && inside?.props ? codeIn(inside) : [];
  });
};
describe("Code letters on an agent's page", () => {
  const codes: Record<string, string[]> = {
    Agent: ["DP02", "7Q2m", "x4Tz", "…7Q2m", "…x4Tz"],
    "Agent, no roles and nothing done yet": ["x4Tz", "…x4Tz"],
  };
  for (const [name, inCode] of Object.entries(codes))
    onEach(
      `${name}: its site and each key's ending, no other words`,
      async (look) => {
        const drawn = await screen(name, look);
        assert.deepEqual(texts(drawn).flatMap(codeIn), inCode);
      },
    );
});

describe("A title", () => {
  const titles = {
    "Asset types": "Asset types",
    "AI settings": "AI settings",
    "AI features, for a Manager": "AI settings",
    "Labour and cost": "Labour and cost",
  };
  for (const [name, words] of Object.entries(titles))
    for (const scheme of ["light", "dark"] as const)
      it(`${name}: large, and starts where its cards do, ${scheme}`, async () => {
        const drawn = await screen(name, { platform: "ios", scheme });
        const title = texts(drawn).find(
          (p) => said(p) === words && frame(p.node).height > 30,
        );
        assert.ok(title);
        assert.equal(title.props.accessibilityRole, "header");
        assert.equal(frame(title.node).x, phoneSizes.sidePadding);
      });
});

describe("Revoke and Remove", () => {
  onEach("Revoke is outlined with red words", async (look) => {
    const drawn = await screen("Agent", look);
    const revoke = drawn.parts.find(
      (p) => isPress(p) && /^Revoke/.test(String(p.props.label)),
    );
    assert.ok(revoke);
    const colors = humTheme[look.scheme ?? "light"];
    const style = styleOf(revoke);
    assert.equal(style.borderWidth, 1);
    assert.ok(!filled(revoke));
    const words = texts(drawn).find((p) => has(revoke, p));
    assert.equal(words && inkOf(words), colors.redlineText);
  });
  // DESIGN.md: not red, because nothing is destroyed.
  for (const [name, label] of [
    ["Remove default PM", "Remove default PM"],
    ["Extra field, removed", "Remove field"],
  ] as const)
    onEach(`${name}: its question has the one filled button`, async (look) => {
      const drawn = await screen(name, look);
      const sheets = drawn.parts
        .filter((p) => typeName(p) === "Modal")
        .sort((one, other) => other.path.length - one.path.length);
      const main = drawn.parts.filter(
        (p) => filled(p) && layerOf(drawn, p) === sheets[0]?.path,
      );
      assert.deepEqual(
        main.map((p) => p.props.label),
        [label],
      );
      assert.equal(
        styleOf(main[0]).backgroundColor,
        humTheme[look.scheme ?? "light"].ctaPrimaryBg,
      );
    });
});

/** A choice field sent without choices, from the conveyor's own page. */
const noChoices: Show = async (look) => {
  const page = await typePage(look, conveyor);
  await page.tap("Extra fields, 3", ["Add field", "+ Add field"]);
  await page.tap("Field type, Text", "Choice");
  await page.type("Field name", "Belt colour");
  await page.tap("Add");
  page.sheet();
};
/** The Drive field's saved choices, sent after `change`. */
const savedChoices = (
  change: (page: Awaited<ReturnType<typeof typePage>>) => Promise<unknown>,
): Show =>
  menu(conveyor, {}, drive, "Rename or edit", async (page) => {
    await change(page);
    await page.tap("Save");
  });
const twice = savedChoices((page) => page.type("Choice 2", "Chain"));
const allGone = savedChoices((page) =>
  page.tap("Remove choice 1", "Remove choice 1"),
);
const category = (over: string): Show =>
  labourShown({}, {}, async (page) => {
    await page.tap("Overtime, × 1.5");
    await page.type("Multiplier", over);
    await page.tap("Save");
  });
const pastDay = labourShown({}, {}, async (page) => {
  await page.tap(luis);
  await page.type("Rate per hour", "50");
  await page.tap("Applies from, Wed 9 Dec 2026");
  chooseDay("2026-12-01");
  await page.tap("Save rate");
});

describe("A refused save", () => {
  const wrong: Record<string, [Show | undefined, string]> = {
    "a new type with a name Hum refuses": [
      shows["New asset type, same name"],
      "name",
    ],
    "a field with a taken name": [shows["New extra field, same name"], "name"],
    "a choice without choices": [noChoices, "choices"],
    "an empty default PM": [shows["New default PM, sent empty"], "title"],
    "days that can't be kept": [shows["AI settings, wrong days"], "days"],
    "a rate that is no number": [shows["A person's rate, a wrong one"], "rate"],
    "a rate from a past day": [pastDay, "rate"],
    "a category without a name": [shows["A time category, no name"], "name"],
    "a category with a wrong multiplier": [category("0"), "multiplier"],
  };
  for (const [name, [show, field]] of Object.entries(wrong))
    for (const platform of platforms)
      it(`goes to the first field to fix: ${name}, ${platform}`, async () => {
        const drawn = await drawnBy(show, { platform, scheme: "light" });
        assert.deepEqual(wentTo, [field]);
        assert.ok(
          drawn.parts.some(
            (p) => p.props.ref === `at ${field}` && p.props.error,
          ),
          `${field} doesn't say what is wrong`,
        );
        const posted = sent.filter(({ call }) => !call.startsWith("GET"));
        assert.equal(posted.length, /Hum refuses/.test(name) ? 1 : 0);
      });

  it("goes down the field form in its own order", () => {
    assert.deepEqual(fieldOrder, ["name", "kind", "unit", "choices"]);
  });
  for (const platform of platforms) {
    const look = { platform, scheme: "light" } as const;
    it(`says why on the saved choice it is about, ${platform}`, async () => {
      const drawn = await drawnBy(twice, look);
      const wrong = drawn.parts.filter(
        (p) => typeName(p) === "Field" && p.props.error,
      );
      assert.deepEqual(
        wrong.map((p) => [p.props.label, p.props.error, p.props.ref]),
        [["Choice 2", optionProblems.option_taken, "at choices"]],
      );
      assert.deepEqual(wentTo, ["choices"]);
    });
    it(`says why above Add choice when none is left, ${platform}`, async () => {
      const drawn = await drawnBy(allGone, look);
      const reason = drawn.parts.find((p) => p.props.ref === "at choices");
      assert.ok(reason, "nowhere to go");
      assert.deepEqual(
        texts(drawn)
          .filter((p) => has(reason, p))
          .map(said),
        [optionProblems.too_few_options],
      );
      assert.deepEqual(wentTo, ["choices"]);
    });
  }
  it("names the choice to fix: the first wrong one, else the longest", () => {
    const of = (...labels: string[]) =>
      wrongChoice(labels.map((label) => ({ label })));
    assert.equal(of("Red", " ", "Red"), 1);
    assert.equal(of("Red", "Blue", "red "), 2);
    assert.equal(of("Red", "Red", " "), 1);
    assert.equal(of("x".repeat(201), ""), 0);
    assert.equal(of("Red", "Turquoise", "Blue"), 1);
    assert.equal(of(), -1);
  });
});

describe("The bar at the bottom", () => {
  const bars: Record<string, readonly [string, string]> = {
    "A person's rate": ["Save rate", "Cancel"],
    "A time category": ["Save", "Cancel"],
    "Another cost": ["Save", "Cancel"],
    "Who sees labour money": ["Save", "Cancel"],
    "Time sheets": ["Share CSV", "Cancel"],
  };
  for (const [name, [main, other]] of Object.entries(bars))
    onEach(`${name}: ${main} filled, ${other} under it`, async (look) => {
      const drawn = await screen(name, look);
      const [first, second] = [main, other].map((label) => {
        const found = button(drawn, label);
        assert.match(found.path, /\/PinnedActionBar>/, label);
        return found;
      });
      assert.ok(first && second && filled(first) && !filled(second));
      assert.ok(Math.abs(frame(first.node).height - 56) < 0.01);
      assert.ok(frame(first.node).y < frame(second.node).y);
    });
  onEach("AI settings: Save waits there for a change", async (look) => {
    const save = button(await screen("AI settings", look), "Save");
    assert.match(save.path, /\/PinnedActionBar>/);
    assert.ok(dimmed(save));
  });
  onEach("What a refusal says stands above the button", async (look) => {
    const drawn = await screen("A time category, same name", look);
    const alert = drawn.parts.find(
      (p) => typeName(p) === "Banner" && /\/PinnedActionBar>/.test(p.path),
    );
    assert.ok(alert);
    assert.ok(
      frame(alert.node).y < frame(button(drawn, "Save").node).y,
      "under Save",
    );
  });
});

describe("Quiet and blue", () => {
  onEach("Export and Add category are blue words", async (look) => {
    const drawn = await screen("Labour and cost", look);
    const colors = humTheme[look.scheme ?? "light"];
    for (const label of ["Export time sheets", "Add category"]) {
      const found = button(drawn, label);
      assert.equal(styleOf(found).borderWidth ?? 0, 0, label);
      const words = texts(drawn).find((p) => has(found, p));
      assert.equal(words && inkOf(words), colors.link, label);
    }
  });
  const noRate = labourShown({
    [`GET ${LABOUR}`]: {
      body: labour({
        people: [
          {
            person_id: "p-5",
            name: "Sam Novak",
            guest: false,
            rate: "0.00",
            source: "none",
          },
        ],
      }),
    },
  });
  onEach("A rate nobody set is quiet words", async (look) => {
    const drawn = await drawnBy(noRate, look);
    const colors = humTheme[look.scheme ?? "light"];
    for (const words of ["Not set", "No rate"]) {
      const part = line(drawn, words);
      assert.equal(inkOf(part), colors.textSecondary, words);
      const box = drawn.parts.find(
        (p) =>
          has(p, part) &&
          Number(styleOf(p).borderWidth ?? 0) > 0 &&
          styleOf(p).borderRadius !== phoneSizes.card.radius,
      );
      assert.equal(box, undefined, `${words} in a box`);
    }
  });
  onEach("Nothing points on from a row that opens nothing", async (look) => {
    const drawn = await screen("Labour and cost, reader", look);
    const rows = drawn.parts.filter((p) => typeName(p) === "SheetButton");
    assert.ok(rows.length > 5);
    for (const row of rows)
      if (!row.props.onPress)
        assert.ok(
          !drawn.parts.some(
            (p) => has(row, p) && p.props.name === "chevron-right",
          ),
          String(row.props.label),
        );
  });
  onEach("A note on nothing wrong has no amber mark", async (look) => {
    const colors = humTheme[look.scheme ?? "light"];
    for (const name of [
      "Agent",
      "Agent, its person's access ended",
      "AI settings",
      "Labour and cost",
      "Type",
      "Type, custom, nothing on it yet",
      "Criticality of a type, not scored",
    ]) {
      const drawn = await screen(name, look);
      for (const part of drawn.parts)
        if (typeName(part) === "Icon" && !covered(drawn, part))
          assert.ok(
            ![colors.amber, colors.amberText].includes(String(inkOf(part))),
            name,
          );
    }
  });
});

describe("Asset types at large text", () => {
  onEach("gives its search and each view a full row", async (look) => {
    const drawn = await screen("Asset types", { ...look, fontScale: 2 });
    const views = drawn.parts.filter(
      (part) => isPress(part) && /^(All|Starter|Custom) · /.test(said(part)),
    );
    const search = drawn.parts.find((part) => typeName(part) === "TextInput");
    assert.ok(search);
    assert.equal(views.length, 3);
    for (const part of [...views, search])
      assert.ok(
        frame(part.node).width > 320,
        `${said(part) || "the search"} is ${frame(part.node).width} wide`,
      );
  });
});
