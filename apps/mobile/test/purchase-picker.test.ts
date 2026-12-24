import assert from "node:assert/strict";
import { test } from "node:test";
import { at } from "./phone-purchases-1357-draw.ts";
import { heard, tap } from "./phone-requests-1358-draw.ts";

for (const platform of ["ios", "android"] as const) {
  test(`${platform} keeps the purchase choice until a new part is picked`, () => {
    const screen = at("PurchaseDraftScreen.tsx", "PurchasePicker", {
      platform,
    });
    const options = Array.from({ length: 9 }, (_, i) => ({
      id: String(i),
      label: "Bearing",
      detail: `PRT-000${i}`,
    }));
    let selected = "2";
    const draw = (disabled = false, count = 9) =>
      screen({
        title: "Part",
        options: options.slice(0, count),
        selected,
        disabled,
        choose: (id: string) => {
          selected = id;
        },
      });
    const field = "Part, Bearing · PRT-000";
    const offered = () =>
      heard(draw()).filter((line) => line.startsWith("[Bearing"));

    assert.ok(heard(draw()).includes(`[${field}2]`));
    assert.deepEqual(offered(), []);
    // With no signal it says what is chosen, and can't be opened.
    assert.deepEqual(
      heard(draw(true)).filter((line) => line.startsWith("[")),
      [],
    );
    assert.ok(heard(draw(true)).join("\n").includes("PRT-0002"));

    tap(draw(), `${field}2`);
    assert.equal(offered().length, 9);
    assert.deepEqual(
      offered().filter((line) => line.endsWith("chosen")),
      ["[Bearing, PRT-0002] chosen"],
    );
    // Android's sheet closes on a touch beside it, which has no name.
    tap(draw(), platform === "ios" ? "Cancel" : "");
    assert.deepEqual(offered(), []);
    assert.equal(selected, "2");

    tap(draw(), `${field}2`);
    tap(draw(), "Bearing, PRT-0007");
    assert.equal(selected, "7");
    assert.ok(heard(draw()).includes(`[${field}7]`));
    assert.deepEqual(offered(), []);

    // A few choices stand on the page itself.
    const few = heard(draw(false, 3)).filter((line) => line.startsWith("["));
    assert.deepEqual(
      few,
      [0, 1, 2].map((i) => `[Bearing, PRT-000${i}]`),
    );
  });
}
