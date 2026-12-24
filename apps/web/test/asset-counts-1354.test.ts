import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { buildAssetTree, buildTree } from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// Until a site's assets are read, or when they could not be, no place says how
// many it holds: a count of nothing read is not 0 (#1354).
const { WorkSheet } = await import("../src/shell/WorkSheet.tsx");
const { Rail } = await import("../src/shell/Rail.tsx");
const { SideTabs } = await import("../src/locations/SideTabs.tsx");
const { assetNavigation } = await import("../src/assets-model.ts");
const { assetsCopy } = await import("../src/assets-copy.ts");

const noop = () => {};
const place = (id: string, parent_id: string | null, name: string) => ({
  id,
  site_id: "s1",
  parent_id,
  name,
  code: id.toUpperCase(),
  version: 1,
  archived_at: null,
});
const rows = [
  place("l1", null, "Plant room"),
  place("l2", "l1", "Pump bay"),
  place("l3", null, "Yard"),
] as never[];
const READ = { ok: true, value: { assets: [] } };
const FAILED = { ok: false, error: "server" };
const views = [
  ["loading", null],
  ["failed", FAILED],
  ["read", READ],
] as const;

const locations = (selected: string | null) => ({
  state: {
    load: { kind: "loaded", rows, tree: buildTree(rows), mayEdit: true },
    selected,
    edit: { kind: "none" },
    notice: null,
    query: "",
  },
  dispatch: noop,
  editable: true,
  online: true,
  startAdd: noop,
  openMenu: noop,
});
const assets = (view: unknown) => ({
  rows: [],
  view,
  tree: buildAssetTree(rows, []),
  assetTypes: new Map(),
  editable: true,
  mayEdit: true,
  online: true,
  timeZone: "UTC",
  activity: null,
  railTab: "details",
  reload: noop,
});
const props = (selected: string | null, view: unknown): Props => ({
  siteName: "Demo site",
  siteCode: "DS",
  notify: noop,
  rail: null,
  meters: { selected: null, actions: {} },
  locations: locations(selected),
  assets: assets(view),
});

const text = (node: unknown): string =>
  Array.isArray(node)
    ? node.map(text).join("")
    : typeof node === "string" || typeof node === "number"
      ? String(node)
      : node && typeof node === "object" && "props" in node
        ? text((node as Drawn).props.children)
        : "";
const named = (tree: unknown, name: string) =>
  elements(tree).filter((e) => nameOf(e) === name);
/** The sheet and, inside it, the place's own contents. */
const opened = (selected: string | null, view: unknown) => {
  const sheet = mount(WorkSheet as Drawn["type"], props(selected, view)).tree();
  const [inside] = named(sheet, "Contents");
  assert.ok(inside);
  return { sheet, inside: mount(inside.type as never, inside.props).tree() };
};

const page = globalThis as { window?: unknown; matchMedia?: unknown };
const had = "window" in page;
before(() => {
  page.matchMedia = () => ({ matches: false });
  if (!had)
    page.window = {
      innerWidth: 1440,
      addEventListener: noop,
      removeEventListener: noop,
    };
});
afterEach(unmountAll);
after(() => {
  delete page.matchMedia;
  if (!had) delete page.window;
});

describe("how many assets a place holds", () => {
  for (const [state, view] of views) {
    const read = state === "read";
    it(`${read ? "is said" : "is not said"} in the place's line and rows: ${state}`, () => {
      const { inside } = opened("l1", view);
      const line = elements(inside).find(
        (e) => e.props.className === "loc-subtitle",
      );
      assert.ok(line);
      assert.equal(text(line).includes(assetsCopy.count(0)), read);
      const [row] = named(inside, "ContentRow");
      assert.ok(row);
      assert.equal(row.props.inside, read ? 0 : null);
      const cells = text(mount(row.type as never, row.props).tree());
      assert.equal(cells.includes(assetsCopy.count(0)), read);
    });

    it(`${read ? "is" : "is not"} in the tree and the details: ${state}`, () => {
      const [site] = assetNavigation({
        tree: buildAssetTree(rows, []),
        assets: [],
        siteName: "Demo site",
        expanded: new Set([null]),
        locationSearch: null,
        assetSearch: null,
        list: false,
        counted: Boolean(view?.ok),
      });
      assert.equal(site?.count, read ? 0 : undefined);
      const rail = mount(Rail as Drawn["type"], {
        state: locations("l1").state,
        siteName: "Demo site",
        siteCode: "DS",
        assetCount: read ? 0 : null,
      }).tree();
      const [details] = named(rail, "Details");
      assert.ok(details);
      assert.equal(
        text(mount(details.type as never, details.props).tree()).includes(
          assetsCopy.inAll,
        ),
        read,
      );
    });

    it(`${read ? "lets" : "never lets"} an empty place say nothing is inside: ${state}`, () => {
      const { inside } = opened("l3", view);
      assert.equal(text(inside).includes(assetsCopy.noneInside("Yard")), read);
      assert.equal(
        named(inside, "AssetsSkeleton").length,
        state === "loading" ? 1 : 0,
      );
    });
  }

  it("opens the site on the register's own head while it loads", () => {
    const { sheet, inside } = opened(null, null);
    const [register] = elements(sheet).filter((e) => e.type === "h1");
    assert.equal(text(register), "Asset register");
    assert.equal(named(inside, "AssetsSkeleton").length, 1);
    assert.equal(named(inside, "ContentRow").length, 0);
  });

  it("still lists the site's locations, with the failure said above them", () => {
    const { sheet, inside } = opened(null, FAILED);
    assert.equal(named(sheet, "LoadFailed").length, 1);
    assert.equal(named(inside, "ContentRow").length, 2);
    assert.equal(named(inside, "AssetsSkeleton").length, 0);
  });
});

describe("the count on a side column's tab (#1354)", () => {
  it("is seen as `Activity · 103` and read out as `Activity, 103`", () => {
    const html = renderToStaticMarkup(
      createElement(SideTabs<string>, {
        label: "Details or activity",
        selected: "details",
        onSelect: noop,
        tabs: [
          { id: "details", label: "Details" },
          { id: "activity", label: "Activity · 103" },
        ],
        children: "Nameplate",
      }),
    );
    assert.match(html, /<span aria-hidden="true">Activity · 103<\/span>/);
    assert.match(
      html,
      /<span class="sr-only sr-spoken"> Activity, 103 <\/span>/,
    );
  });
});
