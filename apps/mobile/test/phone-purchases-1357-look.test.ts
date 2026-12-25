import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { receivingCopy as received, purchaseCopy as w } from "@hum/session";
import { humTheme } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { pinnedBarClearance } from "../src/shell/pinned-bar-surface.ts";
import {
  type Look,
  type Part,
  platforms,
  schemes,
  styleOf,
} from "./draw-part.ts";
import {
  dispatch,
  line,
  list,
  notice,
  opened,
  ordered,
  press,
  receiving,
  receivingOrder,
  rows,
  secondLine,
  settle,
  shows,
  split,
  splitOrder,
} from "./phone-purchases-1357-samples.ts";
import { heard, holds, isPress, saidBy } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// How the purchase screens look on phones (#1357, DESIGN.md, Phones): their
// buttons, cards and bars, at the phones' text sizes and in both themes.

type Case = Required<Pick<Look, "platform" | "scheme" | "fontScale">>;
const looks: Case[] = platforms.flatMap((platform) =>
  schemes.flatMap((scheme) =>
    [1, 1.5, 3.1].map((fontScale) => ({ platform, scheme, fontScale })),
  ),
);
const plain = looks.filter((look) => look.fontScale === 1);

/** Every state that draws something: a card with nothing to say isn't there. */
const states = Object.keys(shows).filter(
  (state) => state !== "held units, may only read",
);
const open = async (state: string, { platform, ...look }: Case) => {
  const show = shows[state];
  assert.ok(show, `no state ${state}`);
  const wait = state.startsWith("choose an order") ? 260 : 0;
  return (await settle(show(platform, look), wait)).drawn;
};

const has = (outer: Part, inner: Part) => holds(outer.path, inner.path);
/** What is on screen: not words that are only being measured. */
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
const nameOf = (part: Part) =>
  String(part.props.label ?? part.props.accessibilityLabel);
const around = (drawn: Drawn, part: Part) =>
  drawn.parts
    .filter((p) => typeof p.type !== "function" && has(p, part))
    .sort((a, b) => b.path.length - a.path.length);
const presses = (drawn: Drawn) =>
  drawn.parts.filter((p) => isPress(p) && p.props.style);
const filled = (drawn: Drawn, scheme: Case["scheme"]) =>
  presses(drawn)
    .filter((p) => styleOf(p).backgroundColor === humTheme[scheme].ctaPrimaryBg)
    .map(nameOf);

describe("every purchase screen, at every size and in both themes", () => {
  for (const state of states) {
    it(`${state}: no words cut at the side, and every action is a full target`, async () => {
      for (const look of looks) {
        const drawn = await open(state, look);
        for (const part of texts(drawn)) {
          const box = frame(part.node);
          assert.ok(
            box.x >= -0.5 && box.x + box.width <= 390.5,
            `${saidBy(part)} runs ${box.x} to ${box.x + box.width} at ${JSON.stringify(look)}`,
          );
        }
        const least = look.platform === "ios" ? 44 : 48;
        for (const part of presses(drawn))
          if (part.props.role !== "tab") {
            const box = frame(part.node);
            const spare = 2 * Number(part.props.hitSlop ?? 0);
            assert.ok(
              box.height + spare >= least - 0.01 &&
                box.width + spare >= least - 0.01,
              `${nameOf(part)} is ${box.width} by ${box.height} on ${look.platform}`,
            );
          }
      }
    });

    it(`${state}: words read at 4.5, icons at 3, one filled button, 1px lines, no shadow`, async () => {
      for (const look of plain) {
        const colors = humTheme[look.scheme];
        const drawn = await open(state, look);
        for (const part of [...texts(drawn), ...icons(drawn)]) {
          const ink = inkOf(part);
          if (typeof ink !== "string") continue;
          const plate = around(drawn, part).find(
            (p) => typeof styleOf(p).backgroundColor === "string",
          );
          for (const ground of plate
            ? [String(styleOf(plate).backgroundColor)]
            : [colors.canvas, colors.surface]) {
            if (!/^#[0-9A-F]{6}$/i.test(ground)) continue;
            const got = contrastRatio(ink, ground);
            assert.ok(
              got >= (part.type === "Icon" ? 3 : 4.5),
              `${part.props.name ?? saidBy(part)}: ${ink} on ${ground} is ${got.toFixed(2)} in ${look.scheme}`,
            );
          }
        }
        const buttons = filled(drawn, look.scheme);
        assert.ok(
          buttons.length <= 1,
          `${buttons.join(" and ")} are both filled`,
        );
        for (const part of drawn.parts) {
          const style = styleOf(part);
          // What is picked, and the shared parts' small marks, have 2.
          const wide =
            style.borderColor === colors.link || Number(style.width) <= 24;
          assert.ok(
            (style.borderWidth ?? 0) <= (wide ? 2 : 1),
            `${nameOf(part)} has a line of ${style.borderWidth}`,
          );
          for (const shadow of ["boxShadow", "elevation", "shadowOpacity"])
            assert.ok(!style[shadow], `${shadow} on ${part.path}`);
        }
      }
    });
  }
});

/** The one filled button of each state. A state that isn't here has none. */
const main: Record<string, string> = {
  "list, requests": w.newRequest,
  "list, no requests": w.newRequest,
  "list, more to come": w.newRequest,
  "list, one request picked": "Combine requests · 1 · 8 Stock units",
  "record, waiting for this person": w.approve,
  "record, approved": "Create order",
  "order, ready to send": w.dispatch,
  "order, sending it": w.confirm,
  "order, amended and waiting": w.approve,
  "order, part of it received": "Receive delivery",
  "order, held units to settle": "Receive delivery",
  "order, a service": "Record service completion",
  "order, a service with its date": "Record service completion",
  "split order, waiting for this person": w.approve,
  "split order, a reason written": w.approve,
  "split order, amending": w.review,
  "split order, sent and part received": "Receive delivery",
  "receive, wrong numbers": "Review delivery",
  "receive, review": "Record receipt",
  "receive a split order, first item": "Next: Conveyor bearing",
  "receive a split order, second item": "Review delivery",
  "receive a split order, review": "Record receipt",
  "combine or split, enter": w.reviewOrders,
  "combine or split, nothing left": w.reviewOrders,
  "draft, amend": "Save changes",
};
/** Orders keep today's floating button on Android. */
const mainOnIphone: Record<string, string> = {
  "list, orders": "Receive delivery",
  "list, no orders": "Receive delivery",
};
const pressed = (drawn: Drawn, label: string) => {
  const part = presses(drawn).find((p) => nameOf(p) === label);
  assert.ok(part, `there is a button ${label}`);
  return part;
};
/** The solid bar at the foot: the part with a line above it. */
const barOf = (drawn: Drawn) => {
  const bar = drawn.parts.find((p) => {
    const { borderTopWidth, backgroundColor } = styleOf(p);
    return borderTopWidth === 1 && backgroundColor;
  });
  assert.ok(bar, "there is a bar");
  return bar;
};
const wordsOf = (drawn: Drawn, says: string) => {
  const part = texts(drawn).find((p) => saidBy(p) === says);
  assert.ok(part, `it says ${says}: ${texts(drawn).map(saidBy).join(" | ")}`);
  return part;
};

describe("the buttons of a purchase", () => {
  for (const platform of platforms)
    it(`${platform}: fills the first thing this person can do, and nothing else`, async () => {
      for (const state of states) {
        const drawn = await open(state, {
          platform,
          scheme: "light",
          fontScale: 1,
        });
        const wanted =
          main[state] ?? (platform === "ios" ? mainOnIphone[state] : undefined);
        assert.deepEqual(filled(drawn, "light"), wanted ? [wanted] : [], state);
      }
    });

  it("stand in a solid bar with a 1px line above it, never over the page's words", async () => {
    for (const state of [
      "record, waiting for this person",
      "record, above this person's limit",
      "split order, waiting for this person",
      "order, ready to send",
    ])
      for (const look of looks) {
        const colors = humTheme[look.scheme];
        const drawn = await open(state, look);
        const bar = barOf(drawn);
        const { backgroundColor, borderTopColor } = styleOf(bar);
        assert.equal(backgroundColor, colors.surface);
        assert.equal(borderTopColor, colors.hairline);
        const box = frame(bar.node);
        assert.deepEqual([box.x, box.width], [0, 390], "from side to side");
        const last = Math.max(
          ...texts(drawn)
            .filter((p) => !has(bar, p))
            .map((p) => frame(p.node).y + frame(p.node).height),
        );
        assert.ok(last <= box.y, `${state}: words end at ${last}, ${box.y}`);
        // The page keeps the box being typed in clear of what the bar covers.
        const page = drawn.parts.filter(
          (p) => p.type === "View" && p.props.obscured !== undefined,
        );
        assert.deepEqual(
          page.map((p) => p.props.obscured),
          [pinnedBarClearance(box.height)],
        );
      }
  });

  it("outline Reject, in red words, beside a filled Approve", async () => {
    for (const [state, look] of [
      "record, waiting for this person",
      "split order, a reason written",
    ].flatMap((state) => plain.map((look) => [state, look] as const))) {
      const colors = humTheme[look.scheme];
      const drawn = await open(state, look);
      const bar = barOf(drawn);
      assert.deepEqual(
        presses(drawn)
          .filter((p) => has(bar, p))
          .map(nameOf),
        [w.approve, w.reject],
      );
      assert.deepEqual(filled(drawn, look.scheme), [w.approve]);
      const reject = pressed(drawn, w.reject);
      const { borderWidth, borderColor } = styleOf(reject);
      assert.deepEqual([borderWidth, borderColor], [1, colors.hairlineStrong]);
      const word = texts(drawn).find((p) => has(reject, p));
      assert.equal(word && inkOf(word), colors.redlineText);
    }
  });

  // The server says which of these a person may do, and may say any of them:
  // whoever is above the limit gets Edit and Reject without Approve.
  const mixes = (may: string[]) =>
    may.reduce<string[][]>(
      (all, one) => [...all, ...all.map((mix) => [...mix, one])],
      [[]],
    );
  const words: Record<string, string> = {
    edit: w.edit,
    approve: w.approve,
    reject: w.reject,
    dispatch: w.dispatch,
    receive: received.open,
  };
  const order = (may: string[]) =>
    opened(
      ordered(
        {
          available_actions: may.filter((action) => action !== "receive"),
          ...(may.includes("receive") && { receivingOrder: receivingOrder() }),
        },
        { status: "pending", dispatch: undefined },
      ),
      {},
      "order",
    );
  const several = (may: string[]) =>
    split(
      splitOrder(
        {},
        {
          available_actions: may.filter((action) => action !== "receive"),
          lines: may.includes("receive")
            ? [
                line({ receiving: receiving({ history: [], due: 12 }) }),
                secondLine(),
              ]
            : [line(), secondLine()],
        },
      ),
    );
  for (const [name, show, may] of [
    ["an order", order, ["edit", "approve", "reject", "dispatch", "receive"]],
    ["an order of several lines", several, ["approve", "reject", "receive"]],
  ] as const)
    it(`are each there once on ${name}, whatever this person may do, and one is filled`, async () => {
      for (const platform of platforms)
        for (const mix of mixes([...may])) {
          const { drawn } = await settle(show(mix)(platform));
          const buttons = presses(drawn).map(nameOf);
          const said = `${platform}, ${mix.join(" and ")}: ${buttons.join(" | ")}`;
          for (const action of may)
            assert.equal(
              buttons.filter((label) => label === words[action]).length,
              mix.includes(action) ? 1 : 0,
              `${action} on ${said}`,
            );
          const main = filled(drawn, "light");
          const only = mix.length === 1 && mix[0] === "reject";
          assert.equal(main.length, mix.length && !only ? 1 : 0, said);
          assert.ok(!main.includes(w.reject), said);
        }
    });

  it("outline Reject beside a filled Edit for someone who may only reject", async () => {
    for (const look of plain) {
      const colors = humTheme[look.scheme];
      const show = order(["edit", "reject"])(look.platform, look);
      const { drawn } = await settle(show);
      assert.deepEqual(filled(drawn, look.scheme), [w.edit]);
      const reject = pressed(drawn, w.reject);
      assert.ok(has(barOf(drawn), reject));
      const { borderWidth, borderColor } = styleOf(reject);
      assert.deepEqual([borderWidth, borderColor], [1, colors.hairlineStrong]);
      const word = texts(drawn).find((p) => has(reject, p));
      assert.equal(word && inkOf(word), colors.redlineText);
    }
  });

  it("stay on a split order while a line is amended: the bar has the amendment's own", async () => {
    for (const look of plain)
      for (const may of [["approve", "reject"], ["dispatch"], ["reject"], []]) {
        const shown = split(
          splitOrder(
            { status: may[0] === "dispatch" ? "approved" : "pending" },
            {
              available_actions: may,
              can_edit: true,
              dispatch,
              lines: [
                line({ receiving: receiving({ history: [], due: 12 }) }),
                secondLine(),
              ],
            },
          ),
        )(look.platform, look);
        await settle(shown);
        press(w.edit)(shown);
        const { drawn } = await settle(shown);
        const bar = barOf(drawn);
        const buttons = presses(drawn);
        const barred = buttons.filter((part) => has(bar, part)).map(nameOf);
        const said = `${look.platform}, ${may.join(" and ")}`;
        assert.deepEqual(barred, [w.review, w.cancel], said);
        assert.deepEqual(filled(drawn, look.scheme), [w.review], said);
        const labels: Record<string, unknown> = w;
        const top = (part: Part) => frame(part.node).y;
        const lines = top(wordsOf(drawn, "60.00 USD"));
        const activity = top(wordsOf(drawn, w.activity));
        const page = [
          ...may.map((action) => pressed(drawn, String(labels[action]))),
          ...(may.length > 0 ? [wordsOf(drawn, w.decisionReason)] : []),
        ];
        for (const part of page)
          assert.ok(
            top(part) > lines && top(part) < activity && !has(bar, part),
            `${nameOf(part)}: ${said}`,
          );
        // What can be received still can, from the page.
        assert.ok(!has(bar, pressed(drawn, received.open)), said);
        if (may.includes("reject"))
          wordsOf(drawn, t("mobile.purchases.rejectReason"));
        // Why nobody can approve it here stands with the decision.
        if (may.length === 1 && may[0] === "reject")
          assert.ok(
            top(wordsOf(drawn, w.over)) < top(pressed(drawn, w.reject)),
          );
      }
  });

  it("say above them why a decision is off, in web's words", async () => {
    for (const look of plain) {
      const over = await open("record, above this person's limit", look);
      assert.ok(
        frame(wordsOf(over, w.over).node).y <
          frame(pressed(over, w.reject).node).y,
      );
      assert.ok(has(barOf(over), wordsOf(over, w.over)));
      for (const state of [
        "record, waiting for someone else",
        "split order, waiting for someone else",
      ]) {
        const drawn = await open(state, look);
        wordsOf(drawn, w.required);
        assert.ok(!presses(drawn).some((p) => nameOf(p) === w.approve));
      }
    }
  });
});

describe("the lines of a purchase", () => {
  const amounts = ["60.00 USD", "40.00 USD", "100.00 USD"];
  it("stand in one card, amounts right, the total last and in 600", async () => {
    for (const look of plain) {
      const drawn = await open("split order, waiting for this person", look);
      const [first, second, total] = amounts.map((says) =>
        wordsOf(drawn, says),
      ) as [Part, Part, Part];
      const right = (part: Part) => {
        const box = frame(part.node);
        return Math.round(box.x + box.width);
      };
      assert.equal(right(first), right(second));
      assert.equal(right(first), right(total));
      assert.ok(frame(second.node).y < frame(total.node).y);
      assert.equal(
        (total.props.text as { fontWeight?: string }).fontWeight,
        "600",
      );
      const card = around(drawn, first).find(
        (p) => styleOf(p).borderRadius === 18,
      );
      assert.ok(card, "the lines are in a card");
      assert.ok(has(card, second) && has(card, total));
      const words = texts(drawn).filter((p) => has(card, p));
      assert.equal(words.at(-1), total);
    }
  });

  it("have no total when they are in two currencies", async () => {
    for (const look of plain) {
      const drawn = await open("split order, two currencies", look);
      wordsOf(drawn, "60.00 USD");
      wordsOf(drawn, "60.00 EUR");
      assert.ok(!heard(drawn).some((said) => /total/i.test(said)));
    }
  });
});

describe("the list of purchases", () => {
  it("starts with what waits for this person, and only when something does", async () => {
    for (const look of plain) {
      const lines = heard(await open("list, requests", look));
      const waiting = lines.indexOf("# Waiting for you · 1");
      assert.ok(waiting > 0, lines.join(" | "));
      assert.match(String(lines[waiting + 1]), /^\[Mechanical seal, 45 mm, /);
      const others = rows.map((row) => ({ ...row, available_actions: [] }));
      const none = notice(list({ rows: others }))(look.platform, look);
      const { drawn } = await settle(none);
      assert.ok(heard(drawn).some((said) => said.includes("PR-0012")));
      assert.ok(!heard(drawn).some((said) => said.includes("Waiting for you")));
    }
  });
});
