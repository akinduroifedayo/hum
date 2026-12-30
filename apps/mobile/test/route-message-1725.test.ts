import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DeviceStore } from "@hum/sync/device";
import { checklistOf, recordResult } from "../src/work-orders/checklist.ts";
import * as route from "../src/work-orders/route-run.ts";
import { jobOn } from "./close-out-race-1725.ts";
import { platforms } from "./draw-part.ts";
import { h } from "./render-bar.ts";
import {
  assetId,
  checkpointRows,
  me,
  ORDER,
  openStore,
  orderRow,
  PLACE,
  pull,
  row,
  SITE,
  uuid,
} from "./route-phone-522-samples.ts";
import {
  hiddenBecause,
  messageAboveBar,
  messageCards,
} from "./shell-over-job-1725.ts";

// A message on a route's work order clears the bottom bar of the page on top:
// the work order, All checkpoints or one checkpoint, each with a bar of its
// own height (#1725). The shipped shell, laid out on a phone 800pt tall.

const LONG =
  "Secondary packaging hall overhead reciprocating air compressor and dryer";
/** The room every page leaves over its bar. */
const GAP = 16;
const at = "2026-12-30T15:00:00.000Z";
const step = (n: number, on: number) =>
  row("checklist_step", {
    id: uuid(300 + n),
    work_order_id: ORDER,
    checkpoint_id: uuid(100 + on),
    position: n,
    section: "",
    title: `Check belt guard ${n}`,
    kind: "pass_fail",
    required: true,
  });

async function walk(platform: "ios" | "android", fontScale = 1) {
  const store: DeviceStore = openStore([
    orderRow(),
    ...checkpointRows(),
    step(1, 2),
    step(3, 4),
  ]);
  const list = (order: Parameters<typeof checklistOf>[1]) =>
    checklistOf(store, order, me);
  const job = await jobOn(
    { store },
    ORDER,
    {
      site: { id: SITE, code: "DAL2", name: "Dallas Plant 02" },
      person: me,
      people: [me],
      roles: ["Technician"],
      shell: true,
      fontScale,
      names: {
        // A window is as tall as the phone, and a page in it fills it.
        Modal: ({ visible = true, ...props }: Record<string, unknown>) =>
          visible
            ? h("View", { ...props, testID: "window", style: { height: 800 } })
            : null,
        // It adds no view of its own there; here what it holds would collapse.
        WindowCoverage: ({ children }: { children: unknown }) =>
          h("View", { style: { flex: 1 }, children }),
        StyleSheet: {
          absoluteFill: {
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
          },
          hairlineWidth: 0.5,
          flatten: (style: unknown) =>
            Object.assign({}, ...[style].flat(9).filter(Boolean)),
        },
      },
      data: () => ({
        assets: [1, 2, 3, 4].map((n) => ({
          id: assetId(n),
          name: `${LONG} ${n}`,
          code: `AC-${n}`,
          location_id: PLACE,
          parent_id: null,
        })),
        checklist: {
          read: list,
          syncFailed: false,
          retry: () => {},
          hasInboxItem: () => false,
        },
        route: {
          read: (
            order: Parameters<typeof route.routeRunOf>[1],
            checklist: Parameters<typeof route.routeRunOf>[2],
          ) => route.routeRunOf(store, order, checklist, me),
          complete: (order: route.RouteOrder, id: string) =>
            route.completeCheckpoint(store, order, list(order), id, at, me),
          skip: (order: route.RouteOrder, id: string, reason: string) =>
            route.skipCheckpoint(store, order, list(order), id, reason, at, me),
        },
      }),
    },
    platform,
  );
  await job.press("Open the job");
  return {
    job,
    says: (words: string) => job.says().some((said) => said.includes(words)),
    synced: async (...rows: Parameters<typeof pull>[1]) => {
      pull(store, rows);
      await job.refresh();
    },
    record: async (n: number) => {
      const order = { id: ORDER, site_id: SITE };
      const found = list(order).steps.find(({ id }) => id === uuid(300 + n));
      assert.ok(found);
      assert.ok(recordResult(store, order, found, { outcome: "pass" }, at).ok);
      await job.refresh();
    },
    /** Checkpoint 2 is done elsewhere, so the route goes on at 4. */
    done: async () => {
      const order = { id: ORDER, site_id: SITE } as route.RouteOrder;
      const id = uuid(102);
      assert.ok(
        route.completeCheckpoint(store, order, list(order), id, at, me).ok,
      );
      await job.refresh();
    },
    /** The one message is up, in view, and just clear of the bar on top. */
    clear: (where: string) => {
      const drawn = job.drawn();
      const [card, ...more] = messageCards(drawn);
      assert.ok(card, `${where}: a message is up`);
      assert.equal(more.length, 0, `${where}: once`);
      assert.equal(hiddenBecause(drawn, card), null, where);
      assert.equal(Math.round(messageAboveBar(drawn)), GAP, where);
    },
  };
}

for (const platform of platforms)
  describe(`a message over a route's pages, ${platform} (#1725)`, () => {
    for (const fontScale of [1, 2])
      it(`clears the next checkpoint's bar, at ${fontScale * 100}% text`, async () => {
        const { job, clear, says, record, synced, done } = await walk(
          platform,
          fontScale,
        );
        await job.press("Continue route");
        await job.pressOnTop("Complete checkpoint");
        assert.ok(says("1 required step left"), "the next one asks for a step");
        clear("checkpoint 2, a step to do");
        await record(1);
        assert.ok(!says("required step left"));
        clear("its step done");
        await synced(step(2, 2));
        assert.ok(says("1 required step left"));
        clear("another step to do");
        await job.pressOnTop("All checkpoints");
        clear("All checkpoints");
        await job.goBack();
        clear("the work order");
        await record(2);
        await done();
        await job.press("Continue route");
        assert.ok(says("1 required step left"));
        clear("checkpoint 4 from the work order");
        await job.goBack();
        clear("the work order again");
      });
  });
