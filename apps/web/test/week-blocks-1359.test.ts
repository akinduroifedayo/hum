import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WeekPm, WeekTile, WorkOrder } from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { order, WEEK } from "./week-fixtures.ts";
import "./drive-component.ts";

// #1359: a shift's block says why its work isn't ready in one short word, as
// the approved board does, so a shift stays short. It is read out in full.

const { WeekBlock } = await import("../src/planner/WeekPmTiles.tsx");
const { Icon } = await import("../src/shell/Icon.tsx");
const { iconSize } = await import("@hum/tokens");

const warning = renderToStaticMarkup(
  createElement(Icon, { id: "warning", size: iconSize.compact }),
);

const labels = {
  permit_or_lockout: "Permit or lockout",
  parts_kitted: "Parts kitted",
  machine_available: "Machine available",
  tools_or_contractor_booked: "Tools or contractor booked",
};
type Check = keyof typeof labels;

const single = (unmet: Check[], over: Partial<WorkOrder> = {}): WeekTile => ({
  kind: "single",
  id: "wo-1",
  order: order({ title: "Reseal glue pump GP-401", ...over }),
  hours: 4,
  ready: unmet.length === 0,
  unmet,
  unmetLabels: unmet.map((check) => labels[check]),
  placeLabel: "",
  pm: null,
});

const group = (unmet: Check[]): WeekTile => ({
  kind: "pm_group",
  id: "pm-group:1",
  key: "1",
  assetId: "a-1",
  assetCode: null,
  assetName: "Case packer CP-3",
  orders: [order({}), order({})],
  pms: [] as WeekPm[],
  shared: null,
  hours: 3,
  ready: unmet.length === 0,
  unmetLabels: unmet.map((check) => labels[check]),
});

const draw = (tile: WeekTile, isBreakIn = false) =>
  renderToStaticMarkup(
    createElement(WeekBlock, { tile, day: WEEK, weekStart: WEEK, isBreakIn }),
  );
const words = (html: string) =>
  html
    .replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const seen = (html: string) =>
  words(html.replace(/<span class="sr-only">[^<]*<\/span>/g, ""));
const heard = (html: string) =>
  words(html.replace(/<span aria-hidden="true">[^<]*<\/span>/g, ""));

describe("a block whose work isn't ready", () => {
  const each: [Check, string][] = [
    ["permit_or_lockout", "Permit"],
    ["parts_kitted", "Parts"],
    ["machine_available", "Machine"],
    ["tools_or_contractor_booked", "Tools"],
  ];
  for (const [check, short] of each)
    it(`shows ${short} and says ${labels[check]}`, () => {
      const html = draw(single([check]));
      assert.equal(seen(html), `Reseal glue pump GP-401 4 h ${short}`);
      assert.equal(
        heard(html),
        `Reseal glue pump GP-401 4 h Not ready, ${labels[check]}`,
      );
      assert.ok(html.includes(warning));
    });

  it("names the permit before the rest, and counts the others", () => {
    const html = draw(
      single(["parts_kitted", "machine_available", "permit_or_lockout"]),
    );
    assert.match(seen(html), /4 h Permit \+2$/);
    assert.match(
      heard(html),
      /Not ready, Parts kitted, Machine available, Permit or lockout$/,
    );
  });

  it("does the same for PMs placed together", () => {
    const html = draw(group(["parts_kitted", "tools_or_contractor_booked"]));
    assert.equal(seen(html), "2 PMs Case packer CP-3 3 h Parts +1");
    assert.match(
      heard(html),
      /Not ready, Parts kitted, Tools or contractor booked$/,
    );
  });

  it("gives way to break-in, and says nothing when the work is ready", () => {
    assert.equal(
      seen(draw(single(["parts_kitted"]), true)),
      "Reseal glue pump GP-401 4 h Break-in",
    );
    assert.equal(seen(draw(single([]))), "Reseal glue pump GP-401 4 h");
  });
});

describe("a code in a block's name", () => {
  const codes = (title: string) =>
    [
      ...draw(single([], { title })).matchAll(
        /<span class="pw-code">([^<]*)<\/span>/g,
      ),
    ].map(([, code]) => code);

  it("stays in one piece, wherever it stands", () => {
    assert.deepEqual(codes("GP-401 seal, then CV-12B"), ["GP-401", "CV-12B"]);
    assert.deepEqual(codes("Re-align the infeed"), []);
  });

  it("leaves the name's own words and spaces as they are", () => {
    for (const title of ["GP-401 seal, then CV-12", "Pump GP-401", "Belt"])
      assert.equal(seen(draw(single([], { title }))), `${title} 4 h`);
  });
});
