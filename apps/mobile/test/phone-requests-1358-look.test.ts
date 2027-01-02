import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
import {
  at,
  dimmed,
  heard,
  holds,
  isPress,
  saidBy,
  scrolls,
  tap,
  typeIn,
} from "./phone-requests-1358-draw.ts";
import {
  badText,
  inbox,
  kept,
  list,
  mine,
  myRequests,
  NOW,
  orders,
  own,
  ownList,
  phone,
  record,
  request,
  sheet,
  shows,
  suggested,
  suggestion,
  tooMany,
} from "./phone-requests-1358-samples.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How the request screens look on phones (#1358, DESIGN.md, Phones): what each
// part is drawn as, at the phones' text sizes and in both themes.

type Laid = { nativeEvent: { layout: { height: number } } };
type Case = Required<Pick<Look, "platform" | "scheme" | "fontScale">>;
const looks: Case[] = platforms.flatMap((platform) =>
  schemes.flatMap((scheme) =>
    [1, 1.5, 3.1].map((fontScale) => ({ platform, scheme, fontScale })),
  ),
);
const plain = looks.filter((look) => look.fontScale === 1);

const has = (outer: Part, inner: Part) => holds(outer.path, inner.path);
/** What is on screen: not a list behind its record, nor words being measured. */
const onScreen = (drawn: Drawn) => {
  const unseen = drawn.parts.filter((p) => {
    const { opacity, display } = styleOf(p);
    return opacity === 0 || display === "none";
  });
  return drawn.parts.filter(
    (p) => !unseen.some((outer) => outer === p || has(outer, p)),
  );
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
/** The button that says `label`. */
const button = (drawn: Drawn, label: string) => {
  const found = onScreen(drawn).find(
    (p) =>
      isPress(p) &&
      (p.props.label ?? p.props.accessibilityLabel) === label &&
      p.props.style,
  );
  assert.ok(found, `no button ${label} in ${heard(drawn).join(" | ")}`);
  return found;
};
/** The one coloured fill, which a screen's main action has. */
const filled = (drawn: Drawn, scheme: "light" | "dark") =>
  onScreen(drawn).filter(
    (p) =>
      isPress(p) &&
      styleOf(p).backgroundColor === humTheme[scheme].ctaPrimaryBg,
  );
const outlined = (part: Part, scheme: "light" | "dark") => {
  const { surface } = humTheme[scheme];
  const { backgroundColor, borderColor, borderWidth } = styleOf(part);
  assert.equal(backgroundColor, surface);
  assert.equal(borderWidth, 1);
  assert.ok(
    contrastRatio(borderColor, surface) >= 3,
    `${borderColor} on ${surface}`,
  );
};
/** The shared outlined button: its fill is the bar's, its line the button's. */
const outlinedButton = (part: Part, scheme: "light" | "dark") => {
  const { surface, controlLine } = humTheme[scheme];
  const { backgroundColor, borderColor, borderWidth } = styleOf(part);
  assert.deepEqual(
    [backgroundColor, borderColor, borderWidth],
    [surface, controlLine, 1],
    `${part.props.label} is outlined`,
  );
};
const labelInk = (drawn: Drawn, label: string) => {
  const press = button(drawn, label);
  const text = texts(drawn).find((p) => has(press, p));
  assert.ok(text, `${label} is written on its button`);
  return inkOf(text);
};
/** The solid bar at the foot: the part with a line above it. */
const barOf = (drawn: Drawn) =>
  drawn.parts.find((p) => styleOf(p).borderTopWidth === 1);

describe("every request screen, at every size and in both themes", () => {
  for (const [name, show] of Object.entries(shows)) {
    it(`${name}: no words cut at the side, and every action is a full target`, async () => {
      for (const look of looks) {
        const drawn = await show(at, look);
        for (const part of texts(drawn)) {
          const box = frame(part.node);
          assert.ok(
            box.x >= -0.5 && box.x + box.width <= 390.5,
            `${saidBy(part)} runs ${box.x} to ${box.x + box.width} at ${JSON.stringify(look)}`,
          );
        }
        const least = look.platform === "ios" ? 44 : 48;
        // A segment's target is the whole control it is part of.
        for (const part of onScreen(drawn))
          if (isPress(part) && part.props.style && part.props.role !== "tab") {
            const box = frame(part.node);
            const spare = 2 * Number(part.props.hitSlop ?? 0);
            const [width, height] = [box.width + spare, box.height + spare];
            assert.ok(
              height >= least - 0.01 && width >= least - 0.01,
              `${part.props.label} is ${width} by ${height} on ${look.platform}`,
            );
          }
      }
    });

    it(`${name}: words read at 4.5 and icons at 3 on what they stand on`, async () => {
      for (const look of plain) {
        const colors = humTheme[look.scheme];
        const drawn = await show(at, look);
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
            const least = part.type === "Icon" ? 3 : 4.5;
            assert.ok(
              got >= least,
              `${part.props.name ?? saidBy(part)}: ${ink} on ${ground} is ${got.toFixed(2)} in ${look.scheme}`,
            );
          }
        }
      }
    });

    it(`${name}: one filled button at most, 1px lines, no shadow`, async () => {
      for (const look of plain) {
        const drawn = await show(at, look);
        const main = filled(drawn, look.scheme);
        assert.ok(
          main.length <= 1,
          `${main.map((p) => p.props.label).join(" and ")} are both filled`,
        );
        for (const part of drawn.parts) {
          const style = styleOf(part);
          // Only what is chosen has a line of 2, and a radio's or tick box's own.
          const chosen =
            style.borderColor === humTheme[look.scheme].link ||
            drawn.parts.some(
              (p) =>
                (p.props.role === "radio" || p.props.role === "checkbox") &&
                has(p, part),
            );
          assert.ok(
            (style.borderWidth ?? 0) <= (chosen ? 2 : 1),
            `${part.props.label} has a line of ${style.borderWidth}`,
          );
          for (const shadow of ["boxShadow", "elevation", "shadowOpacity"])
            assert.ok(!style[shadow], `${shadow} on ${part.path}`);
        }
      }
    });
  }
});

/** The buttons a list's rows are, from the top. */
const rowsOf = (drawn: Drawn, among: readonly string[]) =>
  onScreen(drawn)
    .filter((p) => p.type === "Press")
    .filter((p) => among.some((text) => String(p.props.label).includes(text)))
    .sort((a, b) => frame(a.node).y - frame(b.node).y);
const photos = [1, 2].map((n) => ({
  id: `b0000000-0000-4000-8000-00000000000${n}`,
  verified_at: "2026-12-04T08:00:00.000Z",
}));
const long =
  "Grinding noise from the drive end of the motor that starts about a minute after the line does and gets louder when loaded.";

const row = (over: Parameters<typeof request>[1] = {}) => ({
  request: request(1, over),
  queued: null,
});

/** The coloured words of a row: not its title, and not its quiet lines. */
const coloured = (drawn: Drawn, row: Part, scheme: "light" | "dark") => {
  const { textPrimary, textSecondary } = humTheme[scheme];
  return texts(drawn)
    .filter((p) => has(row, p))
    .filter((p) => ![undefined, textPrimary, textSecondary].includes(inkOf(p)))
    .map(saidBy);
};
/** A state is its icon and words, on the ground its row or card has. */
const isStatusLine = (drawn: Drawn, state: Part, scheme: "light" | "dark") => {
  const { canvas, surface, focusBg } = humTheme[scheme];
  const box = frame(state.node);
  const icon = icons(drawn).find((p) => {
    const at = frame(p.node);
    return (
      at.x + at.width <= box.x + 0.5 &&
      at.x + at.width > box.x - 12 &&
      at.y + at.height / 2 > box.y &&
      at.y + at.height / 2 < box.y + box.height
    );
  });
  assert.ok(icon, `an icon stands before ${saidBy(state)}`);
  assert.equal(inkOf(icon), inkOf(state));
  for (const p of around(drawn, state)) {
    const { backgroundColor: fill } = styleOf(p);
    assert.ok(
      [undefined, "transparent", canvas, surface, focusBg].includes(fill),
      `${saidBy(state)} has a plate of ${fill}`,
    );
  }
};

describe("the requests to decide", () => {
  const titles = [
    "Grinding noise from the drive end",
    "The hall door does not close.",
    "Belt slips at start.",
    "Guard is loose.",
  ];

  it("stand in one card, 16 from the sides, a line between them", () => {
    for (const look of plain) {
      const drawn = list(at, look);
      const rows = rowsOf(drawn, titles);
      assert.equal(rows.length, 4);
      const card = around(drawn, rows[0] as Part).find(
        (p) => styleOf(p).borderWidth === 1,
      );
      assert.ok(card);
      assert.ok(rows.every((row) => has(card, row)));
      assert.equal(
        styleOf(card).backgroundColor,
        humTheme[look.scheme].surface,
      );
      const lines = drawn.parts.filter(
        (p) => has(card, p) && styleOf(p).height === 1,
      );
      assert.equal(lines.length, 3);
    }
  });

  it("wrap the request's words to two lines, and to all of them at large text", () => {
    for (const look of plain) {
      const drawn = list(at, look, [row({ description: long })]);
      assert.deepEqual(words(drawn, long).props.lines, {
        normal: 2,
        large: "wrap",
      });
    }
  });

  it("have one coloured word a row: Hum's urgency, or where a decision stands", () => {
    for (const look of plain) {
      const drawn = list(at, look);
      const said = rowsOf(drawn, titles).map((row) =>
        coloured(drawn, row, look.scheme),
      );
      assert.ok(said[0]?.[0]?.startsWith("AI · High"));
      assert.deepEqual(
        said.map((line) => line.length),
        [1, 0, 1, 1],
      );
      isStatusLine(drawn, words(drawn, "Queued"), look.scheme);
    }
  });
});

describe("a request, for whoever decides", () => {
  const three = [
    "Approve into work order",
    "Merge into a work order",
    "Reject",
  ];
  const open = (look: Look, steps: ((drawn: Drawn) => void)[] = []) =>
    record(at, look, { requests: suggested(), steps });

  it("keeps the three decisions in a solid bar with a 1px line above it", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = open(look);
      const bar = barOf(drawn);
      assert.ok(bar, "there is a bar");
      const { backgroundColor, borderTopColor } = styleOf(bar);
      assert.equal(backgroundColor, colors.surface);
      assert.equal(borderTopColor, colors.hairline);
      assert.deepEqual(
        [frame(bar.node).x, frame(bar.node).width],
        [0, 390],
        "from side to side",
      );
      assert.deepEqual(
        drawn.parts
          .filter((p) => p.type === "Press" && has(bar, p))
          .map((p) => p.props.label),
        three,
      );
    }
  });

  it("never lets the bar cover the end of the page", () => {
    for (const name of [
      "a request",
      "approving it",
      "merging it",
      "rejecting it",
    ])
      for (const look of looks) {
        const drawn = shows[name]?.(at, look) as Drawn;
        const bar = barOf(drawn);
        assert.ok(bar);
        const last = Math.max(
          ...texts(drawn)
            .filter((p) => !has(bar, p))
            .map((p) => frame(p.node).y + frame(p.node).height),
        );
        assert.ok(
          last <= frame(bar.node).y,
          `${name}: words end at ${last}, the bar starts at ${frame(bar.node).y}`,
        );
      }
  });

  it("fills Approve into work order, and outlines Merge and Reject, Reject in red words", () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const drawn = open(look);
      assert.deepEqual(
        filled(drawn, look.scheme).map((p) => p.props.label),
        ["Approve into work order"],
      );
      for (const label of three.slice(1))
        outlinedButton(button(drawn, label), look.scheme);
      assert.equal(
        labelInk(drawn, "Merge into a work order"),
        colors.textPrimary,
      );
      assert.equal(labelInk(drawn, "Reject"), colors.redlineText);
    }
  });

  it("fills the way on in Approve and Merge, and never Reject request", () => {
    for (const look of plain)
      for (const [step, main] of [
        ["Approve into work order", ["Approve and create work order"]],
        ["Merge into a work order", ["Merge into WO-1042"]],
        ["Reject", []],
      ] as const) {
        const drawn = open(look, [(on) => tap(on, step)]);
        assert.deepEqual(
          filled(drawn, look.scheme).map((p) => p.props.label),
          main,
        );
        // Cancel goes back to the three.
        const back = open(look, [
          (on) => tap(on, step),
          (on) => tap(on, "Cancel"),
        ]);
        for (const label of three) button(back, label);
      }
    const reject = open({}, [(on) => tap(on, "Reject")]);
    outlinedButton(button(reject, "Reject request"), "light");
    assert.equal(
      labelInk(reject, "Reject request"),
      humTheme.light.redlineText,
    );
  });

  const fieldsTop = (drawn: Drawn, label: string) => {
    const field = words(drawn, label);
    const block = around(drawn, field).find((p) => p.props.onLayout);
    assert.ok(block);
    return frame(block.node).y;
  };
  it("goes to the fields it opened, and back to them when one is missing", () => {
    for (const [step, first, send] of [
      ["Approve into work order", "Title", "Approve and create work order"],
      ["Reject", "Reason the requester sees", "Reject request"],
    ] as const) {
      const before = scrolls.length;
      const steps = [(on: Drawn) => tap(on, step)];
      const drawn = record(at, {}, { requests: inbox([row()]), steps });
      assert.equal(scrolls.length, before + 1, `${step} goes to its fields`);
      const top = fieldsTop(drawn, first);
      assert.equal(scrolls.at(-1)?.y, Math.max(0, top - 16));
      assert.equal(scrolls.at(-1)?.animated, true);
      record(
        at,
        {},
        {
          requests: inbox([row()]),
          steps: [...steps, (on) => tap(on, send)],
        },
      );
      assert.equal(scrolls.length, before + 3, `${send} goes back to them`);
    }
  });

  // The page's end keeps clear of the docked bar. Over the keyboard the bar is
  // in the layout instead, so the content ends sooner, and the phone pulls the
  // page back to its new end before the page itself gives way.
  for (const [step, first] of [
    ["Approve into work order", "Title"],
    ["Reject", "Reason the requester sees"],
  ] as const)
    it(`${step}: what is typed in shows above the bar with the keyboard up`, () => {
      for (const platform of platforms) {
        // What the bars, and then the keyboard, leave of an iPhone 17's page.
        const room = { away: 734, up: 374 };
        let shows = room.away;
        let keyboard = false;
        let typing = false;
        let offset = 0;
        let height = 0;
        let content = 0;
        const Scroll = ({
          ref,
          contentContainerStyle,
          onLayout,
          children,
          ...props
        }: Record<string, unknown>) => {
          (ref as { current: unknown }).current = {
            scrollTo: (to: { y: number }) => {
              offset = Math.max(0, Math.min(to.y, content - height));
            },
          };
          return h("View", {
            ...props,
            testID: "page",
            style: { height: shows },
            onLayout: (e: Laid) => {
              height = e.nativeEvent.layout.height;
              (onLayout as (event: unknown) => void)(e);
            },
            children: h("View", {
              testID: "content",
              style: [contentContainerStyle, { flexShrink: 0 }],
              onLayout: (e: Laid) => {
                content = e.nativeEvent.layout.height;
                offset = Math.max(0, Math.min(offset, content - height));
              },
              children,
            }),
          });
        };
        const TextInput = ({ ref, style }: Record<string, unknown>) => {
          (ref as { current: unknown }).current = { isFocused: () => typing };
          return h("View", {
            style,
            testID: "input",
            children: h("View", { style: { height: 22 } }),
          });
        };
        const show = at(
          "RequestsSection.tsx",
          "RequestSheet",
          { platform },
          { ScrollView: Scroll, TextInput, useKeyboardShown: () => keyboard },
        );
        // Longer than the page, as with photos: its fields are at the end.
        const requests = inbox([row({ description: long.repeat(6) })]);
        const props = {
          row: requests.data.rows[0],
          requests,
          now: NOW,
          onChanged: () => {},
          onDone: () => {},
          onOpenOrder: () => {},
        };
        /** The field, from the top of what shows of the page. */
        const field = () => {
          const { parts } = show(props);
          const part = (id: string) => {
            const found = parts.find((p) => p.props.testID === id);
            assert.ok(found, id);
            return frame(found.node);
          };
          const box = part("input");
          const top = box.y - part("content").y - offset;
          return { top, bottom: top + box.height };
        };
        const where = `${first} on ${platform}`;
        tap(show(props), step);
        field();
        typing = true;
        keyboard = true;
        shows = room.up;
        const { top, bottom } = field();
        assert.ok(
          top >= 0 && bottom <= room.up,
          `${where}: ${top} to ${bottom} of ${room.up}`,
        );
        // The keyboard goes: the page stays where the person has it.
        offset = 7;
        shows = room.away;
        field();
        keyboard = false;
        field();
        // Nor does a notice that takes room above the page move it.
        shows = room.away - 40;
        field();
        assert.equal(offset, 7, where);
        // Nor does typing in another field, such as one of Hum's proposal.
        typing = false;
        shows = room.away;
        field();
        keyboard = true;
        shows = room.up;
        field();
        assert.equal(offset, 7, where);
      }
    });

  it("outlines the quick reasons at 3 to 1, and they fill the field, which stays editable", () => {
    for (const look of plain) {
      const drawn = open(look, [(on) => tap(on, "Reject")]);
      for (const reason of [
        "Already fixed",
        "Not maintenance work",
        "Not enough detail to act on",
      ])
        outlined(button(drawn, reason), look.scheme);
    }
    const filledIn = open({}, [
      (on) => tap(on, "Reject"),
      (on) => tap(on, "Already fixed"),
      (on) =>
        typeIn(on, "Reason the requester sees", "Already fixed on Tuesday."),
    ]);
    assert.ok(
      heard(filledIn).includes(
        "Reason the requester sees = Already fixed on Tuesday.",
      ),
    );
  });

  it("stands 16 from the sides, its words whole, its photos and machine in cards with a line", () => {
    for (const look of plain) {
      const drawn = record(at, look, {
        requests: suggested({
          data: {
            rows: [row({ description: long, photos })],
            toDecide: 1,
          },
        }),
      });
      const title = words(drawn, long);
      assert.equal(title.props.lines, undefined, "the title is never cut");
      const photoCard = button(
        drawn,
        "Request photo · 1 / 2. View full screen",
      );
      const machine = around(drawn, words(drawn, "AST-0307")).find(
        (p) => styleOf(p).borderWidth,
      );
      assert.ok(machine);
      for (const part of [title, photoCard, machine]) {
        const { x, width } = frame(part.node);
        assert.deepEqual([x, width], [16, 358]);
      }
      for (const card of [photoCard, machine]) {
        const { borderWidth, borderColor } = styleOf(card);
        assert.deepEqual(
          [borderWidth, borderColor],
          [1, humTheme[look.scheme].hairline],
        );
      }
    }
  });

  it("keeps its photos in the order they were sent, on the page and in full", () => {
    const pages = (drawn: Drawn) =>
      onScreen(drawn)
        .filter((p) => typeof p.type === "function" && p.type.name === "Image")
        .map((p) => String((p.props.source as { uri: string })?.uri))
        .filter((uri) => photos.some(({ id }) => uri.endsWith(id)))
        .map((uri) => photos.findIndex(({ id }) => uri.endsWith(id)) + 1);
    const requests = suggested({
      data: { rows: [row({ photos })], toDecide: 1 },
    });
    const look = plain[0] as Case;
    const full = (on: Drawn) =>
      tap(on, "Request photo · 1 / 2. View full screen");
    const next = (on: Drawn) => tap(on, "Next photo");
    assert.deepEqual(pages(record(at, look, { requests })), [1]);
    assert.deepEqual(
      pages(record(at, look, { requests, steps: [full] })),
      [1, 1],
    );
    assert.deepEqual(
      pages(record(at, look, { requests, steps: [full, next] })),
      [2, 2],
    );
  });

  it("shows a decision that waits as an icon and words, with no bar", () => {
    for (const look of plain) {
      const drawn = shows["a decision waiting to be sent"]?.(at, look) as Drawn;
      isStatusLine(drawn, words(drawn, "Saved on device"), look.scheme);
      assert.ok(!barOf(drawn), "no bar");
      assert.equal(filled(drawn, look.scheme).length, 0);
    }
  });

  it("shows whether another request goes along, in a box that ticks", () => {
    const steps = [(on: Drawn) => tap(on, "Merge into a work order")];
    const label = (drawn: Drawn) =>
      drawn.parts.find((p) => p.props.role === "checkbox") as Part;
    for (const look of plain) {
      const off = open(look, steps);
      const box = off.parts.find(
        (p) => has(label(off), p) && styleOf(p).borderWidth === 2,
      );
      assert.ok(box);
      const { surface } = humTheme[look.scheme];
      assert.ok(contrastRatio(styleOf(box).borderColor, surface) >= 3);
      assert.ok(!icons(off).some((p) => has(label(off), p)));
      const on = open(look, [
        ...steps,
        (drawn) => tap(drawn, String(label(drawn).props.label)),
      ]);
      assert.deepEqual(label(on).props.state, { checked: true });
      assert.ok(icons(on).some((p) => has(label(on), p)));
    }
  });
});

describe("what a decision on a request sends", () => {
  const sent = (
    steps: ((drawn: Drawn) => void)[],
    over: Parameters<typeof suggested>[0] = {},
  ) => {
    const calls: [string, Record<string, unknown>][] = [];
    let done = 0;
    record(
      at,
      {},
      {
        requests: suggested({
          decide: (id, decision) => calls.push([id, { ...decision }]),
          ...over,
        }),
        steps,
        onDone: () => done++,
      },
    );
    assert.equal(done, calls.length, "it leaves the request once it is sent");
    return calls;
  };
  const asked = request(1).id;
  const hums = suggestion(1).id;
  const step = (label: string) => (on: Drawn) => tap(on, label);
  const approve = "Approve into work order";
  const merge = "Merge into a work order";
  const reject = "Reject";
  const create = "Approve and create work order";

  it("approves with a title, and with nothing while the title is empty", () => {
    const title = (text: string) => (on: Drawn) => typeIn(on, "Title", text);
    assert.deepEqual(sent([step(approve), title(" "), step(create)]), []);
    const [[id, decision] = []] = sent([
      step(approve),
      title("Check the drive end"),
      step(create),
    ]);
    assert.equal(id, asked);
    assert.match(String(decision?.work_order_id), /^[0-9a-f-]{36}$/);
    assert.deepEqual(
      { ...decision, work_order_id: "new" },
      {
        kind: "approve",
        work_order_id: "new",
        title: "Check the drive end",
        work_type: "corrective",
        urgency: "high",
        suggestion_id: hums,
      },
    );
  });

  it("merges the request alone, and the other one along only when it is ticked", () => {
    const tick = (on: Drawn) => {
      const box = on.parts.find((p) => p.props.role === "checkbox");
      assert.ok(box);
      tap(on, String(box.props.label));
    };
    const alone = {
      kind: "merge",
      work_order_id: orders[0]?.id,
      suggestion_id: hums,
    };
    assert.deepEqual(sent([step(merge), step("Merge into WO-1042")]), [
      [asked, alone],
    ]);
    const both = (on: Drawn) => {
      const main = filled(on, "light").map((p) => String(p.props.label));
      assert.equal(main.length, 1);
      tap(on, main[0] as string);
    };
    assert.deepEqual(sent([step(merge), tick, both]), [
      [asked, { ...alone, related_request_id: request(2).id }],
    ]);
    assert.deepEqual(sent([step(merge), tick, tick, both]), [[asked, alone]]);
  });

  it("rejects with the reason, and with nothing while there is none", () => {
    assert.deepEqual(sent([step(reject), step("Reject request")]), []);
    assert.deepEqual(
      sent([step(reject), step("Already fixed"), step("Reject request")]),
      [
        [
          asked,
          { kind: "reject", reason: "Already fixed", suggestion_id: hums },
        ],
      ],
    );
  });

  it("names no suggestion where Hum made none", () => {
    assert.deepEqual(
      sent([step(reject), step("Already fixed"), step("Reject request")], {
        suggestions: {},
      }),
      [[asked, { kind: "reject", reason: "Already fixed" }]],
    );
  });
});

describe("a request in the shell", () => {
  const shell = readFileSync(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  );

  it("has no tabs or add button, so its own bar is the only one", () => {
    assert.match(
      shell,
      /const inboxRequest =\s*inboxDetail &&\s*!inboxFetching &&/,
    );
    assert.match(shell, /const ownInboxBar = inboxRequest \|\| !!stopPage;/);
    assert.match(
      shell,
      /\{purchaseTyping \|\| ownInboxBar \? null : ios \? \(/,
    );
  });

  it("scrolls itself between the back bar and its own, above the keyboard", () => {
    const from = shell.indexOf(") : ownInboxBar ? (");
    const page = shell.slice(from, shell.indexOf("        ) : (\n", from));
    assert.match(
      page,
      /<InboxBar[\s\S]*?<KeyboardRoom key=\{inboxId\}>\{inboxTab\}<\/KeyboardRoom>/,
    );
    assert.doesNotMatch(page, /<(Sheet)?ScrollView/);
  });

  it("tells the shell how high its bar is, so messages stand above it", () => {
    const heights: number[] = [];
    const page = record(
      at,
      {},
      {
        requests: suggested(),
        extra: {
          PinnedBarScope: (p: {
            onBarHeight?: (height: number) => void;
            children: (clearance: number | null) => unknown;
          }) => {
            p.onBarHeight?.(172);
            return p.children(null);
          },
          useContext: (context: string) =>
            context === "bar"
              ? (height: number) => heights.push(height)
              : () => {},
        },
      },
    );
    assert.ok(texts(page).length > 0);
    assert.deepEqual([...new Set(heights)], [172]);
    assert.match(
      shell,
      /<BarInPlaceOfTabs\.Provider value=\{setRequestBar\}>\s*<KeyboardRoom key=\{inboxId\}>\{inboxTab\}/,
    );
    assert.match(
      shell,
      /const noticesBottom = ownInboxBar\s*\? \(requestBar \|\| bottomInset\) \+/,
    );
    assert.match(
      shell,
      /styles\.messages,\s*\{ bottom: rootHidden \? [^:]+ : noticesBottom \}/,
    );
    assert.match(
      shell,
      /if \(!ios\) onExportNoticeBottom\?\.\(noticesBottom\);/,
    );
  });
});

describe("my requests, for the person who asked", () => {
  const own4 = [
    "Grinding noise from the drive end",
    "The hall door does not close.",
    "Belt slips at start.",
    "Guard is loose.",
  ];

  it("wrap the request's words to two lines, and to all of them at large text", () => {
    for (const look of plain) {
      const drawn = myRequests(
        at,
        look,
        mine([request(1, { description: long })]),
      );
      assert.deepEqual(words(drawn, long).props.lines, {
        normal: 2,
        large: "wrap",
      });
    }
  });

  it("say where each stands as an icon and a word, and Rejected isn't red", () => {
    for (const look of plain) {
      const { redlineText, textSecondary } = humTheme[look.scheme];
      const drawn = myRequests(at, look, mine(ownList));
      for (const state of ["Sent", "Approved", "Merged", "Rejected"]) {
        const found = words(drawn, state);
        isStatusLine(drawn, found, look.scheme);
        assert.notEqual(inkOf(found), redlineText);
      }
      assert.equal(inkOf(words(drawn, "Rejected")), textSecondary);
    }
  });

  it("have one coloured word a row, and it is what the person must see to", () => {
    for (const look of plain) {
      const { store } = phone({
        sync: { [ownList[0]?.id as string]: "queued" },
      });
      const drawn = myRequests(at, look, mine(ownList, { store }));
      const said = rowsOf(drawn, own4).map((line) =>
        coloured(drawn, line, look.scheme),
      );
      assert.equal(said.length, 4);
      for (const line of said) assert.ok(line.length <= 1, line.join(" and "));
      assert.ok(
        said.some((line) => line[0] === "Queued"),
        "what waits to be sent keeps its colour",
      );
    }
  });

  it("show the record's words whole, where it stands, and no dated history", () => {
    for (const look of plain) {
      const drawn = own(at, look, { description: long, state: "approved" });
      assert.equal(words(drawn, long).props.lines, undefined);
      isStatusLine(drawn, words(drawn, "Approved"), look.scheme);
      assert.ok(
        !texts(drawn).some((p) => /\d\d:\d\d|\bDec\b/.test(saidBy(p))),
        "no date or time",
      );
    }
  });

  const sentBack = {
    words: { refused: [badText()] },
    photos: {
      refused: [tooMany(1), tooMany(2)],
      media: [kept(1), kept(2)],
      sentPhotos: 4,
    },
    both: {
      refused: [badText(), tooMany(2), tooMany(3)],
      media: [kept(2), kept(3)],
      sentPhotos: 4,
    },
  };
  for (const [name, state] of Object.entries(sentBack))
    it(`sent back (${name}): the reason first, one Correct and resend filled, Discard outlined in red words`, () => {
      for (const look of plain) {
        const colors = humTheme[look.scheme];
        const drawn = own(at, look, {}, { store: phone(state).store });
        const fills = filled(drawn, look.scheme);
        assert.deepEqual(
          fills.map((p) => p.props.label),
          ["Correct and resend"],
        );
        const discards = onScreen(drawn).filter(
          (p) => p.type === "Press" && p.props.label === "Discard",
        );
        assert.equal(discards.length, name === "both" ? 2 : 1);
        for (const part of discards) {
          outlinedButton(part, look.scheme);
          const text = texts(drawn).find((p) => has(part, p));
          assert.equal(inkOf(text as Part), colors.redlineText);
        }
        const review = words(drawn, "Needs review");
        isStatusLine(drawn, review, look.scheme);
        const card = around(drawn, review).find((p) => styleOf(p).borderWidth);
        assert.ok(card && has(card, fills[0] as Part), "in one panel");
      }
    });

  it("photos to choose from keep the order they were taken in", () => {
    const drawn = own(at, {}, {}, { store: phone(sentBack.photos).store }, [
      (on) => tap(on, "Correct and resend"),
    ]);
    const paths = onScreen(drawn)
      .filter((p) => typeof p.type === "function" && p.type.name === "Image")
      .map((p) => (p.props.source as { uri: string }).uri);
    // The newest change is listed first, as today.
    assert.deepEqual(paths, [kept(2).path, kept(1).path]);
  });
});

describe("reporting a problem", () => {
  it("locks What's wrong? while it is being sent", async () => {
    for (const look of plain) {
      const field = (drawn: Drawn) =>
        drawn.parts.find(
          (p) =>
            typeof p.type === "function" &&
            p.type.name === "TextInput" &&
            p.props.accessibilityLabel === "What’s wrong?",
        ) as Part;
      const typed = (on: Drawn) => typeIn(on, "What’s wrong?", "It grinds.");
      const before = await sheet(at, look, { steps: [typed] });
      assert.notEqual(field(before).props.editable, false);
      const during = await sheet(at, look, {
        steps: [typed, (on) => tap(on, "Report a problem")],
      });
      assert.equal(field(during).props.editable, false);
      assert.ok(
        around(during, field(during)).some((p) => styleOf(p).opacity === 0.6),
        "the field is dimmed",
      );
      assert.ok(dimmed(button(during, "Sending request")));
    }
  });

  it("keeps its one filled action and the camera in the solid bar", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const drawn = await sheet(at, look, {
        steps: [(on) => typeIn(on, "What’s wrong?", "It grinds.")],
      });
      const bar = barOf(drawn);
      assert.ok(bar);
      assert.equal(styleOf(bar).backgroundColor, colors.surface);
      for (const label of ["Report a problem", "Add photo"])
        assert.ok(has(bar, button(drawn, label)), `${label} is in the bar`);
      outlinedButton(button(drawn, "Add photo"), look.scheme);
    }
  });
});

describe("a program's request (#1475)", () => {
  const raised_by = {
    agent_id: "d0000000-0000-4000-8000-000000000001",
    agent_name: "Line Watch",
    kind: "integration" as const,
    confirmed_by_name: "Lena Okafor",
    edited: false,
  };
  const requests = () =>
    inbox([
      { request: request(1, { raised_by }), queued: null },
      { request: request(2), queued: null },
    ]);

  it("names the program on its row with its glyph, and to a screen reader", () => {
    for (const look of looks) {
      const drawn = list(at, look, requests().data.rows);
      assert.equal(
        texts(drawn).filter((p) => saidBy(p) === "Line Watch").length,
        1,
      );
      assert.ok(
        icons(drawn).some((p) => p.props.name === "source-integration"),
      );
      assert.match(
        heard(drawn).join(" | "),
        /Raised by Integration Line Watch/,
      );
    }
  });

  it("gives a long program name the row's width at large text", () => {
    const agent_name =
      "Northfield Palletizer Vibration and Temperature Monitoring Gateway";
    for (const look of looks) {
      const { rows } = inbox([
        {
          request: request(1, { raised_by: { ...raised_by, agent_name } }),
          queued: null,
        },
      ]).data;
      const drawn = list(at, look, rows);
      const label = frame(words(drawn, "Raised by").node);
      const name = frame(words(drawn, agent_name).node);
      if (look.fontScale < 1.5) assert.ok(name.x > label.x + label.width);
      else {
        // Each edge rounds to a pixel, so the lines may touch.
        assert.ok(name.y >= label.y + label.height - 1);
        assert.ok(Math.abs(name.x - label.x) <= 0.51);
      }
    }
  });

  it("names it under the words on the request's page", () => {
    for (const look of looks) {
      const drawn = record(at, look, { requests: requests() });
      words(
        drawn,
        "Raised by Integration Line Watch · confirmed by Lena Okafor",
      );
    }
  });
});
