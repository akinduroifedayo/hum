import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  currentSite,
  type Role,
  roles,
  sampleSession,
  withRole,
} from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createPreviewAssetTypesApi } from "../src/asset-types/preview-api.ts";
import { scopeKey, writeSaved } from "../src/asset-types-model.ts";
import { memoryStore } from "../src/device.ts";
import { sitesCopy } from "../src/sites-copy.ts";
import { cssRules } from "./css-rules.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// Asset types has the way back to Settings every other settings page has: on
// a narrow window, the shared drawer and its button (#1494).

const { Shell } = await import("../src/shell/Shell.tsx");

/** An API whose every read is still on its way. */
const waiting = (): never =>
  new Proxy(
    {},
    {
      get: (_, name) =>
        name === "then" ? undefined : () => new Promise<never>(() => {}),
    },
  ) as never;

const identity = { organisationId: "o-1", personId: "p-1" };
/** The types this browser saved, so the page opens on one of them. */
const store = memoryStore();
const site = currentSite(sampleSession);
const types = await createPreviewAssetTypesApi(false).list(site.id);
assert.ok(types.ok);
writeSaved(store, scopeKey(identity, site.id), {
  view: types.value,
  details: {},
});

/** Hum at a width, for someone who holds only this role. */
function hum(role: Role, width: number) {
  const media = (query: string) => {
    const [, bound, px] = /(min-width:|width <) ?(\d+)px/.exec(query) ?? [];
    return {
      matches: bound ? (bound === "width <") === width < Number(px) : false,
      addEventListener() {},
      removeEventListener() {},
    };
  };
  Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), {
      innerWidth: width,
      location: new URL("https://hum.test/"),
      matchMedia: media,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    }),
    history: { state: null, replaceState() {}, pushState() {} },
    matchMedia: media,
    getComputedStyle: () => ({ fontSize: "16px" }),
  });
  const session = withRole(sampleSession, role);
  const shell = mount(Shell as Drawn["type"], {
    session,
    sites: {
      organisation: "Example Foods",
      online: true,
      api: waiting(),
      choices: () => ({}),
      locale: "en-US",
      defaults: { timeZone: "America/Chicago", currency: "USD" },
      onSitesChanged() {},
      confirmAccess: async () => true,
      onSwitchSite() {},
    },
    people: {
      api: waiting(),
      sites: role === "Admin" ? session.sites : [],
      onPeopleChanged() {},
    },
    locationsApi: waiting(),
    assetsApi: waiting(),
    assetTypes: { api: waiting(), identity, store },
    audit: { api: waiting() },
    ai: { api: waiting() },
    notifications: { api: { transport: waiting(), automatic: waiting() } },
    workOrders: { api: waiting(), schedule: waiting(), triage: waiting() },
    sync: { kind: "synced" },
    onSignOut() {},
  });
  const show = (page: string, name: string) => {
    one(shell.tree(), "Dock").props.onPage(page);
    const { type, props } = one(shell.tree(), name);
    return screen(type, props);
  };
  return {
    assetTypes: () => show("asset-types", "AssetTypesPage"),
    rules: () => show("automation-rules", "AutomationRulesPage"),
  };
}

/** One page, its controls and what has the focus. */
function screen(type: Drawn["type"], props: Props) {
  let focused = "";
  const page = mount(type, props, (element) => ({
    focus() {
      focused = element.props["aria-label"] ?? nameOf(element);
    },
    querySelector: () => ({
      focus() {
        focused = `first in ${element.props["aria-label"]}`;
      },
    }),
    querySelectorAll: () => [],
  }));
  const find = (match: (element: Drawn) => boolean) =>
    elements(page.tree()).find(match);
  const drawer = () =>
    find(
      ({ props: { className } }) =>
        className?.includes("settings-tray") && className.includes("is-open"),
    );
  return {
    update: (more: Props) => page.update({ ...props, ...more }),
    find,
    drawer,
    focused: () => focused,
    button: () =>
      find((e) => e.props["aria-label"] === sitesCopy.openSettingsTray),
    list: () => {
      const tray = find((e) => nameOf(e) === "SettingsTray");
      assert.ok(tray, "the settings list is open");
      return renderToStaticMarkup(
        createElement(tray.type as never, tray.props),
      );
    },
  };
}

const rows = (html: string) =>
  [
    ...html.matchAll(
      /class="settings-item[^"]*"[^>]*>(.*?)<\/(?:button|span)>/g,
    ),
  ]
    .map(([, body = ""]) => body.replace(/<[^>]+>/g, "").trim())
    .filter(Boolean);
const current = (html: string) =>
  [...html.matchAll(/<(\w+)[^>]*aria-current="page"[^>]*>(.*?)<\/\1>/g)].map(
    ([, , body = ""]) => body.replace(/<[^>]+>/g, "").trim(),
  );

const builders: Role[] = ["Planner", "Manager", "Admin"];
afterEach(unmountAll);

describe("the way to Settings from Asset types", () => {
  for (const role of roles)
    it(`${builders.includes(role) ? "is" : "is not"} there for ${role} on a narrow window, and never on a wide one`, () => {
      for (const width of [390, 768, 1023])
        assert.equal(
          Boolean(hum(role, width).assetTypes().button()),
          builders.includes(role),
          `${width}`,
        );
      const wide = hum(role, 1280).assetTypes();
      assert.equal(wide.button(), undefined);
      assert.equal(wide.drawer(), undefined);
      assert.equal(
        Boolean(
          wide.find(
            (e) => e.props.className === "at-crumb" && e.type === "button",
          ),
        ),
        builders.includes(role),
        "Manage at the top of a wide page",
      );
    });

  for (const role of builders)
    it(`keeps ${role}'s Manage however little room its breadcrumb has at 1280, and leaves it be below, where the button is`, () => {
      const kept = (width: number) =>
        hum(role, width)
          .assetTypes()
          .find((e) => e.props.className === "at-manage") !== undefined;
      assert.deepEqual([1440, 1280, 1279, 390].map(kept), [
        true,
        true,
        false,
        false,
      ]);
      const css = readFileSync(
        new URL("../src/asset-types.css", import.meta.url),
        "utf8",
      );
      const rule = cssRules(css).find(({ selectors }) =>
        selectors.some((s) => s.endsWith(".at-manage:not(:last-child)")),
      );
      assert.deepEqual(rule?.within, []);
      assert.deepEqual(rule.declarations, [
        ["display", "flex"],
        ["flex-shrink", "0"],
      ]);
    });

  for (const role of builders)
    it(`shows ${role} the rows Automation rules shows, with Asset types as the current page`, () => {
      const from = hum(role, 1023);
      const types = from.assetTypes();
      types.button()?.props.onClick();
      const here = types.list();
      const rules = from.rules();
      rules.button()?.props.onClick();
      const there = rules.list();
      assert.ok(rows(here).length > 1);
      assert.deepEqual(rows(here), rows(there));
      assert.deepEqual(current(here), ["Asset types"]);
      assert.deepEqual(current(there), ["Automation rules"]);
      assert.equal(rows(here).includes("Sites"), role === "Admin");
      assert.equal(rows(here).includes("Audit trail"), role !== "Planner");
    });
});

describe("the settings drawer on Asset types", () => {
  const opened = () => {
    const page = hum("Planner", 390).assetTypes();
    page.button()?.props.onClick();
    assert.ok(page.drawer());
    assert.equal(page.button()?.props["aria-expanded"], true);
    assert.equal(
      page.button()?.props["aria-controls"],
      page.drawer()?.props.id,
    );
    assert.equal(page.focused(), `first in ${sitesCopy.settings}`);
    return page;
  };
  const shut = (page: ReturnType<typeof opened>) => {
    assert.equal(page.drawer(), undefined);
    assert.equal(page.button()?.props["aria-expanded"], false);
    assert.equal(page.focused(), sitesCopy.openSettingsTray);
  };

  it("closes by Escape, its close button or the scrim, back to its button", () => {
    const ways: ((page: ReturnType<typeof opened>) => void)[] = [
      (page) =>
        page.drawer()?.props.onKeyDown({ key: "Escape", preventDefault() {} }),
      (page) => page.find((e) => nameOf(e) === "SettingsTray")?.props.onClose(),
      (page) =>
        page
          .find((e) => e.props.className === "tray-scrim is-open")
          ?.props.onClick(),
    ];
    for (const way of ways) {
      const page = opened();
      way(page);
      shut(page);
    }
  });

  it("has no button on a page of the open type, where Types has none", () => {
    const page = hum("Planner", 390).assetTypes();
    const back = () =>
      page.find((e) => e.props.className === "dpm-back") !== undefined;
    assert.ok(page.button() && back());
    page.find((e) => nameOf(e) === "TypePage")?.props.onSubPage("fields");
    assert.equal(page.button(), undefined);
    assert.equal(back(), false);
    page.find((e) => nameOf(e) === "TypePage")?.props.onSubPage(null);
    assert.ok(page.button() && back());
  });

  it("closes when the list of types opens, and stays closed after it", () => {
    const page = opened();
    const types = (open: boolean) => ({
      drawer: { open, onOpen() {}, onClose() {} },
    });
    page.update(types(true));
    assert.equal(page.drawer(), undefined);
    page.update(types(false));
    assert.equal(page.drawer(), undefined);
  });
});
