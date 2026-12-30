import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { moveMetaOf } from "../src/work-orders/model.ts";
import { platforms, stage } from "./draw-part.ts";
import { heard, tap } from "./phone-requests-1358-draw.ts";
import { device, slot } from "./phone-screen.ts";
import { h } from "./render-bar.ts";

// #1363: Change status, then Complete, did nothing on an iPhone. Close out
// opened its window while the status one was still closing.

type Props = Record<string, unknown>;

/** Change status on a work order in progress, and what the page is told. */
function statusOn(
  platform: (typeof platforms)[number],
  held = false,
  approvalStop?: string,
) {
  const did: string[] = [];
  let window: Props = {};
  const show = stage("work-orders/WorkOrdersScreen.tsx", "MoveSheet", {
    platform,
    more: ["shell/window-leave.ts"],
    extra: {
      ...device,
      t,
      words: workOrderCopy,
      codeOf: ({ code }: { code: string }) => code,
      sheetLayout: () => ({ detent: "fit", cancel: "bottom" }),
      wholeWordScale: () => 1,
      startMoveNotice: () => held && { kind: "blocked", text: "" },
      workOrderStatusIcon: {},
      moveMetaOf,
      Group: slot(),
      Icon: slot(),
      TextButton: slot(),
      Modal: (props: Props) => {
        window = props;
        return h("View", props.visible === false ? {} : props);
      },
    },
  });
  const draw = () =>
    show({
      order: {
        id: "1",
        code: "WO-0010",
        status: "in_progress",
        status_since: "2026-12-24T09:00:00.000Z",
        readiness: null,
      },
      rows: [
        { kind: "start", to: "in_progress", label: "Start", effect: "" },
        { kind: "complete", to: "completed", label: "Complete", effect: "" },
      ],
      note: null,
      approvalStop,
      timeZone: "UTC",
      onPick: ({ kind }: { kind: string }) => did.push(kind),
      onPutOnHold: () => did.push("hold"),
      onClose: () => did.push("closed"),
    });
  return { did, draw, window: () => window };
}

describe("a status picked on a work order", () => {
  for (const platform of platforms)
    for (const [label, told] of [
      ["Complete", "complete"],
      ["Put on hold", "hold"],
    ] as const)
      it(`${platform}: ${label} opens once the list has gone`, () => {
        const { did, draw, window } = statusOn(platform);
        const drawn = draw();
        const row = heard(drawn).find((said) => said.includes(label));
        assert.ok(row, heard(drawn).join(" | "));
        tap(drawn, row.replace(/^\[|\]$/g, ""));
        draw();
        if (platform === "ios") {
          assert.equal(window().visible, false);
          assert.deepEqual(did, []);
          (window().onDismiss as () => void)();
        }
        assert.deepEqual(did, ["closed", told]);
      });

  it("reviews a held start in the same sheet, which stays up", () => {
    for (const platform of platforms) {
      const { did, draw, window } = statusOn(platform, true);
      const drawn = draw();
      const row = heard(drawn).find((said) => said.includes("Start"));
      assert.ok(row);
      tap(drawn, row.replace(/^\[|\]$/g, ""));
      draw();
      assert.deepEqual(did, ["start"], platform);
      assert.notEqual(window().visible, false, platform);
    }
  });

  it("offers no start while its approval waits, and says who for (#1521)", () => {
    const why =
      "Can’t start yet. This is waiting for approval from Grace Mensah.";
    for (const platform of platforms) {
      const { did, draw } = statusOn(platform, false, why);
      const row = heard(draw()).find((said) => said.includes("Start"));
      assert.ok(row);
      assert.ok(row.includes(why), row);
      assert.match(row, /dimmed/);
      assert.deepEqual(did, []);
    }
  });
});
