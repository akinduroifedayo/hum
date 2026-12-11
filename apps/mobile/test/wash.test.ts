import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nativeWash } from "@hum/tokens";
import { tabRootWashed, washSvgStops } from "../src/shell/wash.ts";

describe("page wash on phones (#858)", () => {
  const root = {
    assetDetailOpen: false,
    inboxPushed: false,
    requestPushed: false,
  };

  it("washes every main tab's root but Scan's camera (#857)", () => {
    for (const tab of [
      "home",
      "work",
      "requests",
      "inbox",
      "assets",
      "more",
    ] as const)
      assert.equal(tabRootWashed({ tab, ...root }), true, tab);
    assert.equal(tabRootWashed({ tab: "scan", ...root }), false);
  });

  it("keeps assets, locations, Inbox details and an open request on the plain ground", () => {
    assert.equal(
      tabRootWashed({ tab: "assets", ...root, assetDetailOpen: true }),
      false,
    );
    assert.equal(
      tabRootWashed({ tab: "inbox", ...root, inboxPushed: true }),
      false,
    );
    assert.equal(
      tabRootWashed({ tab: "requests", ...root, requestPushed: true }),
      false,
    );
  });

  for (const scheme of ["light", "dark"] as const) {
    it(`${scheme}: the gradient runs from the top stop to nothing at the wash's height`, () => {
      const wash = nativeWash(scheme);
      const stops = washSvgStops(wash);
      assert.deepEqual(
        stops.map((s) => s.offset * wash.height),
        wash.stops.map((s) => s.at),
      );
      assert.equal(stops[0]?.offset, 0);
      assert.equal(stops.at(-1)?.offset, 1);
      assert.equal(stops.at(-1)?.opacity, 0);
      assert.deepEqual(
        stops.map((s) => s.opacity),
        wash.stops.map((s) => s.alpha),
      );
    });
  }
});
