import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { sampleSession } from "@hum/session";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { layoutFor } from "../src/shell-model.ts";
import { shownDetail } from "../src/work-orders-model.ts";
import { elements, one, type Props } from "./drive-component.ts";
import { order } from "./week-fixtures.ts";

// The Planner week, the list and a record are one component that returns early,
// so React itself runs it here: it refuses a page whose hooks change between
// them. What the page draws is read, not put on a screen.

const { WorkOrdersPage } = await import(
  "../src/work-orders/WorkOrdersPage.tsx"
);
// After the page: its parts would listen to a document this small one lacks.
const { mount, page } = await import("./client-root.ts");

const nothing = () => {};
const offline = async () => ({ ok: false, error: "offline" });
const body = { isConnected: true };
Object.assign(window, {
  innerWidth: 700,
  location: new URL("https://hum.test/"),
  matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
});
Object.assign(page, {
  body,
  activeElement: body,
  documentElement: {},
  querySelector: () => null,
  getElementById: () => null,
});
Object.assign(globalThis, {
  HTMLElement: class {},
  requestAnimationFrame: () => 0,
});

const site = sampleSession.sites[0];
const job = order({ id: "A", code: "WO-A", title: "Job A", site_id: site?.id });

describe("opening a work order from another view of the page", () => {
  let root: Root | undefined;
  afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
  });

  const found = async () => ({ ok: true, value: shownDetail(undefined, job) });
  /** The page on `view`, with these jobs in its list. */
  const open = async (
    view: Props = {},
    jobs = [job],
    detail: () => Promise<unknown> = found,
  ) => {
    let props: Props = {
      session: sampleSession,
      personId: "p-1",
      api: {
        list: async () => ({
          ok: true,
          value: {
            work_orders: jobs,
            sub_types: [],
            shifts: [],
            crews: [],
            people: [],
            break_in_work_order_ids: [],
          },
        }),
        detail,
        checklist: offline,
        closeOutSetting: offline,
        holdReasons: offline,
      },
      assets: [],
      assetTypes: new Map(),
      places: [],
      online: true,
      layout: layoutFor(700),
      filterRef: { current: null },
      drawer: { open: false, onOpen: nothing, onClose: nothing },
      notify: nothing,
      onRefused: nothing,
      opening: null,
      onOpened: nothing,
      kept: { ref: { current: null }, replays: 0 },
      onHome: nothing,
      onOpenAsset: nothing,
      onDowntimeChanged: nothing,
      ...view,
    };
    // `wayBack` counts the times focus went to the way back.
    const at = { tree: undefined as unknown, wayBack: 0 };
    const Page = () => {
      at.tree = (WorkOrdersPage as (props: Props) => unknown)(props);
      for (const { props: drawn } of elements(at.tree))
        if (drawn.className === "nq-link nq-back" && drawn.ref)
          drawn.ref.current = {
            isConnected: true,
            focus: () => {
              at.wayBack += 1;
            },
          };
      return null;
    };
    const mounted = await mount(Page);
    root = mounted;
    return {
      at,
      /** The next props the page gets, as when another screen opens a job. */
      update: (next: Props) => {
        props = { ...props, ...next };
        return act(async () => mounted.render(createElement(Page)));
      },
    };
  };
  const shown = (tree: unknown) => one(tree, "StatusPopover").props.order.id;

  it("opens a backlog title from the Planner week, then goes back to the week", async () => {
    const { at, update } = await open({ workOrdersOpening: "week" });
    await act(async () =>
      one(at.tree, "PlannerWeekPage").props.onOpenOrder("A"),
    );
    assert.equal(shown(at.tree), "A");
    await update({ workOrdersOpening: "week", onWorkOrdersOpened: () => {} });
    assert.ok(one(at.tree, "PlannerWeekPage"));
  });

  it("opens a job from the list, then goes back to the list", async () => {
    const { at } = await open();
    await act(async () => one(at.tree, "WorkOrderList").props.onOpen("A"));
    assert.equal(shown(at.tree), "A");
    const back = elements(at.tree).find(
      ({ props }) => props.className === "nq-link nq-back",
    );
    await act(async () => back?.props.onClick());
    assert.ok(one(at.tree, "WorkOrderList"));
    assert.equal(at.wayBack, 0);
  });

  it("starts a job with no title to land on at the way back, once", async () => {
    const { at, update } = await open({}, [], async () => ({
      ok: false,
      error: { error: "server" },
      value: null,
    }));
    await update({ opening: "A" });
    assert.ok(one(at.tree, "OpenFailed"));
    assert.equal(at.wayBack, 1);
    await update({ online: true });
    assert.equal(at.wayBack, 1, "not on each later draw");
  });
});
