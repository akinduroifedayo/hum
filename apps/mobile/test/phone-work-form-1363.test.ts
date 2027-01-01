import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { spacing } from "@hum/tokens";
import * as fieldLook from "../src/auth/look.ts";
import { screenMargin } from "../src/shell/layout.ts";
import { followUpProblem } from "../src/work-orders/checklist.ts";
import { workOrderCopy as words } from "../src/work-orders/copy.ts";
import * as model from "../src/work-orders/model.ts";
import { platforms, stage, styleOf } from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The form that makes or changes a work order on phones (#1363): `Create` goes
// to the first field with something to fix, and the title stands in a row of
// its own, clear of a long `Raise follow-up work order`.

const { labourCopy, urgencyLabels, urgencyLines } = session;
const none = () => {};
const pump = {
  id: "a1",
  name: "Feed pump",
  code: "PMP-01",
  state: "in_service",
  location_id: "l1",
  criticality: null,
};
const job = {
  id: "w1",
  code: "WO-1046",
  title: "Pump leaks at the seal",
  asset_id: "a1",
  location_id: "l1",
};

const OptionSheet = () => h("View");
const TextInput = (props: Record<string, unknown>) =>
  h("View", { ...props, style: props.style });

function form(
  look: { platform?: "ios" | "android"; fontScale?: number } = {},
  props: Record<string, unknown> = {},
) {
  const made: unknown[] = [];
  const went: unknown[] = [];
  const show = stage("work-orders/WorkOrdersScreen.tsx", "WorkOrderForm", {
    ...look,
    more: [
      "pms/problem-focus.ts",
      "work-orders/step-blocks.tsx",
      "sites/ui.tsx",
      "auth/ui.tsx",
      "asset-types/ui.tsx",
      "asset-types/TypeScreen.tsx",
    ],
    extra: {
      ...session,
      ...model,
      ...fieldLook,
      followUpProblem,
      useFormLook: () => fieldLook.formLook(false),
      t,
      words,
      useBottomInset: () => 34,
      KeyboardRoom: "View",
      Modal: "View",
      TextInput,
      OptionSheet,
      Keyboard: { dismiss: none },
      RevealField: { current: none },
      AccessibilityInfo: {
        sendAccessibilityEvent: (node: { name: string }) =>
          went.push(`reader at ${node.name}`),
      },
      SheetScrollView: ({
        ref,
        contentContainerStyle: style,
        children,
      }: Record<string, unknown>) =>
        h("View", { testID: "body", scroll: ref, style, children }),
    },
  });
  const data = {
    assets: [pump],
    places: [],
    subTypes: [],
    prioritySetting: session.defaultPrioritySetting,
    may: () => true,
    create: (input: unknown) => {
      made.push(input);
      return { ok: true, id: "w9" };
    },
    edit: (...edit: unknown[]) => {
      made.push(edit);
      return { ok: true };
    },
  };
  const all = {
    data: {},
    order: null,
    onCancel: none,
    onSaved: none,
    ...props,
  };
  Object.assign(all.data, { ...data, ...(props.data as object) });
  const draw = (): Drawn => {
    const drawn = show(all);
    const body = drawn.parts.find((p) => p.props.testID === "body");
    assert.ok(body, "the form scrolls");
    const scroll = body.props.scroll as { current: unknown };
    if (scroll)
      scroll.current = {
        getInnerViewRef: () => body,
        scrollTo: ({ y }: { y: number }) => went.push(y),
      };
    for (const part of drawn.parts) {
      if (typeof part.props.ref !== "function") continue;
      // A part of ours passes its ref on to the view it draws.
      if (typeof part.type === "function" && part.type !== TextInput) continue;
      const name = String(part.props.accessibilityLabel ?? part.props.label);
      part.props.ref({
        name,
        focus: () => went.push(name),
        measureLayout: (_: unknown, done: (x: number, y: number) => void) =>
          done(0, frame(part.node).y - frame(body.node).y),
      });
    }
    return drawn;
  };
  const press = (label: string) => {
    const part = draw().parts.find(
      (p) => p.type === "Press" && p.props.label === label,
    );
    assert.ok(part, `no ${label}`);
    (part.props.onPress as () => void)();
    return draw();
  };
  const type = (label: string, value: string) => {
    const part = draw().parts.find(
      (p) => p.type === TextInput && p.props.accessibilityLabel === label,
    );
    assert.ok(part, `no ${label}`);
    (part.props.onChangeText as (text: string) => void)(value);
    return draw();
  };
  /** Where a field's row starts on the page, less the room left over it. */
  const above = (label: string) => {
    const drawn = draw();
    const body = drawn.parts.find((p) => p.props.testID === "body");
    const part = drawn.parts.find(
      (p) => (p.props.accessibilityLabel ?? p.props.label) === label,
    );
    assert.ok(body && part, `no ${label}`);
    return Math.max(
      0,
      frame(part.node).y - frame(body.node).y - spacing["3xl"],
    );
  };
  /** Chooses from the list a field has open. */
  const pick = (id: string) => {
    const list = draw().parts.find((p) => p.type === OptionSheet);
    assert.ok(list, "no list is open");
    (list.props.onPick as (id: string) => void)(`v:${id}`);
  };
  return { draw, press, type, pick, went, made, above };
}

const firstUrgency = `${urgencyLabels.emergency}, ${urgencyLines.emergency}`;

describe("a work order that can't be saved yet goes to what is missing", () => {
  for (const platform of platforms)
    it(`${platform}: to Urgency, low on the page, each time`, () => {
      const f = form({ platform }, { source: job });
      f.type(words.title, "Check the seal");
      const y = f.above(firstUrgency);
      assert.ok(y > 0);
      f.press(words.raiseFollowUp);
      f.press(words.raiseFollowUp);
      const there = [y, `reader at ${firstUrgency}`];
      assert.deepEqual(f.went, [...there, ...there]);
      assert.deepEqual(f.made, []);
      f.press(firstUrgency);
      f.press(words.raiseFollowUp);
      assert.equal(f.went.length, 4);
      assert.equal(f.made.length, 1);
    });

  it("to the first one down the page, with the cursor in a field to type in", () => {
    const f = form();
    const goes = () => {
      f.went.length = 0;
      f.press(words.create);
      return f.went.at(-1);
    };
    const long = "x".repeat(5000);
    f.press(firstUrgency);
    f.press("4");
    f.type(words.problemOptional, long);
    f.type(labourCopy.overrideLabel, "some");
    f.type(labourCopy.crewSize, "two");
    f.type(words.hoursLabel, "long");
    assert.equal(goes(), "reader at Asset: Choose an asset");
    f.press("Asset: Choose an asset");
    f.pick("a1");
    const mended: [label: string, text: string][] = [
      [words.title, "Check the seal"],
      [words.hoursLabel, "2"],
      [labourCopy.crewSize, "2"],
      [labourCopy.overrideLabel, "3"],
      [words.reason, "The line is down"],
      [words.problemOptional, "It drips"],
    ];
    for (const [label, text] of mended) {
      assert.equal(goes(), label);
      f.type(label, text);
    }
    assert.deepEqual(f.made, []);
    goes();
    assert.deepEqual(f.went, []);
    assert.equal(f.made.length, 1);
  });

  it("to the place, on a work order that is on one", () => {
    const f = form();
    f.press(words.aLocation);
    f.press(words.create);
    assert.equal(f.went.at(-1), `reader at Location: ${words.chooseLocation}`);
  });
});

it("the form is left without saving by Cancel, or Android's close", () => {
  for (const [platform, label] of [
    ["ios", words.cancel],
    ["android", words.close],
  ] as const) {
    let left = 0;
    const f = form({ platform }, { onCancel: () => left++ });
    f.press(label);
    assert.deepEqual([left, f.made], [1, []], platform);
  }
});

it("raises nothing for a step someone answered while the form was open (#1701)", () => {
  const step = "s1";
  const checklist = {
    steps: [{ id: step, kind: "pass_fail", title: "Guard in place" }],
    results: [
      {
        id: "r1",
        step_id: step,
        work_order_id: "w1",
        value: { kind: "pass_fail", outcome: "fail" },
        recorded_at: "2026-12-07T15:52:00.000Z",
        sync_seq: 1,
      },
    ],
    responses: [] as unknown[],
    removed: [],
  };
  const f = form(
    {},
    {
      source: job,
      checklistFollowUp: {
        follow_up_of: "w1",
        follow_up_step_id: step,
        asset_id: "a1",
        location_id: "l1",
        work_type: "corrective",
        title: "Refit guard",
        description: "It was off",
        line: "Prefilled with step 1",
      },
      data: { orders: [], checklist: { read: () => checklist } },
    },
  );
  f.press(firstUrgency);
  checklist.responses.push({
    id: "d1",
    work_order_id: "w1",
    result_id: "r1",
    step_id: step,
    kind: "no_action",
    linked_work_order_id: null,
    reason: "Cleaned and refitted",
    decided_at: "2026-12-07T16:00:00.000Z",
    decided_by_name: "Sam Kim",
    created_at: "2026-12-07T16:00:00.000Z",
  });
  const said = JSON.stringify(
    f.draw().parts.map((p) => p.type === "HumText" && p.props.children),
  );
  assert.ok(said.includes(words.why.stepDecided), said);
  const save = f
    .draw()
    .parts.find(
      (p) => p.type === "Press" && p.props.label === words.raiseFollowUp,
    );
  assert.deepEqual(
    [save?.props.state, save?.props.onPress],
    [{ disabled: true }, undefined],
  );
  assert.deepEqual(f.made, []);
  assert.ok(
    f.draw().parts.some((p) => p.props.value === "Refit guard"),
    "what was typed stays",
  );
});

describe("the form's title", () => {
  const rows = (
    look: Parameters<typeof form>[0],
    props: Record<string, unknown>,
    title: string,
    act: string,
  ) => {
    const { parts } = form(look, props).draw();
    const heading = parts.findIndex(
      (p) => p.type === "HumText" && p.props.children === title,
    );
    const button = parts.findIndex(
      (p) => p.type === "Press" && p.props.label === act,
    );
    const cancel = parts.find(
      (p) =>
        p.type === "Press" &&
        p.props.label ===
          (look?.platform === "ios" ? words.cancel : words.close),
    );
    assert.ok(parts[heading] && parts[button] && cancel);
    return {
      heading: frame(parts[heading].node),
      margin: styleOf(parts[heading]).paddingHorizontal,
      cancel: frame(cancel.node),
      button: frame(parts[button].node),
      first: heading < button,
    };
  };

  for (const platform of platforms)
    for (const fontScale of [1, 2])
      it(`${platform} at ${fontScale}: has the sheet's width, under the buttons`, () => {
        for (const [props, title, act] of [
          [{ source: job }, words.followUpTitle, words.raiseFollowUp],
          [{}, words.newTitle, words.create],
          [{ order: job }, words.editTitle("WO-1046"), words.save],
        ] as const) {
          const { heading, margin, cancel, button, first } = rows(
            { platform, fontScale },
            props,
            title,
            act,
          );
          assert.ok(heading.y >= button.y + button.height, title);
          assert.ok(button.x + button.width <= 390, act);
          assert.equal(heading.width, 390, title);
          assert.equal(margin, screenMargin, title);
          assert.ok(cancel.x + cancel.width <= button.x, "side by side");
          assert.ok(button.x + button.width >= 390 - screenMargin, act);
          assert.equal(cancel.y, button.y);
          assert.ok(first, "a screen reader hears it before the buttons");
        }
      });
});
