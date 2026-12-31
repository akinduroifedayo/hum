import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import type { DeviceStore } from "@hum/sync/device";
import { humTheme, phoneType } from "@hum/tokens";
import { checklistOf, recordResult } from "../src/work-orders/checklist.ts";
import * as route from "../src/work-orders/route-run.ts";
import { jobOn } from "./close-out-race-1725.ts";
import { platforms } from "./draw-part.ts";
import { announced } from "./phone-settings-1361-draw.ts";
import { type Drawn, everyFrame, h } from "./render-bar.ts";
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
const SAVED = new RegExp(`^${LONG} 1 .*done$`);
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

/** The one message is up, in view, and just clear of the bar on top. */
function clearIn(drawn: Drawn, where: string) {
  const [card, ...more] = messageCards(drawn);
  assert.ok(card, `${where}: a message is up`);
  assert.equal(more.length, 0, `${where}: once`);
  assert.equal(hiddenBecause(drawn, card), null, where);
  const ok = drawn.parts.find(
    (part) => part.path.startsWith(card.path) && part.props.label === "OK",
  );
  assert.ok(ok, `${where}: with its OK`);
  assert.equal(hiddenBecause(drawn, ok), null, where);
  assert.equal(Math.round(messageAboveBar(drawn)), GAP, where);
}

async function walk(
  platform: "ios" | "android",
  fontScale = 1,
  reduceMotion = false,
  keyboard = false,
  /** The job is drawn in the app's own window, as from a stop's sheet (#1734). */
  layer = false,
) {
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
        useShell: () => ({
          platform,
          scheme: "light",
          fontScale,
          reduceMotion,
          motion: { pressScale: 0.97 },
          colors: humTheme.light,
          type: phoneType[platform],
        }),
        useKeyboardShown: () => keyboard,
        ...(layer && {
          onJobLayer: (open: { kind: string } | null) => open?.kind === "page",
          LayerWindow: ({ children }: { children: unknown }) =>
            h("View", { style: { flex: 1 }, children }),
        }),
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
    clear: (where: string) => clearIn(job.drawn(), where),
  };
}

afterEach(() => {
  everyFrame.see = null;
});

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

    if (platform === "ios")
      it("shows once, over a job drawn in the app's own window", async () => {
        const { job, clear } = await walk(platform, 1, false, false, true);
        await job.press("Continue route");
        await job.pressOnTop("Complete checkpoint");
        clear("checkpoint 2");
        assert.equal(messageCards(job.drawn()).length, 1);
      });

    it("clears the bar while the keyboard is up", async () => {
      const { job, clear } = await walk(platform, 1, false, true);
      await job.press("Continue route");
      await job.pressOnTop("Complete checkpoint");
      clear("checkpoint 2");
    });

    for (const fontScale of [1, 2])
      for (const reduceMotion of [false, true])
        it(`is clear in every frame of a change of page, at ${fontScale * 100}% text${reduceMotion ? " with Reduce Motion" : ""}`, async () => {
          const { job, record, done } = await walk(
            platform,
            fontScale,
            reduceMotion,
          );
          /**
           * Presses, and checks each frame the phone could paint from when
           * `page` is up: the first is before its bar's layout event.
           */
          const eachFrame = async (
            where: string,
            page: string,
            press: () => Promise<unknown>,
          ) => {
            let frames = 0;
            let wrong: unknown = null;
            everyFrame.see = (drawn) => {
              const up = drawn.parts.findLast(
                ({ type }) =>
                  typeof type === "function" &&
                  /^(CheckpointScreen|CheckpointsScreen|RecordBar)$/.test(
                    type.name,
                  ),
              );
              const on = String(
                (up?.props.checkpoint as { id: string } | undefined)?.id ??
                  (up?.type as { name: string } | undefined)?.name,
              );
              if (on !== page) return;
              frames += 1;
              try {
                clearIn(drawn, `${where}, frame ${frames}`);
              } catch (error) {
                wrong ??= error;
              }
            };
            const said = announced.length;
            try {
              await press();
            } finally {
              everyFrame.see = null;
            }
            if (wrong) throw wrong;
            assert.ok(frames > 1, `${where}: before and after its layout`);
            // The route says its own progress too.
            return announced.slice(said).filter((text) => SAVED.test(text));
          };

          await job.press("Continue route");
          const saved = await eachFrame("checkpoint 2", uuid(102), () =>
            job.pressOnTop("Complete checkpoint"),
          );
          assert.equal(saved.length, 1, saved.join(" | "));

          // It moves with the person: the same message, not said again.
          assert.deepEqual(
            await eachFrame("All checkpoints", "CheckpointsScreen", () =>
              job.pressOnTop("All checkpoints"),
            ),
            [],
          );
          assert.deepEqual(
            await eachFrame("the work order", "RecordBar", () => job.goBack()),
            [],
          );
          await record(1);
          await done();
          assert.deepEqual(
            await eachFrame("checkpoint 4", uuid(104), () =>
              job.press("Continue route"),
            ),
            [],
          );
          // In view from its first frame, so its whole time is readable, and
          // moving about neither cuts that short nor starts it again.
          mock.timers.tick(3999);
          await job.refresh();
          assert.equal(messageCards(job.drawn()).length, 1);
          mock.timers.tick(1);
          await job.refresh();
          assert.equal(messageCards(job.drawn()).length, 0);
        });
  });
