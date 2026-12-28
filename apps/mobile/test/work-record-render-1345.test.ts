import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { spokenText, workOrderStatusLabels } from "@hum/session";
import {
  humTheme,
  type NativePlatform,
  phoneSizes,
  phoneType,
} from "@hum/tokens";
import { agentRow } from "../src/agents/copy.ts";
import {
  buttonLook,
  dotsAtLineEnd,
  dottedText,
  lockedButton,
} from "../src/primitives.ts";
import { screenMargin, wholeWordScale } from "../src/shell/layout.ts";
import type { SyncState } from "../src/shell/sync.ts";
import {
  checklistCopy,
  recordPageCopy,
  workOrderCopy,
} from "../src/work-orders/copy.ts";
import {
  type CheckLine,
  steadyOrder,
} from "../src/work-orders/readiness-lines.ts";
import {
  type RecordFact,
  recordBarControls,
  recordBarFit,
} from "../src/work-orders/record-view.ts";
import { statusLook } from "../src/work-orders/status-color.ts";
import { stage, styleOf } from "./draw-part.ts";
import { looks } from "./phone-screen.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// Draws the record's pieces from their shipped source.

const platforms = ["ios", "android"] as const;
const synced: SyncState = { kind: "synced", ago: "just-now" };

interface Look {
  platform?: NativePlatform;
  fontScale?: number;
  width?: number;
  sync?: SyncState;
}

function mounted(
  file: string,
  name: string,
  { platform = "ios", fontScale = 1, width = 358, sync = synced }: Look = {},
) {
  const shell = {
    platform,
    scheme: "light",
    fontScale,
    motion: { pressScale: 0.97 },
    colors: humTheme.light,
  };
  // The kits import React's list helpers, which the harness has none of.
  const Children = {
    toArray: (c: unknown): unknown[] =>
      Array.isArray(c) ? c.flatMap(Children.toArray) : c ? [c] : [],
  };
  return mount(
    { platform, fontScale, width, sync },
    file,
    name,
    {
      t,
      words: workOrderCopy,
      workOrderCopy,
      recordCopy: recordPageCopy,
      checklistCopy,
      workOrderStatusLabels,
      statusLook,
      steadyOrder,
      recordBarControls,
      buttonLook,
      lockedButton,
      buttonWidth: 108,
      dotsAtLineEnd,
      dottedText,
      spokenText,
      screenMargin,
      wholeWordScale,
      unbroken: (text: string) => text,
      Children,
      Fragment: "Fragment",
      isValidElement: (c: unknown) => typeof c === "object" && c !== null,
      useShell: () => ({ ...shell, type: phoneType[platform] }),
      // Measured at the size it asks for, not the role's.
      HumText: (p: Record<string, unknown>) =>
        h("HumText", { ...p, style: [p.text, p.style] }),
      LargeTitle: (p: Record<string, unknown>) =>
        h("HumText", {
          type: "body",
          children: p.text,
          style: phoneType[platform].recordTitle,
        }),
      // The icon column: its own file sets the width from a constant.
      Lane: (p: { line?: number }) =>
        h("View", {
          style: { width: 24, height: (p.line ?? 22) * fontScale },
        }),
      AssetPicture: () =>
        h("View", {
          testID: "picture",
          style: {
            width: phoneSizes.machinePicture.size,
            height: phoneSizes.machinePicture.size,
          },
        }),
    },
    [
      "work-orders/blocks.tsx",
      "work-orders/step-blocks.tsx",
      "work-orders/RecordBar.tsx",
      "shell/action-button.tsx",
    ],
  );
}

type Part = Drawn["parts"][number];
const saying = (drawn: Drawn, words: string): Part => {
  const part = drawn.parts.find(
    (p) => p.type === "HumText" && [p.props.children].flat().join("") === words,
  );
  assert.ok(part, `no text "${words}"`);
  return part;
};
const says = (drawn: Drawn, words: string) =>
  drawn.parts.some(
    (p) => p.type === "HumText" && [p.props.children].flat().join("") === words,
  );
const pressing = (drawn: Drawn, label: string): Part => {
  const part = drawn.parts.find(
    (p) => p.type === "Press" && p.props.label === label,
  );
  assert.ok(part, `no button "${label}"`);
  return part;
};
const at = (part: Part) => {
  const { x, y, width, height } = frame(part.node);
  return { x, y, right: x + width, bottom: y + height, width, height };
};

const check = (
  name: CheckLine["check"],
  label: string,
  over: Partial<CheckLine> = {},
): CheckLine => ({
  check: name,
  label,
  met: false,
  icon: "lock",
  reason: `Why ${label} is not met yet, in enough words to take two lines`,
  by: null,
  note: null,
  spoken: label,
  button: {
    does: "mark",
    label: "Mark met",
    spoken: `Mark met, ${label}`,
    filled: false,
  },
  ...over,
});
const permit = check("permit_or_lockout", "Permit or lockout");
const parts = check("parts_kitted", "Parts kitted", {
  reason: "Short",
  button: {
    does: "seeParts",
    label: "See parts",
    spoken: "See parts",
    filled: false,
  },
});
const panel = (over: Record<string, unknown> = {}) => ({
  kind: "panel",
  heading: "2 checks before this can start",
  checks: [permit, parts],
  added: ["Added by Dana Reyes"],
  target: {},
  headingRef: { current: null },
  extra: () => null,
  onAct: () => {},
  onChoose: () => {},
  ...over,
});
const readiness = (look?: Look) =>
  mounted("work-orders/ReadinessPanel.tsx", "ReadinessPanel", look);

describe("the readiness panel", () => {
  it("gives every check 64 or more, and its buttons one width and right edge", () => {
    for (const platform of platforms) {
      const drawn = readiness({ platform })
        .show(() => panel())
        .at(-1) as Drawn;
      const rows = drawn.parts.filter(
        (p) => (p.type as { name?: string }).name === "CheckRow",
      );
      assert.equal(rows.length, 2);
      for (const row of rows) assert.ok(at(row).height >= 64);
      const mark = at(pressing(drawn, "Mark met, Permit or lockout"));
      const see = at(pressing(drawn, "See parts"));
      assert.equal(mark.width, see.width);
      assert.equal(mark.right, see.right);
      assert.ok(mark.height >= 48 && see.height >= 48);
    }
  });

  it("wraps a reason under its title, clear of the button", () => {
    const drawn = readiness()
      .show(() => panel())
      .at(-1) as Drawn;
    const title = at(saying(drawn, permit.label));
    const reason = at(saying(drawn, permit.reason));
    assert.equal(reason.x, title.x);
    assert.ok(reason.y >= title.bottom);
    assert.ok(reason.height > phoneType.ios.checkReason.lineHeight);
    assert.ok(
      reason.right <= at(pressing(drawn, "Mark met, Permit or lockout")).x,
    );
    // One text column down the whole panel.
    for (const words of [
      "2 checks before this can start",
      parts.label,
      workOrderCopy.chooseChecks,
      "Added by Dana Reyes",
    ])
      assert.equal(at(saying(drawn, words)).x, title.x, words);
  });

  it("puts each button under its words at large text, inside the card", () => {
    for (const platform of platforms) {
      const drawn = readiness({ platform, fontScale: 2, width: 328 })
        .show(() => panel())
        .at(-1) as Drawn;
      const button = at(pressing(drawn, "Mark met, Permit or lockout"));
      assert.ok(button.y >= at(saying(drawn, permit.reason)).bottom);
      assert.ok(button.right <= at(drawn.parts.at(-1) as Part).right);
    }
  });

  it("keeps Review above the outlined permit at double text size", () => {
    for (const platform of platforms) {
      let tapped = false;
      const drawn = readiness({ platform, fontScale: 2, width: 328 })
        .show(() =>
          panel({
            checks: [{ ...permit, button: { ...permit.button, filled: true } }],
            approval: {
              label: "Approval",
              reason: "Waiting for Sky Reed.",
              spoken: "Approval. Waiting for Sky Reed.",
            },
            approvalAction: {
              label: "Review",
              filled: true,
              onPress: () => {
                tapped = true;
              },
            },
          }),
        )
        .at(-1);
      assert.ok(drawn);
      const review = pressing(drawn, "Review");
      const mark = pressing(drawn, "Mark met, Permit or lockout");
      assert.ok(at(review).bottom <= at(mark).y);
      assert.ok(at(review).right <= at(drawn.parts.at(-1) as Part).right);
      assert.equal(
        styleOf(review).backgroundColor,
        humTheme.light.ctaPrimaryBg,
      );
      assert.equal(styleOf(mark).backgroundColor, humTheme.light.surface);
      const tap = review.props.onPress;
      assert.ok(typeof tap === "function");
      tap();
      assert.ok(tapped);
    }
  });
  it("puts the approval first, with nothing to mark (#1521)", () => {
    const reason = "Waiting for Grace Mensah since Tue 22 Dec.";
    const drawn = readiness()
      .show(() =>
        panel({
          approval: {
            label: "Approval",
            reason,
            spoken: `Approval. ${reason}`,
          },
        }),
      )
      .at(-1) as Drawn;
    assert.ok(
      at(saying(drawn, reason)).bottom <= at(saying(drawn, permit.label)).y,
    );
    assert.equal(
      at(saying(drawn, "Approval")).x,
      at(saying(drawn, permit.label)).x,
    );
    assert.equal(
      drawn.parts.filter((p) => p.type === "Press").length,
      (
        readiness()
          .show(() => panel())
          .at(-1) as Drawn
      ).parts.filter((p) => p.type === "Press").length,
    );
  });

  it("closes to one Ready row, which opens the list and keeps it open", () => {
    const met = [permit, parts].map((c) => ({ ...c, met: true, button: null }));
    const view = readiness();
    view.show(() => panel());
    const row = panel({ kind: "row", heading: null, checks: met });
    const closed = view.show(() => row).at(-1) as Drawn;
    const ready = pressing(closed, workOrderCopy.ready);
    assert.ok(at(ready).height >= 48);
    assert.ok(!says(closed, permit.label));
    assert.ok(!says(closed, workOrderCopy.chooseChecks));
    (ready.props.onPress as () => void)();
    const open = view.show(() => row).at(-1) as Drawn;
    assert.ok(says(open, permit.label));
    assert.ok(says(open, workOrderCopy.chooseChecks));
    assert.deepEqual(pressing(open, workOrderCopy.ready).props.state, {
      expanded: true,
    });
  });

  it("says No checks apply when none were chosen, with the way to choose", () => {
    const drawn = readiness()
      .show(() => panel({ kind: "row", heading: null, checks: [], added: [] }))
      .at(-1) as Drawn;
    assert.ok(says(drawn, "No checks apply"));
    assert.ok(!says(drawn, workOrderCopy.ready));
    pressing(drawn, workOrderCopy.chooseChecks);
  });
});

describe("the record's top bar", () => {
  const code = "WO-2041";
  const bar = (look: Look, pill: { label: string; word: string } | null) => {
    const { platform = "ios", fontScale = 1, width = 390 } = look;
    const fit = recordBarFit({
      platform,
      fontScale,
      width,
      code,
      pill,
      ask: false,
      more: true,
    });
    const drawn = mounted("work-orders/RecordBar.tsx", "RecordBar", {
      ...look,
      width,
    })
      .show(() => ({
        code,
        fit,
        back: { label: "Work", onPress: () => {} },
        ask: null,
        onSections: () => {},
        onMore: () => {},
      }))
      .at(-1) as Drawn;
    return { drawn, fit };
  };

  it("is 48 on iPhone and 56 on Android", () => {
    for (const platform of platforms)
      assert.equal(
        frame(bar({ platform }, null).drawn.root).height,
        phoneSizes.recordBar[platform],
      );
  });

  it("centres the ID on iPhone and puts it beside Back on Android", () => {
    for (const platform of platforms) {
      const { drawn, fit } = bar({ platform }, null);
      assert.equal(fit.id, "bar");
      const id = at(saying(drawn, code));
      const back = at(drawn.parts.find((p) => p.type === "Press") as Part);
      const sections = at(pressing(drawn, t("mobile.assetSections.go")));
      assert.ok(id.x >= back.right && id.right <= sections.x);
      if (platform === "ios")
        assert.ok(Math.abs((id.x + id.right) / 2 - 195) <= 1);
      else assert.ok(id.x - back.right <= 8);
    }
  });

  it("leaves the ID to the title at large text", () => {
    const { drawn, fit } = bar({ fontScale: 1.5 }, null);
    assert.equal(fit.id, "title");
    assert.ok(!says(drawn, code));
  });
});

describe("the record's top", () => {
  const title = (code: { text: string; given: boolean } | null) =>
    mounted("work-orders/RecordTop.tsx", "RecordTitle")
      .show(() => ({
        code,
        title: "Replace the drive belt",
        titleRef: { current: null },
        status: "scheduled",
        note: "· P2 · Line 3",
      }))
      .at(-1) as Drawn;

  it("draws the ID above the title only when the bar can't", () => {
    const above = title({ text: "WO-2041", given: true });
    assert.ok(
      at(saying(above, "WO-2041")).bottom <=
        at(saying(above, "Replace the drive belt")).y,
    );
    assert.ok(!says(title(null), "WO-2041"));
  });

  it("draws the program whose words the title is under it (#1475)", () => {
    for (const look of looks) {
      const drawn = stage("work-orders/RecordTop.tsx", "RecordTitle", {
        ...look,
        extra: {
          agentRow,
          workOrderStatusLabels,
          unbroken: (text: string) => text,
        },
        more: ["agents/ui.tsx", "asset-types/ui.tsx"],
      });
      const top = (by?: object) =>
        drawn({
          code: null,
          title: "Outfeed bearing is hot",
          by,
          titleRef: { current: null },
          status: "approved",
          note: "· P3",
        });
      const named = top({ agent_name: "Line Watch", kind: "integration" });
      saying(named, "Integration");
      const name = saying(named, "Line Watch");
      assert.equal(name.props.lines, undefined);
      assert.ok(at(name).right <= 390.5 && at(name).height > 0);
      assert.ok(!says(top(), "Integration") && !says(top(), "Line Watch"));
    }
  });

  const machine = (
    over: Record<string, unknown>,
    type: { drawing: null } | null,
    look?: Look,
  ) =>
    mounted("work-orders/RecordTop.tsx", "MachinePanel", look)
      .show(() => ({
        asset: {
          id: "a-1",
          name: "Conveyor drive, infeed end",
          code: "C-14",
          ...over,
        },
        type,
      }))
      .at(-1) as Drawn;
  const pictured = (drawn: Drawn) =>
    drawn.parts.find((p) => p.props.testID === "picture");

  it("puts the approval on its own line under the status (#1521)", () => {
    const drawn = mounted("work-orders/RecordTop.tsx", "RecordTitle")
      .show(() => ({
        code: null,
        title: "Replace the infeed gearbox",
        titleRef: null,
        status: "scheduled",
        note: "Wed 23 Dec",
        approval: {
          icon: "approval",
          label: "Waiting for approval",
          tone: "amber",
          note: "as of 07:50",
          spoken: "Waiting for approval from Grace Mensah, as of 07:50",
        },
      }))
      .at(-1) as Drawn;
    const said = drawn.parts.find((p) =>
      String(p.props.accessibilityLabel).includes("from Grace Mensah, as of"),
    );
    assert.ok(said);
    const [status, approval] = drawn.parts.filter(
      (p) => (p.type as { name?: string }).name === "StatusLine",
    );
    assert.equal(status?.props.label, workOrderStatusLabels.scheduled);
    assert.equal(approval?.props.note, "as of 07:50");
    assert.ok(at(said).y >= at(status as Part).bottom);
  });

  it("pictures the machine, or closes to a plain row with nothing to show", () => {
    const drawn = machine({}, { drawing: null });
    const picture = pictured(drawn);
    assert.ok(picture);
    assert.ok(
      at(saying(drawn, "Conveyor drive, infeed end")).x > at(picture).right,
    );
    const plain = machine({}, null);
    assert.equal(pictured(plain), undefined);
    saying(plain, "C-14");
  });

  it("shortens a route's due day on screen and says the whole date", () => {
    const row = mounted("work-orders/RecordTop.tsx", "PlaceRow")
      .show(() => ({
        text: "Route · Boiler house · Due Wed 23",
        spoken: "Route · Boiler house · Due Wed 23 Dec",
      }))
      .at(-1) as Drawn;
    const line = saying(row, "Route\u00a0· Boiler house\u00a0· Due Wed 23");
    assert.equal(
      line.props.accessibilityLabel,
      spokenText("Route · Boiler house · Due Wed 23 Dec"),
    );
  });

  it("puts the machine's name under its picture at large text", () => {
    const drawn = machine({}, { drawing: null }, { fontScale: 2, width: 328 });
    const picture = pictured(drawn);
    assert.ok(picture);
    assert.ok(
      at(saying(drawn, "Conveyor drive, infeed end")).y >= at(picture).bottom,
    );
  });

  it("makes a fact smaller before it splits its longest word", () => {
    const words = "Not scheduled yet";
    const drawn = mounted("work-orders/RecordTop.tsx", "RecordFacts", {
      fontScale: 3.1,
    })
      .show(() => ({
        facts: [
          {
            id: "day",
            icon: "calendar",
            text: words,
            sub: null,
            tone: "plain",
            spoken: words,
            opens: "planSection",
          },
        ],
        onOpen: () => {},
      }))
      .at(-1) as Drawn;
    const { maxScale } = saying(drawn, words).props as { maxScale: number };
    assert.ok(maxScale >= 2 && maxScale < 3.1, `${maxScale}`);
  });

  it("keeps the facts on one text column, with a full target where one opens", () => {
    const fact = (over: Partial<RecordFact>): RecordFact => ({
      id: "where",
      icon: "pin",
      text: "Plant 1, Line 3",
      sub: null,
      tone: "plain",
      spoken: "Location, Plant 1, Line 3",
      opens: null,
      ...over,
    });
    for (const platform of platforms) {
      const drawn = mounted("work-orders/RecordTop.tsx", "RecordFacts", {
        platform,
      })
        .show(() => ({
          facts: [
            fact({}),
            fact({
              id: "lead",
              text: "Dana Reyes",
              sub: "With Sam Okafor",
              spoken: "Lead, Dana Reyes",
              opens: "plan",
            }),
            fact({
              id: "priority",
              text: "P2",
              spoken: "P2",
              opens: "priority",
            }),
          ],
          onOpen: () => {},
        }))
        .at(-1) as Drawn;
      const x = at(saying(drawn, "Plant 1, Line 3")).x;
      assert.equal(at(saying(drawn, "Dana Reyes")).x, x);
      assert.equal(at(saying(drawn, "With Sam Okafor")).x, x);
      const row = at(saying(drawn, "Plant 1, Line 3"));
      assert.ok(row.x > 24, "words sit after the icon column");
      for (const label of ["Lead, Dana Reyes", "P2"])
        assert.ok(
          at(pressing(drawn, label)).height >=
            phoneSizes.fact.tappable[platform],
          label,
        );
    }
  });
});

describe("Next step while your timer runs", () => {
  const sentence = "Step 3 of 8: Check the belt tension";
  const goTo = `${sentence}. ${checklistCopy.goToStep(3)}`;
  const taps: string[] = [];
  const card = (over: Record<string, unknown> = {}, look: Look = {}) => {
    taps.length = 0;
    return mounted("work-orders/RecordTop.tsx", "NextStepCard", look)
      .show(() => ({
        sentence,
        lifted: true,
        jump: { number: 3, open: () => taps.push("step") },
        timer: { elapsed: "1 h 20 min", onStop: () => taps.push("stop") },
        ...over,
      }))
      .at(-1) as Drawn;
  };
  const inside = (part: Part, words: Part) => {
    const [box, text] = [at(part), at(words)];
    return text.y >= box.y && text.bottom <= box.bottom;
  };

  it("puts the time and Stop timer on one line under the sentence", () => {
    for (const platform of platforms) {
      const drawn = card({}, { platform });
      const time = saying(drawn, "1 h 20 min");
      const stop = pressing(drawn, "Stop timer");
      assert.equal(time.props.tabular, true);
      assert.ok(at(saying(drawn, sentence)).bottom <= at(stop).y);
      assert.ok(inside(stop, time));
      assert.ok(at(time).right < at(stop).x);
      assert.equal(at(stop).height, 48);
      assert.equal(at(stop).right, 358 - phoneSizes.panel.padding - 1);
    }
  });

  it("keeps the time and the button outside the sentence's own tap", () => {
    for (const platform of platforms) {
      const drawn = card({}, { platform });
      const step = pressing(drawn, goTo);
      assert.ok(inside(step, saying(drawn, sentence)));
      assert.ok(!inside(step, saying(drawn, "1 h 20 min")));
      assert.ok(at(step).height >= phoneSizes.target[platform]);
      (step.props.onPress as () => void)();
      (pressing(drawn, "Stop timer").props.onPress as () => void)();
      assert.deepEqual(taps, ["step", "stop"]);
    }
  });

  it("says the time without reading out each minute", () => {
    const drawn = card();
    const spoken = drawn.parts.find(
      (p) => p.props.accessibilityLabel === "Timer running, 1 h 20 min",
    );
    assert.ok(spoken);
    assert.equal(spoken.props.accessibilityLiveRegion, undefined);
    assert.equal(
      saying(drawn, "1 h 20 min").props.accessibilityLiveRegion,
      undefined,
    );
  });

  it("puts the button under the time at full width at large text", () => {
    const drawn = card({}, { fontScale: 2 });
    const stop = at(pressing(drawn, "Stop timer"));
    assert.ok(at(saying(drawn, "1 h 20 min")).bottom <= stop.y);
    assert.equal(stop.width, 358 - 2 * (phoneSizes.panel.padding + 1));
  });

  it("shows neither when the timer isn't this person's to stop", () => {
    const drawn = card({ timer: null });
    assert.ok(says(drawn, sentence));
    assert.ok(!drawn.parts.some((p) => p.props.label === "Stop timer"));
  });
});
