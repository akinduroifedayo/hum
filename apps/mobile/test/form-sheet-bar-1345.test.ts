import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #1345: Android's full-screen forms keep the confirm beside the title. At
// large text the two don't fit, and "Skip checkpoint" broke inside its words.

const width = 411;
const title = "Skip checkpoint";

function bar(fontScale: number) {
  const drawn = mount(
    {
      platform: "android",
      fontScale,
      width,
      sync: { kind: "synced", ago: "just-now" },
    },
    "asset-types/ui.tsx",
    "FormSheet",
    {
      useBack: () => {},
      useBottomInset: () => 0,
      useTopInset: () => 0,
      Modal: (props: { children: unknown }) => props.children,
      KeyboardAvoidingView: () => null,
      ScrollView: () => null,
      typePage: {},
      fieldForm: {},
      Screen: (props: Record<string, unknown>) => h("View", props),
      SheetDismiss: () => h("Press", { style: { width: 48, height: 48 } }),
    },
  )
    .show(() => ({
      title,
      confirm: {
        label: title,
        disabled: false,
        busy: false,
        onPress: () => {},
      },
      onClose: () => {},
    }))
    .at(-1) as Drawn;
  const confirm = drawn.parts.find(
    (p) => p.type === "Press" && p.props.label === title,
  );
  const head = drawn.parts.find(
    (p) => p.type === "HumText" && p.props.accessibilityRole === "header",
  );
  assert.ok(confirm && head);
  return { confirm: frame(confirm.node), title: frame(head.node) };
}

describe("The bar of an Android form (#1345)", () => {
  it("keeps the confirm beside the title at standard text", () => {
    const at = bar(1);
    assert.ok(at.confirm.x >= at.title.x + at.title.width);
    assert.ok(at.confirm.y < at.title.y + at.title.height);
  });

  it("gives the title the row and the confirm its own at large text", () => {
    const at = bar(2);
    assert.ok(at.confirm.y >= at.title.y + at.title.height);
    assert.equal(at.confirm.x, 16);
    assert.equal(at.confirm.width, width - 32);
    assert.ok(at.confirm.height >= 48);
    // "checkpoint" at 200% is about 220 wide.
    assert.ok(at.title.width >= 300, `the title has ${at.title.width}`);
  });
});
