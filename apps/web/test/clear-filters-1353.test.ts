import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import { sampleSession } from "@hum/session";
import {
  button,
  type Drawn,
  elements,
  mount,
  unmountAll,
} from "./drive-component.ts";
import { pmRow, timeZone } from "./pm-meter-519-samples.ts";

const { PartsPage } = await import("../src/parts/PartsPage.tsx");
const { PmsPage } = await import("../src/pms/PmScreens.tsx");

// "Clear filters" on an empty list lets go of every choice that narrowed it,
// not the search alone (#1353).
const noop = () => {};
const never = () => new Promise(noop);
const page = globalThis as { matchMedia?: unknown };
before(() => {
  page.matchMedia = () => ({ matches: false });
});
afterEach(unmountAll);
after(() => {
  delete page.matchMedia;
});

const bearing = {
  id: "part-1",
  scope: "local",
  site_id: "site",
  code: "PRT-0001",
  qr_token: "token-1",
  name: "Bearing",
  description: null,
  manufacturer: null,
  manufacturer_part_number: null,
  stock_unit: "each",
  totals: { on_hand: 0, reserved: 0, available: 0, on_order: 0 },
  storerooms: [],
};

describe("Clear filters", () => {
  it("clears a chosen stock view with the Parts search", async () => {
    const site = sampleSession.sites.find(
      (site) => site.code === sampleSession.currentSiteCode,
    );
    const parts = mount(PartsPage as Drawn["type"], {
      siteId: site?.id,
      siteName: site?.name,
      session: sampleSession,
      api: {
        listParts: async (_: string, query: string) => ({
          ok: true,
          value: { parts: query ? [] : [bearing] },
        }),
        detail: never,
        listStorerooms: never,
      },
      online: true,
      notify: noop,
      onSignedOut: noop,
    });
    const answered = async () => {
      parts.tree();
      await new Promise(setImmediate);
      return parts.tree();
    };
    const views = (tree: unknown) =>
      elements(tree).find(
        ({ props }) => props.className === "parts-availability",
      );
    const search = (tree: unknown) =>
      elements(tree).find(({ props }) => props.moveToResults);

    const list = await answered();
    assert.deepEqual(views(list)?.props.selectedKeys, ["all"]);
    views(list)?.props.onSelectionChange(new Set(["unavailable"]));
    search(parts.tree())?.props.onChange("gearbox");
    button(await answered(), t("web.assets.reset")).props.onClick();

    const cleared = await answered();
    assert.equal(search(cleared)?.props.query, "");
    assert.deepEqual(views(cleared)?.props.selectedKeys, ["all"]);
  });

  it("clears a chosen PM kind with the search and the state", () => {
    const chosen: Record<string, string> = {
      query: "gearbox",
      filter: "due",
      kind: "asset",
    };
    const choose = (name: string) => (value: string) => {
      chosen[name] = value;
    };
    const read = (value: unknown[]) => ({
      saved: { value, at: "2026-12-08T15:00:00Z" },
      failed: null,
      busy: false,
    });
    const props = {
      pms: {
        ...chosen,
        online: true,
        may: { read: true },
        screen: { kind: "list" },
        list: read([pmRow({ title: "Change the compressor oil" })]),
        routes: read([]),
        setQuery: choose("query"),
        setFilter: choose("filter"),
        setKind: choose("kind"),
        listScroll: { current: 0 },
        leftFrom: { current: null },
      },
      siteName: "North plant",
      timeZone,
    };
    const list = mount(PmsPage as Drawn["type"], props).tree() as Drawn;
    const empty = elements(mount(list.type, list.props).tree()).find(
      (element) => element.props.className === "pm-empty",
    );
    button(empty, t("web.assets.reset")).props.onClick();

    assert.deepEqual(chosen, { query: "", filter: "all", kind: "all" });
  });
});
