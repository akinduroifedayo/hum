import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { spacing } from "@hum/tokens";
import { largeTextScale, recordTextMaxScale } from "../src/shell/layout.ts";
import {
  asset,
  copy,
  inputOf,
  type Platform,
  partsOf,
  phones,
  readsBefore,
  type Scene,
  scales,
  scrollsAround,
  sheetScene,
  textOf,
} from "./on-the-spot-scene.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #930 (Pass 2 sweep F1): the on-the-spot Breakdown and Safety sheet. From
// the large-text threshold Cancel takes its own trailing row above the
// full-width title, and the help leads the scrolling body, as on the Hold
// sheet (DESIGN.md › Header at large text (#502)), and with the keyboard up
// the pinned `Create and start`, the body's last field and its notes stay
// above the keyboard on both platforms. Below the
// threshold, and with the keyboard down, the sheet is as it was. The offline
// start and the sync after it are covered where they run: today.test.ts
// ("creates Breakdown and Safety offline, …") and the server's
// sync-work-orders.test.ts ("on-the-spot Breakdown and Safety create and
// start once; …").

const forms = ["breakdown", "safety"] as const;
type Form = (typeof forms)[number];
const near = (a: number, b: number) => Math.abs(a - b) < 0.5;

function scene(
  platform: Platform,
  fontScale: number,
  form: Form,
  more: Partial<Parameters<typeof sheetScene>[0]> = {},
): Scene {
  const s = sheetScene({ platform, fontScale, ...more });
  s.show();
  if (form === "safety") s.press(copy.safetyType);
  return s;
}

const fill = (s: Scene) => {
  s.call("Choice", copy.asset, "onChange", asset.id);
  s.call("StepInput", copy.problem, "onChange", "Belt slipping on the drive");
  return s.call("Choice", copy.urgency, "onChange", "high");
};

/** Window frames of the parts #930 measures. */
function measure(s: Scene, drawn: Drawn) {
  const p = partsOf(drawn);
  const at = (part: Drawn["parts"][number]) => s.at(part);
  const content = at(p.content);
  const scroll = at(p.scroll);
  const bar = at(p.bar);
  const header = at(p.header);
  // The content's last item where the scroll view's farthest scroll puts it.
  const last = p.content.kids.at(-1);
  assert.ok(last);
  const offset = Math.max(content.height - scroll.height, 0);
  const lastBottom =
    content.y + frame(last).y - frame(p.content.node).y + frame(last).height;
  return {
    ...p,
    frames: { header, bar, scroll, content, title: at(p.title) },
    cancel: at(p.cancel),
    help: at(p.help),
    heading: at(p.heading),
    lastAtEnd: lastBottom - offset,
    /** The scroll view's height a person sees between the header and bar. */
    viewport: Math.min(scroll.y + scroll.height, bar.y) - scroll.y,
  };
}

const cases = (["ios", "android"] as const).flatMap((platform) =>
  scales[platform].flatMap((fontScale) =>
    forms.map((form) => ({ platform, fontScale, form })),
  ),
);
const name = (c: (typeof cases)[number]) =>
  `${c.form} on ${c.platform} at ${c.fontScale}×`;

describe("on-the-spot header (#930)", () => {
  for (const c of cases.filter((c) => c.fontScale >= largeTextScale))
    it(`gives Cancel its own trailing row above the title: ${name(c)}`, () => {
      const s = scene(c.platform, c.fontScale, c.form);
      const drawn = s.show();
      const m = measure(s, drawn);
      const inner = {
        x: m.frames.header.x + spacing.lg,
        width: m.frames.header.width - 2 * spacing.lg,
      };
      assert.ok(
        m.cancel.y + m.cancel.height <= m.frames.title.y + 0.5,
        `Cancel ends at ${m.cancel.y + m.cancel.height}, the title starts at ${m.frames.title.y}`,
      );
      // Its label trails the inner edge; the press reaches past it by its own
      // padding, as SheetHeader's Cancel does.
      const label = textOf(drawn, copy.cancel);
      assert.ok(label);
      const ink = s.at(label);
      assert.ok(
        near(ink.x + ink.width, inner.x + inner.width),
        `Cancel's label ends at ${ink.x + ink.width}, not ${inner.x + inner.width}`,
      );
      // The header holds the title alone; the help leads the body, so it
      // scrolls clear of the header and the bar with the keyboard up.
      const p = partsOf(drawn);
      assert.deepEqual(p.heading.kids, [p.title.node], "the title alone");
      assert.equal(p.content.kids[0], p.help.node, "the body's first item");
      for (const [what, f] of [
        ["title", m.frames.title],
        ["help", m.help],
      ] as const) {
        assert.ok(near(f.x, inner.x), `${what} starts at ${f.x}`);
        assert.ok(near(f.width, inner.width), `${what} is ${f.width} wide`);
      }
      assert.ok(
        readsBefore(drawn, m.title, partsOf(drawn).cancel),
        "a screen reader hears the title first",
      );
    });

  for (const c of cases.filter((c) => c.fontScale < largeTextScale))
    it(`keeps the one row below the threshold: ${name(c)}`, () => {
      const s = scene(c.platform, c.fontScale, c.form);
      const drawn = s.show();
      const m = measure(s, drawn);
      const centre = (f: { y: number; height: number }) => f.y + f.height / 2;
      assert.ok(near(centre(m.cancel), centre(m.heading)), "Cancel beside");
      assert.ok(m.cancel.x >= m.heading.x + m.heading.width, "after the title");
      const p = partsOf(drawn);
      assert.deepEqual(
        p.heading.kids,
        [p.title.node, p.help.node],
        "the help under the title, in the header",
      );
      const button = drawn.parts.find(
        (p) => typeof p.type === "function" && p.type.name === "TextButton",
      );
      assert.ok(button);
      assert.equal(button.props.align, undefined, "TextButton's own align");
    });
});

// iOS's largest text and Android's (#1345).
const largest = [
  { platform: "ios", fontScale: 3.119 },
  { platform: "android", fontScale: 2 },
] as const;

describe("on-the-spot sheet at the largest text (#1345)", () => {
  for (const c of [
    ...largest,
    { platform: "ios", fontScale: 1 } as const,
    { platform: "android", fontScale: 1 } as const,
  ])
    it(`keeps the stopped switch in its row, clear of its words: ${c.platform} at ${c.fontScale}×`, () => {
      const s = scene(c.platform, c.fontScale, "breakdown");
      const drawn = s.show();
      const knob = drawn.parts.find((p) => p.props.testID === "switch");
      const words = textOf(drawn, t("mobile.onTheSpot.stopped"));
      assert.ok(knob && words, "the row draws its words and its switch");
      const at = s.at(knob);
      const end = phones[c.platform].width - spacing.lg - spacing.md;
      assert.ok(
        near(at.x + at.width, end),
        `the switch ends at ${at.x + at.width}, not ${end}`,
      );
      const said = s.at(words);
      assert.ok(
        said.x + said.width <= at.x - spacing.md + 0.5,
        `the words end at ${said.x + said.width}, the switch starts at ${at.x}`,
      );
    });

  it("caps the pinned title as the other sheets do", () => {
    for (const c of largest)
      for (const form of forms) {
        const { title } = partsOf(scene(c.platform, c.fontScale, form).show());
        assert.equal(title.props.maxScale, recordTextMaxScale);
      }
  });
});

describe("on-the-spot sheet with the keyboard up (#930)", () => {
  for (const c of cases)
    it(`keeps Create and start and the body's end above it: ${name(c)}`, () => {
      const s = scene(c.platform, c.fontScale, c.form, {
        offline: true,
        running: ["WO-0007"],
      });
      // Every note the body can show: required-field errors, the timer note
      // and the offline note.
      s.press(copy.start);
      const drawn = s.keyboardUp();
      const top = s.keyboardTop();
      assert.ok(top !== null);
      const m = measure(s, drawn);
      const barBottom = m.frames.bar.y + m.frames.bar.height;
      assert.ok(
        barBottom <= top + 0.5,
        `the bar ends at ${barBottom}, the keyboard starts at ${top}`,
      );
      assert.ok(m.viewport > 0, `viewport ${m.viewport}`);
      assert.ok(
        m.lastAtEnd <= m.frames.bar.y + 0.5,
        `the last note ends at ${m.lastAtEnd}, the bar starts at ${m.frames.bar.y}`,
      );
      for (const words of [
        copy.pickAsset,
        copy.titleLength,
        copy.urgencyRequired,
        copy.offline,
      ])
        assert.ok(textOf(drawn, words), words);
    });

  for (const c of cases)
    it(`keeps the save-failed text and the button above it: ${name(c)}`, () => {
      const s = scene(c.platform, c.fontScale, c.form, {
        start: () => ({ ok: false }),
      });
      fill(s);
      s.keyboardUp();
      const drawn = s.press(copy.start);
      const top = s.keyboardTop();
      assert.ok(top !== null);
      const m = measure(s, drawn);
      const failed = textOf(drawn, copy.saveFailed);
      assert.ok(failed, "save failed shows");
      assert.ok(m.viewport > 0, `viewport ${m.viewport}`);
      const f = s.at(failed);
      const button = s.at(m.button);
      for (const [what, box] of [
        ["save failed", f],
        ["Create and start", button],
      ] as const) {
        assert.ok(
          box.y + box.height <= top + 0.5,
          `${what} under the keyboard`,
        );
        assert.ok(
          box.y >= m.frames.header.y + m.frames.header.height - 0.5,
          `${what} under the header`,
        );
      }
    });
});

describe("on-the-spot sheet keeps the focused field above the bar (#930)", () => {
  // The QA lead's iPhone at 2.643×: a person scrolls until What's wrong?
  // shows above the docked bar and taps it. The keyboard and the bar coming
  // into flow shrink the body; the field must end whole between the header
  // and the bar, with Create and start above the keyboard.
  const focusCases = [
    ...[3.119, 2.643, 2.143, 1].map((fontScale) => ({
      platform: "ios" as const,
      fontScale,
    })),
    { platform: "android" as const, fontScale: 2 },
  ].flatMap((c) => forms.map((form) => ({ ...c, form })));
  for (const c of focusCases)
    it(`shows What's wrong? whole as the keyboard settles: ${name(c)}`, () => {
      const s = scene(c.platform, c.fontScale, c.form);
      let drawn = s.show();
      const field = () => s.at(inputOf(drawn, copy.problem));
      const docked = s.at(partsOf(drawn).bar);
      const shown = field();
      drawn = s.scrollTo(Math.max(0, shown.y + shown.height - docked.y));
      const before = field();
      assert.ok(
        before.y + before.height <= s.at(partsOf(drawn).bar).y + 0.5,
        `scrolled, the field ends at ${before.y + before.height}`,
      );
      s.focus(copy.problem);
      drawn = s.keyboardUp();
      const top = s.keyboardTop();
      assert.ok(top !== null);
      const m = measure(s, drawn);
      const f = field();
      assert.ok(
        f.y >= m.frames.scroll.y - 0.5,
        `the field starts at ${f.y}, the body at ${m.frames.scroll.y}`,
      );
      assert.ok(
        f.y + f.height <= m.frames.bar.y + 0.5,
        `the field ends at ${f.y + f.height}, the bar starts at ${m.frames.bar.y}`,
      );
      const barBottom = m.frames.bar.y + m.frames.bar.height;
      assert.ok(
        barBottom <= top + 0.5,
        `the bar ends at ${barBottom}, the keyboard starts at ${top}`,
      );
      const button = s.at(m.button);
      assert.ok(
        button.y + button.height <= top + 0.5,
        `Create and start ends at ${button.y + button.height}, the keyboard starts at ${top}`,
      );
    });

  // The QA lead's second iPhone run (#930): What's wrong? scrolled partly
  // under the header, tapped on its visible part. The content shrinking with
  // the keyboard pulls the offset in while the body's onScroll lags, and the
  // reveal's scroll animates over several layout passes. The field ends
  // whole between the header and the bar, its label with it when both fit
  // (16pt clear of each when that fits too), else as much label as fits.
  for (const c of focusCases)
    it(`shows What's wrong? and its label when tapped partly under the header: ${name(c)}`, () => {
      const s = scene(c.platform, c.fontScale, c.form);
      let drawn = s.show();
      const field = () => s.at(inputOf(drawn, copy.problem));
      const label = () => {
        const part = textOf(drawn, copy.problem);
        assert.ok(part, "What's wrong? label");
        return s.at(part);
      };
      const body = s.at(partsOf(drawn).scroll);
      drawn = s.scrollTo(field().y - body.y + 35);
      const before = field();
      const bodyTop = s.at(partsOf(drawn).scroll).y;
      // Where the body scrolls that far: at smaller sizes it ends sooner. The
      // capped title (#1345) leaves the body room, so that is iOS's largest.
      if (c.platform === "ios" && c.fontScale === 3.119)
        assert.ok(
          before.y < bodyTop - 0.5 && before.y + before.height > bodyTop,
          `the field at ${before.y}–${before.y + before.height}, partly above the body at ${bodyTop}`,
        );
      s.focus(copy.problem);
      drawn = s.keyboardUp();
      const top = s.keyboardTop();
      assert.ok(top !== null);
      const m = measure(s, drawn);
      const headerBottom = m.frames.header.y + m.frames.header.height;
      const upper = Math.max(m.frames.scroll.y, headerBottom);
      const lower = upper + m.viewport;
      const f = field();
      const fieldBottom = f.y + f.height;
      assert.ok(
        f.y >= upper - 0.5 && fieldBottom <= lower + 0.5,
        `the field at ${f.y}–${fieldBottom}, the body shows ${upper}–${lower}`,
      );
      const button = s.at(m.button);
      assert.ok(
        button.y + button.height <= top + 0.5,
        `Create and start ends at ${button.y + button.height}, the keyboard starts at ${top}`,
      );
      if (c.platform === "android") return;
      const l = label();
      const group = fieldBottom - l.y;
      const at = `the label from ${l.y}, the field to ${fieldBottom}, the body ${upper}–${lower}`;
      if (group + 2 * spacing.lg <= m.viewport)
        assert.ok(
          l.y >= upper + spacing.lg - 0.5 &&
            fieldBottom <= lower - spacing.lg + 0.5,
          `16pt clear: ${at}`,
        );
      else if (group <= m.viewport)
        assert.ok(l.y >= upper - 0.5, `label whole: ${at}`);
      else
        assert.ok(
          near(fieldBottom, lower),
          `as much label as fits, the field on the bar: ${at}`,
        );
    });
});

describe("on-the-spot sheet's first tap with the keyboard up (#930)", () => {
  // The iPhone 17, offline and online, at 2.643× and 1×, Breakdown and
  // Safety: the first tap on Create and start only put the keyboard away,
  // and a second tap started the work. The sheet's Modal sits in the shell's
  // body scroll view in React's tree, and that scroll view took the tap.
  it("finds the scroll views the sheet is drawn in", () => {
    assert.equal(scrollsAround().length, 1, "PhoneShell's body");
  });

  for (const platform of ["ios", "android"] as const)
    for (const fontScale of [1, Math.max(...scales[platform])])
      for (const form of forms)
        for (const offline of [true, false]) {
          const at = `${form} on ${platform} at ${fontScale}×, ${offline ? "offline" : "online"}`;
          it(`starts the work on the first tap: ${at}`, () => {
            const s = scene(platform, fontScale, form, { offline });
            fill(s);
            s.focus(copy.problem);
            s.keyboardUp();
            s.tap(copy.start);
            assert.equal(s.starts.length, 1, "one start from one tap");
            assert.equal(s.closed(), 1, "the sheet closes");
          });
        }
});

describe("on-the-spot sheet with the keyboard down (#930)", () => {
  for (const c of cases)
    it(`pins the bar over the safe area and the body clears it: ${name(c)}`, () => {
      const s = scene(c.platform, c.fontScale, c.form, {
        offline: true,
        running: ["WO-0007"],
      });
      s.press(copy.start);
      s.keyboardUp();
      const drawn = s.keyboardDown();
      const phone = phones[c.platform];
      const m = measure(s, drawn);
      assert.ok(near(m.frames.bar.y + m.frames.bar.height, phone.height));
      const button = s.at(m.button);
      assert.ok(
        button.y + button.height <= phone.height - phone.bottomInset + 0.5,
        "the button above the home indicator",
      );
      assert.ok(m.lastAtEnd <= m.frames.bar.y + 0.5, "the body clears the bar");
    });
});

describe("on-the-spot sheet keeps its form rules (#930)", () => {
  for (const platform of ["ios", "android"] as const)
    for (const fontScale of [1, Math.max(...scales[platform])])
      for (const form of forms) {
        const at = `${form} on ${platform} at ${fontScale}×`;
        it(`shows the inline required errors and starts nothing: ${at}`, () => {
          const s = scene(platform, fontScale, form);
          const drawn = s.press(copy.start);
          for (const words of [
            copy.pickAsset,
            copy.titleLength,
            copy.urgencyRequired,
          ])
            assert.ok(textOf(drawn, words), words);
          assert.equal(s.starts.length, 0);
          assert.equal(s.closed(), 0);
        });

        it(`shows the save error, stays open and starts again: ${at}`, () => {
          const s = scene(platform, fontScale, form, {
            start: () => ({ ok: false }),
          });
          fill(s);
          const drawn = s.press(copy.start);
          const failed = textOf(drawn, copy.saveFailed);
          assert.ok(failed);
          const bar = s.at(partsOf(drawn).bar);
          const f = s.at(failed);
          assert.ok(f.y >= bar.y && f.y + f.height <= bar.y + bar.height);
          assert.equal(s.closed(), 0);
          s.press(copy.start);
          assert.equal(s.starts.length, 2);
        });

        it(`starts offline on this phone and closes: ${at}`, () => {
          const s = scene(platform, fontScale, form, { offline: true });
          assert.ok(textOf(s.show(), copy.offline));
          fill(s);
          s.press(copy.start);
          assert.deepEqual(s.starts, [
            {
              asset_id: asset.id,
              location_id: asset.location_id,
              title: "Belt slipping on the drive",
              urgency: "high",
              work_type: form,
              machine_stopped: false,
            },
          ]);
          assert.equal(s.closed(), 1);
        });
      }
});
