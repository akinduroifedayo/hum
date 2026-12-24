import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { activity as activityCopy, trail } from "../src/audit/copy.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #1345: Activity's cards, comment button and kinds stand on the page's 16pt
// margins. Most pages leave them to Activity; a page that already has its own
// margins says so with `flush`.

const width = 393;
const margin = 16;

const access = {
  siteName: "Dallas Plant 02",
  timeZone: "America/Chicago",
  online: false,
};
const activity = {
  trail: null,
  load: "asking",
  older: "idle",
  local: [],
  kind: "Comments",
  thread: null,
  table: "asset",
  recordId: "a1",
  all: null,
  retry: () => {},
  setKind: () => {},
};

function row(platform: World["platform"], flush: boolean) {
  const drawn = mount(
    { platform, fontScale: 1, width, sync: { kind: "saved-on-device" } },
    "audit/ui.tsx",
    "ActivityPanel",
    {
      activityCopy,
      trail,
      kindChips: () => [],
      commentActivity: () => [],
      usePhoneCommentControls: () => ({}),
      useDelayed: () => false,
      SearchEmpty: () => h("Press"),
    },
  )
    .show(() => ({ activity, access, name: "Drive Motor", flush }))
    .at(-1) as Drawn;
  const card = drawn.parts.find((p) => p.type === "Press");
  assert.ok(card);
  const at = frame(card.node);
  return { left: at.x, right: width - at.x - at.width };
}

describe("Activity's side margins (#1345)", () => {
  for (const platform of ["ios", "android"] as const) {
    it(`${platform} keeps the page margin on a page without one`, () =>
      assert.deepEqual(row(platform, false), { left: margin, right: margin }));
    it(`${platform} adds none on a page that has its own`, () =>
      assert.deepEqual(row(platform, true), { left: 0, right: 0 }));
  }
});
