import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ConflictKind,
  type JobConflict,
  ReservationEditor,
  type WeekPm,
  type WeekTile as WeekTileData,
} from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  id,
  reservationFixture,
} from "../../../packages/session/test/reservation-fixture.ts";
import { createWeekApi } from "../src/week-api.ts";
import { order, WEEK } from "./week-fixtures.ts";
import "./drive-component.ts";

// #1704: a compact block keeps one mark and says which kind of conflict it
// has; the full tile lists every one, with links outside its button.

const { WeekBlock, WeekGroupTile, WeekTile } = await import(
  "../src/planner/WeekPmTiles.tsx"
);
const { PartsRequired } = await import("../src/work-orders/PartsRequired.tsx");

// Due before the day it sits on, so it is late here.
const latePm: WeekPm = {
  work_order_id: "wo-1",
  asset_id: "a-1",
  due_this_week: false,
  due_on: "2026-01-02",
  due_reading: null,
  forecast: null,
  governing: "time",
  day: "2026-01-02",
  window: {
    kind: "days",
    from: "2026-01-01",
    through: "2026-01-03",
    forecast: false,
    opened: false,
  },
  no_forecast: null,
  group_key: null,
};
const tile = (
  over: Partial<Extract<WeekTileData, { kind: "single" }>> = {},
): Extract<WeekTileData, { kind: "single" }> => ({
  kind: "single",
  id: "wo-1",
  order: order({ title: "Reseal the pump" }),
  hours: 4,
  ready: true,
  unmet: [],
  unmetLabels: [],
  placeLabel: "",
  pm: null,
  ...over,
});
const group: Extract<WeekTileData, { kind: "pm_group" }> = {
  kind: "pm_group",
  id: "pm-group:1",
  key: "1",
  assetId: "a-1",
  assetCode: null,
  assetName: "Case packer CP-3",
  orders: [order({}), order({})],
  pms: [],
  shared: null,
  hours: 3,
  ready: true,
  unmetLabels: [],
};
const words = (html: string) =>
  html
    // How a screen reader hears a line with dots in it, after the line.
    .replace(/<span class="sr-only[^"]*">[^<]*<\/span>/g, "")
    .replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const block = (
  of: WeekTileData,
  conflict: ConflictKind | null,
  isBreakIn = false,
) =>
  words(
    renderToStaticMarkup(
      createElement(WeekBlock, {
        tile: of,
        day: WEEK,
        weekStart: WEEK,
        isBreakIn,
        conflict,
      }),
    ),
  );
const overlap: JobConflict = {
  key: "time-0",
  kind: "overlap",
  reason: "Dana Reyes is planned on both from Mon 14 Dec, 09:00 to 10:30.",
  own: null,
  jobs: [{ id: "wo-2", label: "WO-2 · Service the fan", detail: null }],
};
const contested: JobConflict = {
  key: "part-1",
  kind: "contested",
  reason: "Mechanical seal · MS-40. Jobs are 1 each short, and 0 is free.",
  own: "This work order: 0 reserved · 1 short",
  jobs: [
    {
      id: "wo-3",
      label: "WO-3 · Service the standby",
      detail: "1 reserved · 0 short",
    },
  ],
};

describe("a compact block's one mark (#1704)", () => {
  it("names each kind of conflict on ready work", () => {
    assert.equal(block(tile(), "overlap"), "Reseal the pump 4 h Overlap");
    assert.equal(
      block(tile(), "contested"),
      "Reseal the pump 4 h Part contested",
    );
    assert.equal(
      block(tile(), "uncertain"),
      "Reseal the pump 4 h Possible overlap",
    );
    assert.equal(block(tile(), null), "Reseal the pump 4 h");
    assert.equal(block(group, "overlap"), "2 PMs Case packer CP-3 3 h Overlap");
  });

  it("gives way to break-in, an approval and readiness, and leads a PM's kind", () => {
    const unready = {
      ready: false,
      unmet: ["parts_kitted" as const],
      unmetLabels: ["Parts kitted"],
    };
    assert.match(block(tile(unready), "overlap", true), /4 h Break-in$/);
    assert.match(block(tile(unready), "overlap"), /4 h Parts$/);
    assert.match(block({ ...group, ...unready }, "contested"), /3 h Parts$/);
    const waiting = tile({
      order: order({ title: "Reseal the pump", approval: { state: "held" } }),
    });
    assert.match(block(waiting, "overlap"), /4 h Approval$/);
    const late = tile({ pm: latePm });
    assert.match(block(late, null), /4 h Late here$/);
    assert.match(block(late, "uncertain"), /4 h Possible overlap$/);
  });
});

describe("the full tile (#1704)", () => {
  const draw = (conflicts: JobConflict[]) =>
    renderToStaticMarkup(
      createElement(WeekTile, {
        tile: tile(),
        day: WEEK,
        weekStart: WEEK,
        breakInName: null,
        conflicts,
        onOpenOrder: () => {},
        onOpen: () => {},
      }),
    );
  it("lists every conflict with why and a link to each affected job", () => {
    const html = draw([overlap, contested]);
    assert.match(
      words(html),
      /Overlap Dana Reyes is planned on both .* WO-2 · Service the fan Part contested Mechanical seal · MS-40\. .* This work order: 0 reserved · 1 short WO-3 · Service the standby 1 reserved · 0 short$/,
    );
    assert.match(html, /<ul class="pw-conflicts" aria-label="Conflicts">/);
    for (const label of ["WO-2, Service the fan", "WO-3, Service the standby"])
      assert.ok(html.includes(`aria-label="Open ${label}"`));
    // A button inside a button isn't one: the tile closes before the list.
    assert.ok(html.indexOf("</button>") < html.indexOf("pw-conflicts"));
  });
  it("stays one plain button with none", () => {
    assert.match(
      draw([]),
      /^<div class="pw-tile-set"><button[^>]*>.*<\/button><\/div>$/,
    );
  });
  it("does the same for PMs placed together, in the grid and the agenda", () => {
    for (const agenda of [false, true]) {
      const html = renderToStaticMarkup(
        createElement(WeekGroupTile, {
          tile: group,
          day: WEEK,
          weekStart: WEEK,
          agenda,
          conflicts: [overlap],
          onOpenOrder: () => {},
          onOpen: () => {},
        }),
      );
      assert.match(words(html), /Overlap Dana Reyes/);
      assert.ok(html.includes('aria-label="Open WO-2, Service the fan"'));
    }
  });
});

describe("the week's conflicts call (#1704)", () => {
  const answer = { time: [], parts: [], work_orders: [], people: [] };
  const ask = (body: unknown) => {
    const paths: string[] = [];
    const api = createWeekApi(async (url) => {
      paths.push(String(url));
      return Response.json(body);
    });
    return { paths, result: api.conflicts("site", WEEK) };
  };
  it("reads the week and refuses what it can't read", async () => {
    const good = ask(answer);
    assert.deepEqual(await good.result, { ok: true, value: answer });
    assert.match(good.paths[0] ?? "", new RegExp(`/weeks/${WEEK}/conflicts$`));
    assert.equal((await ask({ ...answer, time: null }).result).ok, false);
  });
});

describe("Fill shortage on the parts table (#1704)", () => {
  const short = (fills: boolean) => {
    const host = reservationFixture();
    const [line] = host.source.lines ?? [];
    assert.ok(line);
    host.source.lines = [{ ...line, reserved: 0, picked: 0, shortage: 2 }];
    if (fills)
      host.source.fills = {
        failed: false,
        reread: () => Promise.reject(Error("not asked")),
        sources: [
          {
            demand_id: line.id,
            source_id: id(8),
            part_bin_id: line.part_bin_id,
            reserved: 1,
            quantity: 1,
            work_order: { id: id(3), code: "WO-2", title: "Repair vent" },
          },
        ],
        preview: async () => null,
        commit: async () => "stale",
        outcome: async () => "unknown",
      };
    return host;
  };
  it("shows beside the short part only when another job holds it", () => {
    const button = /aria-label="Fill shortage of Filter"[^>]*>Fill shortage</;
    const draw = (fills: boolean) =>
      renderToStaticMarkup(createElement(PartsRequired, short(fills)));
    assert.match(draw(true), button);
    assert.doesNotMatch(draw(false), /Fill shortage/);
    const host = short(true);
    host.may = (action) => action === "readSiteRecords";
    assert.doesNotMatch(
      renderToStaticMarkup(createElement(PartsRequired, host)),
      /Fill shortage/,
    );
    assert.ok(new ReservationEditor(short(true), null, id(6)).view);
  });
});
