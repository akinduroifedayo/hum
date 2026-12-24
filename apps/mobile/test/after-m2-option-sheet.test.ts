import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterOptions } from "../src/shell/filter-options.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// After-M2 design review, I5: the Add sheet's white card ran to the bottom of
// the sheet under its two rows. It ends under the last one; a list too long
// for the sheet still scrolls inside it, above the home indicator.

const sheet = { width: 402, height: 812 };
const home = 34;

function open(count: number) {
  const drawn = mount(
    {
      platform: "ios",
      fontScale: 1,
      width: sheet.width,
      sync: { kind: "synced", ago: "just-now" },
    },
    "asset-types/ui.tsx",
    "OptionSheet",
    {
      useBottomInset: () => home,
      filterOptions,
      t: (key: string) => key,
      SearchField: () => h("View", { style: { height: 48 } }),
      Modal: (props: { children: unknown }) =>
        h("View", { style: sheet, children: props.children }),
      // React Native's base style for a vertical ScrollView.
      ScrollView: (props: {
        children: unknown;
        contentContainerStyle: object;
      }) =>
        h("View", {
          testID: "scroll",
          style: { flexGrow: 1, flexShrink: 1 },
          children: h("View", {
            style: { flexShrink: 0, ...props.contentContainerStyle },
            children: props.children,
          }),
        }),
      SheetDismiss: () => h("View", { style: { width: 60, height: 44 } }),
      typePage: {},
      fieldForm: {},
      shadows: {},
    },
  )
    .show(() => ({
      title: "Add",
      options: Array.from({ length: count }, (_, i) => ({
        id: `o${i}`,
        label: `Option ${i}`,
      })),
      onPick() {},
      onClose() {},
    }))
    .at(-1) as Drawn;
  const rows = drawn.parts.filter(
    (p) => p.type === "Press" && String(p.props.label).startsWith("Option"),
  );
  const scroll = drawn.parts.find((p) => p.props.testID === "scroll");
  const last = rows.at(-1);
  assert.ok(scroll && last);
  const view = frame(scroll.node);
  const row = frame(last.node);
  return { listEnd: view.y + view.height, rowEnd: row.y + row.height };
}

describe("the Add sheet's card (I5)", () => {
  it("ends under its last row on iOS", () => {
    const { listEnd, rowEnd } = open(2);
    assert.ok(Math.abs(listEnd - rowEnd) < 1, `${listEnd}, not ${rowEnd}`);
  });

  it("keeps a long list scrolling inside the sheet, clear of the home indicator", () => {
    const { listEnd, rowEnd } = open(30);
    assert.ok(rowEnd > listEnd, "the list has nothing to scroll");
    assert.ok(listEnd <= sheet.height - home, `the list ends at ${listEnd}`);
  });
});
