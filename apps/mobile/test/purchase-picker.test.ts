import assert from "node:assert/strict";
import { test } from "node:test";
import { mount } from "./render-bar.ts";

for (const platform of ["ios", "android"] as const) {
  test(`${platform} keeps the purchase choice until a new part is picked`, () => {
    const component = mount(
      {
        platform,
        width: 390,
        fontScale: 1,
        sync: { kind: "synced", ago: "just-now" },
      },
      "parts/PurchaseDraftScreen.tsx",
      "PurchasePicker",
      {
        InfoRow: "View",
        OptionSheet: "View",
        PurchaseChoice: "View",
        Note: "View",
      },
    );
    const options = Array.from({ length: 9 }, (_, i) => ({
      id: String(i),
      label: "Bearing",
      detail: `PRT-000${i}`,
    }));
    let selected = "2";
    const render = (disabled = false, count = 9) =>
      component
        .show(() => ({
          title: "Part",
          options: options.slice(0, count),
          selected,
          disabled,
          choose: (id: string) => {
            selected = id;
          },
        }))
        .at(-1)
        ?.parts.map((p) => p.props) ?? [];
    const field = () => render().find((p) => p.label === "Part");
    const open = () => {
      const press = field()?.onPress;
      assert.equal(typeof press, "function");
      (press as () => void)();
      const picker = render().find((p) => p.title === "Part" && p.onPick);
      assert.ok(picker);
      return picker;
    };
    assert.equal(field()?.detail, "Bearing · PRT-0002");
    assert.equal(
      render(true).find((p) => p.label === "Part")?.onPress,
      undefined,
    );
    const first = open();
    assert.equal(first.selected, "2");
    (first.onClose as () => void)();
    assert.equal(selected, "2");
    (open().onPick as (id: string) => void)("7");
    assert.equal(field()?.detail, "Bearing · PRT-0007");
    assert.equal(
      render().some((p) => p.onPick),
      false,
    );
    assert.equal(render(false, 3).filter((p) => p.choose && p.label).length, 3);
    component.unmount();
  });
}
