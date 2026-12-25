import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DetentSheetHandle } from "../src/shell/DetentSheet";
import { type Platform, reportScene } from "./report-problem-scene.ts";

// #1362: `Review draft` in Ask Hum put the sheet away and opened the form in
// one step. iPhone refuses a window over one that is still leaving, and an
// empty one stayed over the app. What a sheet leaves for now opens once the
// sheet's own window has gone. Android never says when a window has gone, and
// opens another over it at any time.

const platforms: Platform[] = ["ios", "android"];

function sheetOn(
  platform: Platform,
  over: { mayClose?: () => boolean; reduceMotion?: boolean } = {},
) {
  const did: string[] = [];
  const sheet: { current: DetentSheetHandle | null } = { current: null };
  const scene = reportScene({
    platform,
    fontScale: 1,
    reduceMotion: over.reduceMotion ?? false,
    file: "../test/sheet-leaves-first-probe.tsx",
    name: "LeavingSheet",
    props: {
      sheet,
      mayClose: over.mayClose,
      closing: { current: () => did.push("closed") },
    },
  });
  scene.show();
  return {
    did,
    scene,
    leave(next?: string) {
      assert.ok(sheet.current);
      if (next === undefined) sheet.current.dismiss();
      else sheet.current.dismiss(() => did.push(next));
      return scene.show();
    },
  };
}

describe("a sheet that leaves for another window", () => {
  it("opens it on an iPhone once its own window has gone, once", () => {
    for (const reduceMotion of [false, true]) {
      const { did, scene, leave } = sheetOn("ios", { reduceMotion });
      leave("the form opens");
      assert.deepEqual(did, [], "its window is still up");
      scene.windowGone();
      assert.deepEqual(did, ["closed", "the form opens"]);
    }
  });

  it("opens it on Android as soon as the sheet is down", () => {
    const { did, leave } = sheetOn("android");
    leave("the form opens");
    assert.deepEqual(did, ["closed", "the form opens"]);
  });

  it("closes at once when nothing waits for it", () => {
    for (const platform of platforms) {
      const { did, leave } = sheetOn(platform);
      leave();
      assert.deepEqual(did, ["closed"], platform);
    }
  });

  it("opens nothing when it may not close", () => {
    for (const platform of platforms) {
      const { did, scene, leave } = sheetOn(platform, {
        mayClose: () => false,
      });
      leave("the form opens");
      assert.deepEqual(did, [], platform);
      assert.throws(() => scene.windowGone(), /still up/, platform);
    }
  });

  it("keeps to the first way it was put away", () => {
    for (const platform of platforms) {
      const put = sheetOn(platform);
      put.leave();
      put.leave("the form opens");
      assert.deepEqual(put.did, ["closed"], platform);
    }
    const { did, scene, leave } = sheetOn("ios");
    leave("the form opens");
    leave("the job opens");
    scene.windowGone();
    assert.deepEqual(did, ["closed", "the form opens"]);
  });

  it("closes as its owner means it once it is down, not as at the press", () => {
    // Close out saves at the press, and closing saves what isn't saved yet.
    for (const platform of platforms) {
      const did: string[] = [];
      const sheet: { current: DetentSheetHandle | null } = { current: null };
      const landed: (() => void)[] = [];
      const closing = { current: () => did.push("saved again") };
      const scene = reportScene({
        platform,
        fontScale: 1,
        file: "../test/sheet-leaves-first-probe.tsx",
        name: "LeavingSheet",
        props: { sheet, closing },
        more: { scheduleOnRN: (run: () => void) => landed.push(run) },
      });
      scene.show();
      assert.ok(sheet.current);
      sheet.current.dismiss(() => did.push("the form opens"));
      closing.current = () => did.push("closed");
      scene.show();
      for (const run of landed) run();
      scene.show();
      if (platform === "ios") scene.windowGone();
      assert.deepEqual(did, ["closed", "the form opens"], platform);
    }
  });
});
