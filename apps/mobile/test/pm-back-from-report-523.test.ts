import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import { pmCopy } from "../src/pms/copy.ts";
import { tabLabels } from "../src/shell/copy.ts";
import { h, mount, type World } from "./render-bar.ts";

// A PM or route opened from the #523 report: Back names the report's page
// and closes the PM screens. Pages are stand-ins that keep their props.

const world: World = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced" } as never,
};

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];

const parts = ["RoutePage", "PmPage", "PmList", "PmStaleList", "Layer"];
const more = ["PmForm", "PmSwitchSheet", "Snackbar"];
const entry = { node: { pm: { id: "pm1" } } };

function open(
  page: "PmPage" | "RoutePage",
  back?: string,
  direct = false,
  system = false,
) {
  let closed = 0;
  let returnedToReport = false;
  const drawn = mount(world, "pms/PmsScreen.tsx", "PmsScreen", {
    ...session,
    pmCopy,
    tabLabels,
    withAnswers: (nodes: unknown) => nodes,
    settledSkips: () => ({ now: new Map(), synced: [] }),
    pmEntries: () => (page === "PmPage" ? [entry] : []),
    routeEntries: () => (page === "RoutePage" ? [entry] : []),
    useBottomInset: () => 0,
    ...Object.fromEntries(
      [...parts, ...more].map((name) => [name, stub(name)]),
    ),
  })
    .show(() => ({
      data: {
        siteId: "s1",
        held: true,
        today: "2026-12-14",
        facts: { nodes: [], siteShare: 0.1 },
        routes: [],
        may: { build: true },
      },
      startAt: "pm1",
      from: "more",
      back,
      reportBack: direct
        ? {
            label: "PM compliance",
            onPress: () => {
              returnedToReport = true;
            },
          }
        : undefined,
      onOpenWorkOrder: () => {},
      onClose: () => {
        closed++;
      },
    }))
    .at(-1);
  const props = drawn?.parts.find(
    (part) => typeof part.type === "function" && part.type.name === page,
  )?.props as
    | { backLabel: string; onBack: () => void; onBackPress?: () => void }
    | undefined;
  assert.ok(props, `${page} is drawn`);
  assert.equal(closed, 0);
  (system ? props.onBack : (props.onBackPress ?? props.onBack))();
  return { label: props.backLabel, closed, returnedToReport };
}

describe("Back from a page the PM compliance report opened", () => {
  it("the route button returns to the report and system Back returns one page", () => {
    assert.deepEqual(open("RoutePage", "Due cycles", true), {
      label: "PM compliance",
      closed: 1,
      returnedToReport: true,
    });
    assert.deepEqual(open("RoutePage", "Due cycles", true, true), {
      label: "PM compliance",
      closed: 1,
      returnedToReport: false,
    });
  });

  for (const page of ["PmPage", "RoutePage"] as const) {
    it(`${page}: names the report's page and closes`, () => {
      assert.deepEqual(open(page, "Late"), {
        label: "Late",
        closed: 1,
        returnedToReport: false,
      });
    });
    it(`${page}: keeps its own label when opened from elsewhere`, () => {
      assert.deepEqual(open(page), {
        label: tabLabels.more,
        closed: 1,
        returnedToReport: false,
      });
    });
  }
});
