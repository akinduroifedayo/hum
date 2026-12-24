import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humTheme, phoneSizes, phoneType } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { formLook } from "../src/auth/look.ts";
import { choiceLook } from "../src/primitives.ts";
import { rowMark } from "../src/shell/layout.ts";
import { offlineGlyph } from "../src/shell/states-model.ts";
import {
  draw,
  type Look,
  type Part,
  platforms,
  schemes,
  styleOf,
} from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The shared phone parts of #1363, drawn from their shipped source: DESIGN.md
// "Phones", "Pages and panels", "Registers and lists" and "Notices".

const sizes = [1, 1.5, 3.1];

/** Every phone, theme and text size a part is read at. */
const looks: Required<Pick<Look, "platform" | "scheme" | "fontScale">>[] =
  platforms.flatMap((platform) =>
    schemes.flatMap((scheme) =>
      sizes.map((fontScale) => ({ platform, scheme, fontScale })),
    ),
  );

const blocks = "work-orders/blocks.tsx";
const types = "asset-types/ui.tsx";
const auth = "auth/ui.tsx";
const locations = "locations/LocationRow.tsx";
const press = () => {};

const said = (part: Part): string => {
  const read = (el: unknown): string =>
    Array.isArray(el)
      ? el.map(read).join("")
      : typeof el === "string" || typeof el === "number"
        ? String(el)
        : el && typeof el === "object" && "props" in el
          ? read((el as { props: { children?: unknown } }).props.children)
          : "";
  return read(part.props.children);
};
const texts = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "HumText");
const words = (drawn: Drawn, text: string) => {
  const found = texts(drawn).filter((p) => said(p) === text);
  assert.ok(found.length > 0, `no words ${text}`);
  return found.at(-1) as Part;
};
const icons = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "Icon").map((p) => p.props);
const pressable = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "Press");
const tap = (part: Part | undefined) => {
  assert.ok(part);
  (part.props.onPress as () => void)();
};
const hosts = (drawn: Drawn) =>
  drawn.parts.filter((p) => typeof p.type !== "function");

const right = (box: { x: number; width: number }) => box.x + box.width;
const bottom = (box: { y: number; height: number }) => box.y + box.height;

/** At least the phone's touch size, past Yoga's rounding. */
const isTarget = (size: number, platform: string) =>
  assert.ok(size >= (platform === "ios" ? 44 : 48) - 0.01, `${size} high`);

/** No part of the drawing leaves the screen's width. */
const inside = (drawn: Drawn) => {
  for (const part of texts(drawn)) {
    const box = frame(part.node);
    assert.ok(
      box.x >= -0.5 && right(box) <= 390.5,
      `${said(part)} is cut: ${box.x} to ${right(box)}`,
    );
  }
};

/** A state is its icon and word: nothing behind it, no outline, no capitals. */
const plainWords = (drawn: Drawn) => {
  for (const part of hosts(drawn)) {
    const style = styleOf(part);
    assert.equal(style.backgroundColor, undefined);
    assert.equal(style.borderWidth, undefined);
    assert.equal(style.textTransform, undefined);
  }
};

const isCard = (part: Part) => styleOf(part).borderRadius === 18;
const cardOf = (drawn: Drawn) => {
  const card = hosts(drawn).find(isCard);
  assert.ok(card, "no grouped card");
  return card;
};
/** The grouped card: the sheet's colour, a line round it and no shadow. */
const groupedCard = (part: Part, scheme: "light" | "dark") => {
  const style = styleOf(part);
  assert.equal(style.borderRadius, phoneSizes.card.radius);
  assert.equal(style.borderWidth, 1);
  assert.equal(style.borderColor, humTheme[scheme].hairline);
  assert.equal(style.backgroundColor, humTheme[scheme].surface);
  for (const key of Object.keys(style))
    assert.doesNotMatch(key, /shadow|elevation/i);
};

describe("a state", () => {
  it("is an icon and its word in the state's colour, with nothing behind", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = draw(
        blocks,
        "StatusLine",
        {
          icon: "pause-circle",
          label: "On hold",
          color: colors.amberText,
          note: "· Since Monday",
        },
        look,
      );
      const [icon] = icons(drawn);
      assert.equal(icon?.size, 17);
      assert.equal(icon?.color, colors.amberText);
      assert.equal(icon?.strokeWidth, 1.75);
      const line = words(drawn, "On hold · Since Monday");
      const [state, note] = line.props.children as Part[];
      assert.equal(state?.props.color, colors.amberText);
      assert.equal(styleOf(state).fontWeight, "600");
      assert.equal(note?.props.color, colors.textSecondary);
      plainWords(drawn);
      inside(drawn);
    }
  });

  it("is quieter in a list row, and still an icon and a word", () => {
    const drawn = draw(blocks, "StatusLine", {
      icon: "clock",
      label: "Due",
      color: humTheme.light.amberText,
      size: "row",
    });
    assert.equal(icons(drawn)[0]?.size, 14);
    assert.deepEqual(words(drawn, "Due").props.text, phoneType.ios.rowMeta);
  });

  it("gives each asset state its own icon beside its word", () => {
    const icon = {
      in_service: "power",
      out_of_service: "pause-circle",
      in_storage: "cube",
      retired: "archive",
    } as const;
    for (const scheme of schemes)
      for (const [state, name] of Object.entries(icon)) {
        const drawn = draw(
          "assets/AssetStatePill.tsx",
          "AssetStatePill",
          { state },
          {
            scheme,
            extra: { stateIcon: icon, assetStateLabels: { [state]: "Word" } },
          },
        );
        assert.equal(icons(drawn)[0]?.name, name);
        words(drawn, "Word");
        plainWords(drawn);
      }
  });
});

describe("a tag", () => {
  const typesScreen = {
    crit: (level: number) => `Criticality ${level}`,
    notScored: "Not scored",
  };

  it("is quiet words with no pill, at every text size", () => {
    for (const look of looks) {
      const drawn = draw(types, "Tag", { label: "Company-wide" }, look);
      const quiet = humTheme[look.scheme].textSecondary;
      assert.equal(words(drawn, "Company-wide").props.color, quiet);
      plainWords(drawn);
    }
  });

  it("says the criticality in quiet text, and marks one not scored", () => {
    for (const scheme of schemes) {
      const quiet = humTheme[scheme].textSecondary;
      const extra = { typesScreen };
      const scored = draw(types, "CritChip", { level: 1 }, { scheme, extra });
      assert.equal(words(scored, "Criticality 1").props.color, quiet);
      assert.equal(icons(scored).length, 0);
      const not = draw(types, "CritChip", { level: null }, { scheme, extra });
      assert.equal(words(not, "Not scored").props.color, quiet);
      const [icon] = icons(not);
      assert.equal(icon?.name, "not-scored");
      assert.equal(icon?.size, 14);
      assert.equal(icon?.color, quiet);
      plainWords(not);
    }
  });
});

describe("a grouped card", () => {
  const rows = ["one", "two", "three"].map((key) =>
    h("View", { key, style: { height: 50 } }),
  );

  it("has radius 18, a line round it and between its rows, and no shadow", () => {
    for (const { platform, scheme } of looks) {
      const drawn = draw(
        blocks,
        "Panel",
        { children: rows },
        { platform, scheme },
      );
      groupedCard(cardOf(drawn), scheme);
      const lines = hosts(drawn).filter((p) => styleOf(p).height === 1);
      assert.equal(lines.length, rows.length - 1);
      for (const line of lines)
        assert.equal(styleOf(line).backgroundColor, humTheme[scheme].hairline);
    }
  });

  it("has its section's name above as a heading, and its help below", () => {
    for (const look of looks) {
      const drawn = draw(
        types,
        "Section",
        {
          title: "Readings",
          count: 3,
          foot: "Kept for a year.",
          children: rows,
        },
        { ...look, more: [types] },
      );
      const title = words(drawn, "Readings · 3");
      const foot = words(drawn, "Kept for a year.");
      const card = frame(cardOf(drawn).node);
      assert.equal(title.props.accessibilityRole, "header");
      assert.ok(bottom(frame(title.node)) <= card.y + 0.5);
      assert.ok(frame(foot.node).y >= bottom(card) - 0.5);
      inside(drawn);
    }
  });
});

describe("a list row", () => {
  const name = "Hydraulic press with a guard at the infeed conveyor";
  const row = (props: Record<string, unknown>, look: Look) =>
    draw(
      blocks,
      "ListRow",
      {
        title: name,
        under: "AST-0042 · Line 2",
        figure: "24 Dec",
        label: `${name}, AST-0042`,
        state: h("HumText", { type: "body", children: "Overdue" }),
        ...props,
      },
      look,
    );

  it("keeps the name to one line beside its figure, which is never cut", () => {
    for (const platform of platforms) {
      const drawn = row({ onPress: press }, { platform });
      const title = frame(words(drawn, name).node);
      const figure = words(drawn, "24 Dec");
      const short = row({ title: "Pump", onPress: press }, { platform });
      assert.equal(title.height, frame(words(short, "Pump").node).height);
      assert.equal(figure.props.lines, undefined);
      // As wide as its words: the name gives way, and takes what is left.
      const { width } = frame(figure.node);
      assert.ok(width > 40 && width < 60, `${width} wide`);
      assert.ok(right(title) <= frame(figure.node).x);
      const under = frame(words(drawn, "AST-0042 · Line 2").node);
      assert.ok(under.y >= bottom(title));
      assert.ok(right(under) <= frame(words(drawn, "Overdue").node).x);
      inside(drawn);
    }
  });

  it("lets a request's title take two lines", () => {
    const drawn = row({ titleLines: 2, onPress: press }, {});
    assert.deepEqual(words(drawn, name).props.lines, {
      normal: 2,
      large: "wrap",
    });
  });

  it("stacks at large text: the name wraps and nothing is cut", () => {
    for (const platform of platforms)
      for (const fontScale of [1.5, 3.1]) {
        const drawn = row({ onPress: press }, { platform, fontScale });
        const order = [name, "24 Dec", "AST-0042 · Line 2", "Overdue"].map(
          (text) => frame(words(drawn, text).node),
        );
        assert.ok((order[0]?.height ?? 0) > 22 * fontScale, "the name wraps");
        for (const [i, box] of order.entries())
          if (i > 0) assert.ok(box.y >= bottom(order[i - 1] ?? box) - 0.5);
        inside(drawn);
      }
  });

  it("puts a machine or a person in a 40 square, in line with the words", () => {
    const mark = h("View", { style: { width: rowMark, height: rowMark } });
    for (const platform of platforms) {
      const plain = row({ under: undefined, state: undefined }, { platform });
      const drawn = row(
        { leading: mark, under: undefined, state: undefined },
        { platform },
      );
      const box = hosts(drawn).find((p) => styleOf(p).width === 40);
      assert.ok(box);
      assert.equal(frame(box.node).height, 40);
      assert.ok(right(frame(box.node)) < frame(words(drawn, name).node).x);
      assert.ok(frame(drawn.root).height > frame(plain.root).height);
    }
  });

  it("is a whole target with one spoken name, and points on only on iPhone", () => {
    for (const platform of platforms) {
      const drawn = row(
        {
          onPress: press,
          hint: "Opens the asset",
          under: undefined,
          state: undefined,
        },
        { platform },
      );
      const [target, ...others] = pressable(drawn);
      assert.equal(others.length, 0);
      assert.equal(target?.props.label, `${name}, AST-0042`);
      assert.equal(target?.props.hint, "Opens the asset");
      isTarget(frame((target as Part).node).height, platform);
      assert.deepEqual(
        icons(drawn).map((icon) => icon.name),
        platform === "ios" ? ["chevron-right"] : [],
      );
    }
  });

  it("reads as one line of text, with no arrow, when it opens nothing", () => {
    const drawn = row({}, {});
    assert.equal(pressable(drawn).length, 0);
    assert.equal(icons(drawn).length, 0);
    const read = hosts(drawn).filter((p) => p.props.accessible);
    assert.equal(read.length, 1);
    assert.equal(read[0]?.props.accessibilityRole, "text");
    assert.equal(read[0]?.props.accessibilityLabel, `${name}, AST-0042`);
  });

  it("shows a late figure in its colour and strong", () => {
    const late = humTheme.light.redlineText;
    const drawn = row({ figureColor: late }, {});
    assert.equal(words(drawn, "24 Dec").props.color, late);
    assert.equal(styleOf(words(drawn, "24 Dec")).fontWeight, "600");
  });
});

describe("a machine's picture", () => {
  const picture = (slot: "row" | "header", look: Look) =>
    draw(
      "assets/picture.tsx",
      "AssetPicture",
      {
        assetId: "a",
        name: "Press",
        mainPhoto: null,
        type: { drawing: null },
        slot,
      },
      {
        ...look,
        extra: {
          t: (key: string) => key,
          usePhotoSources: () => ({ square: null, original: null }),
          TypeIconSvg: ({ size }: { size: number }) =>
            h("View", { style: { width: size, height: size } }),
        },
      },
    );

  it("is a 40 square in a row, its type icon on the row itself", () => {
    for (const { platform, scheme } of looks) {
      const drawn = picture("row", { platform, scheme });
      const box = frame(drawn.parts.at(-1)?.node as Part["node"]);
      assert.deepEqual([box.width, box.height], [rowMark, rowMark]);
      plainWords(drawn);
    }
  });

  it("keeps its outlined 72 square at the head of a record", () => {
    const drawn = picture("header", {});
    const box = frame(drawn.parts.at(-1)?.node as Part["node"]);
    assert.deepEqual([box.width, box.height], [72, 72]);
    const tile = hosts(drawn).find((p) => styleOf(p).borderWidth === 1);
    assert.equal(styleOf(tile).borderRadius, 16);
  });
});

describe("a state in a list row that explains itself", () => {
  const reason = { reasonHint: "Says why" };
  const pill = { label: "Not ready", tone: "amber", reason: "No permit" };

  it("keeps the full touch height without growing the row", () => {
    for (const platform of platforms)
      for (const fontScale of sizes) {
        const drawn = draw(
          locations,
          "RowPill",
          { pill, onPress: press },
          { platform, fontScale, extra: { locations: reason } },
        );
        const target = pressable(drawn)[0] as Part;
        const { height } = frame(target.node);
        const reach = height + 2 * (target.props.hitSlop as number);
        isTarget(reach, platform);
        assert.equal(target.props.label, "Not ready. No permit");
        plainWords(drawn);
      }
  });

  it("is quiet words with no icon when it is not a warning", () => {
    const drawn = draw(
      locations,
      "RowPill",
      { pill: { label: "Archived", tone: "slate" } },
      { more: [types], extra: { locations: reason } },
    );
    assert.equal(icons(drawn).length, 0);
    assert.equal(
      words(drawn, "Archived").props.color,
      humTheme.light.textSecondary,
    );
  });
});

describe("a notice", () => {
  const note = (props: Record<string, unknown>, look: Look) =>
    draw(
      auth,
      "Note",
      {
        tone: "amber",
        icon: "alert",
        title: "This phone is out of date",
        body: "Update Hum to keep sending changes.",
        ...props,
      },
      look,
    );

  it("is a grouped card with no tint: the tone is the icon's and title's", () => {
    for (const look of looks) {
      const drawn = note({}, look);
      const colors = humTheme[look.scheme];
      groupedCard(cardOf(drawn), look.scheme);
      const title = words(drawn, "This phone is out of date");
      assert.equal(title.props.color, colors.amberText);
      assert.deepEqual(title.props.text, phoneType[look.platform].rowTitle);
      assert.equal(icons(drawn)[0]?.color, colors.amberText);
      assert.equal(
        words(drawn, "Update Hum to keep sending changes.").props.color,
        colors.textSecondary,
      );
      inside(drawn);
    }
  });

  it("is read out once, as one, when it appears", () => {
    const drawn = note({ chip: "Queued 3" }, {});
    const group = hosts(drawn).filter((p) => p.props.accessible);
    assert.equal(group.length, 1);
    assert.equal(group[0]?.props.accessibilityLiveRegion, "polite");
    const read = new Set(group[0]?.kids);
    for (const text of [
      "Queued 3",
      "This phone is out of date",
      "Update Hum to keep sending changes.",
    ])
      assert.ok(read.has(words(drawn, text).node), text);
    assert.equal(styleOf(words(drawn, "Queued 3")).backgroundColor, undefined);
  });

  it("closes from a full touch target clear of the words", () => {
    for (const look of looks) {
      const drawn = note({ close: { label: "Dismiss", onPress: press } }, look);
      const close = pressable(drawn)[0] as Part;
      assert.equal(close.props.label, "Dismiss");
      const box = frame(close.node);
      const reach = box.height + 2 * (close.props.hitSlop as number);
      isTarget(reach, look.platform);
      const title = frame(words(drawn, "This phone is out of date").node);
      assert.ok(
        right(title) <= box.x + 0.5 || title.y >= bottom(box) - 0.5,
        `the title runs under the close button at ${look.fontScale}`,
      );
    }
  });

  it("puts a banner's action beside the words, and under them at large text", () => {
    for (const look of looks) {
      const drawn = draw(
        "sites/ui.tsx",
        "Banner",
        {
          icon: "no-connection",
          lead: "No connection",
          body: "Changes are kept on this phone.",
          action: { label: "Try again", onPress: press },
        },
        {
          ...look,
          extra: { offlineGlyph, useFormLook: () => formLook(false) },
          more: ["auth/ui.tsx"],
        },
      );
      groupedCard(cardOf(drawn), look.scheme);
      const action = pressable(drawn)[0] as Part;
      const box = frame(action.node);
      isTarget(box.height, look.platform);
      const body = frame(words(drawn, "Changes are kept on this phone.").node);
      if (look.fontScale === 1) assert.ok(box.x >= right(body) - 0.5);
      else assert.ok(box.y >= bottom(body) - 0.5);
      inside(drawn);
    }
  });
});

describe("empty, no results and loading", () => {
  it("draws an empty view as words and today's action, with no scene", () => {
    for (const look of looks) {
      const drawn = draw(
        "shell/parts.tsx",
        "EmptyState",
        {
          title: "No routes yet",
          body: "A route is a set of stops.",
          action: { label: "New route", onPress: press },
        },
        { ...look, extra: { SvgXml: "SvgXml" } },
      );
      groupedCard(cardOf(drawn), look.scheme);
      assert.equal(
        words(drawn, "No routes yet").props.accessibilityRole,
        "header",
      );
      assert.equal(icons(drawn).length, 0);
      assert.ok(!drawn.parts.some((p) => p.type === "SvgXml"));
      const [action, ...others] = drawn.parts.filter(
        (p) => typeof p.type === "function" && p.props.label === "New route",
      );
      assert.equal(others.length, 0);
      assert.equal(action?.props.tone, "secondary");
      inside(drawn);
    }
  });

  it("offers one way back when nothing matches", () => {
    let reset = 0;
    const drawn = draw(
      types,
      "SearchEmpty",
      {
        title: "Nothing matches",
        body: "Try fewer words.",
        reset: { label: "Clear search", onPress: () => reset++ },
      },
      { more: [types] },
    );
    assert.ok(!hosts(drawn).some(isCard), "no card");
    words(drawn, "Nothing matches");
    const [button, ...others] = pressable(drawn);
    assert.equal(others.length, 0);
    tap(button);
    assert.equal(reset, 1);
  });

  it("loads as rows in the same card, read out once as busy", () => {
    for (const { platform, scheme } of looks) {
      const drawn = draw(
        types,
        "SkeletonRows",
        { rows: 4, label: "Loading assets" },
        { platform, scheme, more: [types] },
      );
      groupedCard(cardOf(drawn), scheme);
      const read = hosts(drawn).filter((p) => p.props.accessible);
      assert.equal(read.length, 1);
      assert.equal(read[0]?.props.accessibilityLabel, "Loading assets");
      assert.deepEqual(read[0]?.props.accessibilityState, { busy: true });
      const marks = hosts(drawn).filter((p) => styleOf(p).width === rowMark);
      assert.equal(marks.length, 4);
    }
  });
});

describe("a choice of two or three views", () => {
  const choices = [
    { value: "open", label: "Open", count: 12 },
    { value: "ready", label: "Not ready", count: 3 },
    { value: "history", label: "History" },
  ];
  const views = (look: Look, props: Record<string, unknown> = {}) => {
    const picked: string[] = [];
    const drawn = draw(
      types,
      "Segments",
      {
        choices,
        value: "ready",
        label: "Work orders",
        onChange: (value: string) => picked.push(value),
        ...props,
      },
      { more: [types], ...look },
    );
    return { drawn, picked };
  };
  const groupOf = (drawn: Drawn) =>
    hosts(drawn).find((p) => p.props.accessibilityLabel === "Work orders");

  it("is one segmented control on iPhone and separate chips on Android", () => {
    for (const scheme of schemes) {
      const ios = views({ platform: "ios", scheme }).drawn;
      assert.equal(groupOf(ios)?.props.accessibilityRole, "tablist");
      assert.ok(styleOf(groupOf(ios)).backgroundColor, "one track");
      assert.deepEqual(
        pressable(ios).map((p) => [p.props.label, p.props.role, p.props.state]),
        [
          ["Open, 12", "tab", { selected: false }],
          ["Not ready, 3", "tab", { selected: true }],
          ["History", "tab", { selected: false }],
        ],
      );
      const android = views({ platform: "android", scheme }).drawn;
      assert.equal(groupOf(android)?.props.accessibilityRole, "radiogroup");
      assert.equal(styleOf(groupOf(android)).backgroundColor, undefined);
      assert.deepEqual(
        pressable(android).map((p) => [
          p.props.label,
          p.props.role,
          p.props.state,
        ]),
        [
          ["Open, 12", "radio", { checked: false }],
          ["Not ready, 3", "radio", { checked: true }],
          ["History", "radio", { checked: false }],
        ],
      );
    }
  });

  it("stays the tabs of a list on both phones where it is one", () => {
    const { drawn } = views({ platform: "android" }, { tablist: true });
    assert.equal(groupOf(drawn)?.props.accessibilityRole, "tablist");
  });

  it("keeps its touch size, picks a view and never cuts a word", () => {
    for (const look of looks) {
      const { drawn, picked } = views(look);
      // On iPhone the track round them, 3 above and below, is the target.
      for (const target of pressable(drawn))
        isTarget(
          frame(target.node).height + (look.platform === "ios" ? 6 : 0),
          look.platform,
        );
      for (const target of pressable(drawn)) {
        const box = frame(target.node);
        assert.ok(box.x >= 0 && right(box) <= 390.5);
        for (const word of texts(drawn).filter((p) =>
          target.kids.includes(p.node),
        ))
          assert.ok(
            frame(word.node).x >= box.x &&
              right(frame(word.node)) <= right(box),
          );
      }
      tap(pressable(drawn)[2]);
      assert.deepEqual(picked, ["history"]);
    }
  });
});

describe("a filter chip", () => {
  it("in use has a 2px blue outline on the focus tint, at the same size", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const chip = (chosen: boolean) =>
        draw(
          "audit/ui.tsx",
          "Chip",
          { label: "Schedules", chosen, onPress: press },
          look,
        );
      const [off, on] = [chip(false), chip(true)].map((drawn) => ({
        style: styleOf(
          hosts(drawn).find((p) => styleOf(p).borderWidth !== undefined),
        ),
        box: frame(drawn.parts.at(-1)?.node as Part["node"]),
        target: pressable(drawn)[0] as Part,
      }));
      assert.ok(off && on);
      assert.equal(off.style.borderRadius, 12);
      assert.equal(off.style.borderWidth, 1);
      assert.equal(off.style.borderColor, colors.controlLine);
      assert.equal(on.style.borderWidth, 2);
      assert.equal(on.style.borderColor, colors.link);
      assert.equal(on.style.backgroundColor, colors.focusBg);
      assert.deepEqual(on.target.props.state, { selected: true });
      assert.deepEqual(off.target.props.state, { selected: false });
      isTarget(off.box.height, look.platform);
      if (look.fontScale === 1) assert.equal(off.box.height, on.box.height);
    }
  });
});

describe("the parts' colours", () => {
  it("keep words at 4.5:1 and outlines at 3:1 in both themes", () => {
    for (const scheme of schemes) {
      const c = humTheme[scheme];
      const chosen = choiceLook(c, true, { x: 16, y: 8 });
      const rest = choiceLook(c, false, { x: 16, y: 8 });
      const text: [string, string, string][] = [
        ["a chosen view", c.link, chosen.backgroundColor],
        ["its count", c.textSecondary, chosen.backgroundColor],
        ...(
          [
            "amberText",
            "clearText",
            "redlineText",
            "link",
            "textPrimary",
            "textSecondary",
          ] as const
        ).flatMap((ink): [string, string, string][] => [
          [ink, c[ink], c.surface],
          [`${ink} on a held row`, c[ink], c.surfaceElevated],
        ]),
      ];
      const lines: [string, string, string][] = [
        ["a chip at rest", rest.borderColor, c.canvas],
        ["a chip at rest inside", rest.borderColor, rest.backgroundColor],
        ["a chip in use", chosen.borderColor, c.canvas],
        ["a chip in use inside", chosen.borderColor, chosen.backgroundColor],
        ["the no-connection mark", c[offlineGlyph(scheme)], c.surface],
      ];
      for (const [least, pairs] of [
        [4.5, text],
        [3, lines],
      ] as const)
        for (const [what, ink, ground] of pairs) {
          const ratio = contrastRatio(ink, ground);
          assert.ok(ratio >= least, `${scheme}, ${what}: ${ratio.toFixed(2)}`);
        }
    }
  });
});
