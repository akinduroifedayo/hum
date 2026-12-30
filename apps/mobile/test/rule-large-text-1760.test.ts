import assert from "node:assert/strict";
import { test } from "node:test";
import type { AutomationRule } from "@hum/session";
import * as weekLock from "../src/work-orders/week-lock.ts";
import { drawAutomation } from "./automation-1518-draw.ts";
import { type platforms, styleOf } from "./draw-part.ts";
import { said, texts } from "./inbox-screen.ts";
import { tap } from "./phone-requests-1358-draw.ts";
import { mountAt } from "./phone-settings-1361-draw.ts";
import { type Drawn, h } from "./render-bar.ts";
import { type Frame, frame } from "./yoga-style.ts";

// A rule Hum paused, at every text size (#1760, DESIGN.md "Automation rules",
// Phones: "Large text stacks the facts and keeps every word"). Laid out by
// Yoga in the phone's own window.

type Platform = (typeof platforms)[number];
const LONG =
  "Tell the technician and the planner about every breakdown on the filler, the capper and the labeller";
const LONG_AUTHOR = "Maximiliana Featherstonehaugh-Worthington";
assert.equal(LONG.length, 100);

const stacksFrom = 1.5;
/** Each phone's text sizes: the iPhone's up to AX5, Android's up to 200%. */
const phones: {
  platform: Platform;
  width: number;
  height: number;
  top: number;
  bottom: number;
  scales: number[];
}[] = [
  {
    platform: "ios",
    width: 402,
    height: 874,
    top: 62,
    bottom: 34,
    scales: [1, 1.353, 1.786, 2.143, 2.643, 3.143, 3.571],
  },
  {
    platform: "ios",
    width: 375,
    height: 667,
    top: 20,
    bottom: 0,
    scales: [1, 2.643, 3.571],
  },
  {
    platform: "android",
    width: 412,
    height: 915,
    top: 24,
    bottom: 24,
    scales: [1, 1.3, 1.5, 2],
  },
  {
    platform: "android",
    width: 360,
    height: 640,
    top: 24,
    bottom: 48,
    scales: [1, 2],
  },
];
const sizes = phones.flatMap(({ scales, ...phone }) =>
  scales.map((fontScale) => ({ ...phone, fontScale })),
);
type Size = (typeof sizes)[number];
const named = (s: Size) =>
  `${s.platform} ${s.width}×${s.height} at ${Math.round(s.fontScale * 100)}%`;

const rule = (name: string, author: string): AutomationRule => ({
  id: "line",
  name,
  version: 8,
  author: { id: "builder", name: author },
  event: "work_order_created",
  conditions: [{ kind: "work_type", value: "breakdown" }],
  actions: [{ kind: "notify", people: [], roles: ["Planner"], crews: [] }],
  refs: [],
  needs_preview: false,
  state: { kind: "paused_by_hum", reason: "author_gone", at: null },
  runs: { week: 101, last: "2026-12-30T08:05:00Z" },
});

/** React Native's own ScrollView: it gives way, and what it holds doesn't. */
const phoneOf = ({ width, height, top, bottom }: Size) => ({
  ScrollView: ({
    style,
    contentContainerStyle,
    children,
  }: Record<string, unknown>) =>
    h("View", {
      testID: "scroll",
      style: [{ flexGrow: 1, flexShrink: 1, overflow: "scroll" }, style],
      children: h("View", { style: contentContainerStyle, children }),
    }),
  Modal: ({ children }: Record<string, unknown>) =>
    h("View", {
      testID: "window",
      style: { position: "absolute", left: 0, top: 0, width, height },
      children,
    }),
  KeyboardRoom: (props: Record<string, unknown>) => h("View", props),
  useTopInset: () => top,
  useBottomInset: () => bottom,
});

async function ruleAt(size: Size, name: string, author = "Mei Tanaka") {
  const paused = rule(name, author);
  const sent: string[] = [];
  const screen = drawAutomation(
    async (url, init) => {
      sent.push(`${init?.method} ${new URL(url).pathname.split("/").at(-1)}`);
      return Response.json({ rules: [paused] });
    },
    {
      server: "https://plant.invalid",
      token: "key-1",
      site: { id: "s-1", name: "Riverside Plant", time_zone: "UTC" },
      admin: true,
      online: true,
      openRule: paused.id,
    },
    size,
    phoneOf(size),
  );
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      screen.show();
      await new Promise((go) => setImmediate(go));
    }
    return screen.show();
  };
  return { settle, sent, page: await settle() };
}

const right = (f: Frame) => f.x + f.width;
const below = (f: Frame) => f.y + f.height;
const textAt = (page: Drawn, words: string) => {
  const found = texts(page).filter((p) => said(p) === words);
  assert.equal(found.length, 1, words);
  return found[0] as Drawn["parts"][number];
};
/** What the open window holds. */
function dialogOf(page: Drawn) {
  const from = page.parts.find((p) => p.props.testID === "window")?.path;
  assert.ok(from, "no dialog");
  return page.parts.filter((p) => p.path.startsWith(from));
}
const pressed = (parts: Drawn["parts"], label: string) => {
  const found = parts.filter(
    (p) => p.type === "Press" && p.props.label === label,
  );
  assert.equal(found.length, 1, label);
  return frame((found[0] as Drawn["parts"][number]).node);
};

for (const size of sizes)
  for (const author of ["Mei Tanaka", LONG_AUTHOR])
    test(`${named(size)}: a rule's facts keep every word inside their card (${author})`, async () => {
      const { page } = await ruleAt(size, "Seal watch", author);
      // The page's side padding, then the card's own line and padding.
      const [from, to] = [16 + 1 + 16, size.width - 16 - 1 - 16];
      for (const [label, value] of [
        ["Author", author],
        ["Last ran", "30 Dec 2026, 08:05"],
        ["Ran this week", "101 times"],
      ] as const) {
        const [name, fact] = [textAt(page, label), textAt(page, value)].map(
          (p) => frame(p.node),
        ) as [Frame, Frame];
        for (const f of [name, fact]) {
          assert.ok(f.x >= from - 0.5, `${label} starts at ${f.x}`);
          assert.ok(right(f) <= to + 0.5, `${label} ends at ${right(f)}`);
        }
        assert.equal(textAt(page, value).props.lines, undefined);
        if (size.fontScale >= stacksFrom) {
          assert.ok(fact.y >= below(name), `${label} is over its value`);
          assert.equal(fact.x, name.x);
        } else if (author !== LONG_AUTHOR) {
          assert.ok(fact.y < below(name), `${label} is beside its value`);
          assert.ok(Math.abs(right(fact) - to) <= 0.5);
        }
      }
    });

for (const size of sizes)
  for (const name of ["Seal watch", LONG])
    test(`${named(size)}: Resume asks with every word and both actions in reach (${name === LONG ? "100 characters" : name})`, async () => {
      const { page, settle, sent } = await ruleAt(size, name);
      tap(page, "Resume");
      const asked = await settle();
      const dialog = dialogOf(asked);
      const scroll = dialog.find((p) => p.props.testID === "scroll");
      const title = dialog.find((p) => p.props.accessibilityRole === "header");
      const body = dialog.find(
        (p) => p.type === "HumText" && /^Paused by Hum/.test(said(p)),
      );
      assert.ok(scroll && title && body);
      assert.equal(said(title), `Resume “${name}”?`);
      assert.equal(
        said(body),
        "Paused by Hum. Mei Tanaka can’t build rules here any more.\nYou become its author when it resumes.",
      );
      const view = frame(scroll.node);
      const safe = size.height - size.bottom;
      // Pinned: neither waits for a scroll.
      for (const label of ["Resume", "Cancel"]) {
        const button = pressed(dialog, label);
        assert.ok(button.y >= below(view) - 0.5, `${label} at ${button.y}`);
        assert.ok(below(button) <= safe + 0.5, `${label} to ${below(button)}`);
        assert.ok(button.height >= 44);
      }
      // Whole on screen, or whole by scrolling a view with room to read in.
      const content = frame(scroll.node.getChild(0));
      const over = Math.max(0, content.height - view.height);
      for (const part of [title, body]) {
        const f = frame(part.node);
        const scrolls = part.path.startsWith(scroll.path);
        const [first, last] = scrolls
          ? [view.y, below(view) + over]
          : [size.top, view.y];
        assert.ok(f.y >= first - 0.5, `starts at ${f.y}`);
        assert.ok(below(f) <= last + 0.5, `ends at ${below(f)} of ${last}`);
        assert.ok(right(f) <= size.width - 16 + 0.5);
        assert.equal(part.props.lines, undefined);
      }
      assert.ok(view.y >= size.top, `the sheet starts at ${view.y}`);
      const line = 16 * 1.2 * size.fontScale;
      assert.ok(over === 0 || view.height >= 3 * line, `room ${view.height}`);

      tap(asked, "Cancel");
      const kept = await settle();
      assert.ok(!kept.parts.some((p) => p.props.testID === "window"));
      assert.deepEqual(sent, ["GET automation-rules"]);
      tap(kept, "Resume");
      const again = await settle();
      const resume = dialogOf(again).find(
        (p) => p.type === "Press" && p.props.label === "Resume",
      );
      assert.ok(resume);
      (resume.props.onPress as () => void)();
      await settle();
      assert.equal(sent[1], "POST switch-on");
    });

test("the week's own dialogs keep their title over the scroll", () => {
  for (const size of sizes)
    for (const [name, props] of [
      [
        "LockWeekSheet",
        {
          preview: {
            title: "Lock week 51?",
            rows: [{ icon: "lock", text: "18 work orders" }],
            body: "The baseline stays as it is now.",
            note: "You can unlock it with a reason.",
          },
          onLock: () => {},
        },
      ],
      [
        "UnlockWeekSheet",
        {
          title: "Unlock week 51?",
          body: "The baseline and its history stay.",
          onUnlock: () => {},
        },
      ],
    ] as const) {
      const { draw } = mountAt(
        "work-orders/WeekLockSheets.tsx",
        name,
        {
          platform: size.platform,
          width: size.width,
          fontScale: size.fontScale,
          more: ["work-orders/WeekParts.tsx", "work-orders/step-blocks.tsx"],
        },
        { ...phoneOf(size), ...weekLock },
      );
      const page = draw({
        ...props,
        busy: false,
        failed: false,
        onClose: () => {},
      });
      const scroll = page.parts.find((p) => p.props.testID === "scroll");
      const title = page.parts.find(
        (p) => p.props.accessibilityRole === "header",
      );
      assert.ok(scroll && title);
      assert.ok(!title.path.startsWith(scroll.path), named(size));
      assert.ok(below(frame(title.node)) <= frame(scroll.node).y);
      const content = scroll.kids[0];
      const inside = page.parts.find((p) => p.node === content);
      assert.deepEqual(styleOf(inside), { gap: 12, paddingBottom: 8 });
    }
});
