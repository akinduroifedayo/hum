import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  unmountAll,
} from "./drive-component.ts";

// Narrow, a meter's readings are what its Overview tab opens, so the tab names
// them as its panel, as Details and Activity name theirs (#1354).
const { MeterPage, MeterRail } = await import("../src/meters/MeterScreens.tsx");
const { SideTabs } = await import("../src/locations/SideTabs.tsx");

const noop = () => {};
const meter = {
  id: "m1",
  name: "Run hours",
  kind: "hours",
  unit: "h",
  flag_multiple: 3,
  created_at: null,
  last_confirmed: null,
  recent_confirmed: [],
  has_readings: false,
  pm_plans: [],
};
const asset = { id: "a1", name: "Boiler", code: "B-1" };
const meters = (tab: string) => ({
  selected: meter,
  detail: { saved: null, failed: false, reload: noop },
  online: true,
  tab,
  setTab: noop,
  closeMeter: noop,
  activityReading: null,
  canRecord: false,
});

const page = globalThis as { window?: unknown };
const real = page.window;
const wide = (innerWidth: number) => {
  page.window = {
    innerWidth,
    matchMedia: () => ({
      addEventListener: noop,
      removeEventListener: noop,
    }),
    setInterval: () => 0,
    clearInterval: noop,
  };
};
before(() => wide(390));
afterEach(unmountAll);
after(() => {
  page.window = real;
});

const readings = (tab: string) => {
  const drawn = mount(MeterPage as Drawn["type"], {
    asset,
    meters: meters(tab),
    timeZone: "UTC",
    rail: "the rail",
  }).tree();
  const [column] = elements(drawn).filter(
    (e) => e.props.className === "wo-record-left",
  );
  assert.ok(column);
  return column.props;
};
const railTabs = (tab: string) => {
  const drawn = mount(MeterRail as Drawn["type"], {
    asset,
    meters: meters(tab),
    timeZone: "UTC",
  }).tree();
  const [tabs] = elements(drawn).filter((e) => nameOf(e) === "SideTabs");
  assert.ok(tabs);
  return tabs.props;
};
const tabNamed = (html: string, label: string) => {
  const tab = html
    .match(/<button[^>]*role="tab"[^>]*>.*?<\/button>/g)
    ?.find((button) => button.includes(label));
  assert.ok(tab, `no ${label} tab in ${html}`);
  return tab;
};

describe("a meter's tabs on a narrow page (#1354)", () => {
  it("open the readings as the Overview tab's own panel", () => {
    wide(390);
    const column = readings("overview");
    assert.equal(column.role, "tabpanel");
    assert.equal(column["aria-label"], "Overview");
    assert.equal(column.hidden, false);
    const html = renderToStaticMarkup(
      createElement(SideTabs as never, railTabs("overview")),
    );
    const tab = tabNamed(html, "Overview");
    assert.match(tab, /aria-selected="true"/);
    assert.ok(tab.includes(`aria-controls="${column.id}"`), tab);
  });

  it("hide the readings while Details is open, with a panel of its own", () => {
    wide(390);
    assert.equal(readings("details").hidden, true);
    const html = renderToStaticMarkup(
      createElement(SideTabs as never, railTabs("details")),
    );
    const id = tabNamed(html, "Details").match(/ id="([^"]+)"/)?.[1];
    const [panel] = html.match(/<div[^>]*role="tabpanel"[^>]*>/) ?? [];
    assert.ok(id && panel?.includes(`aria-labelledby="${id}"`), html);
  });

  it("leave the readings a plain part of the page beside the tabs from 1280", () => {
    wide(1440);
    const column = readings("overview");
    assert.equal(column.role, undefined);
    assert.equal(column.hidden, undefined);
    assert.deepEqual(
      railTabs("overview").tabs.map((tab: { id: string }) => tab.id),
      ["details", "activity"],
    );
  });
});
