import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { sampleSession, withRole } from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { sitesCopy } from "../src/sites-copy.ts";
import {
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";

const { LabourSettingsPage } = await import(
  "../src/labour/LabourSettingsPage.tsx"
);

afterEach(unmountAll);

function labour() {
  let focus = "";
  const props = {
    session: withRole(sampleSession, "Manager"),
    exports: { view: {} },
    narrow: true,
    online: false,
    locale: "en-US",
    onDirty() {},
    settingsTray: {
      organisation: "Sample Mills",
      siteName: "Orchid Mill",
      count: null,
      onAssetTypes() {},
      onLabour() {},
      onAutomationRules() {},
    },
  };
  const page = mount(LabourSettingsPage as Drawn["type"], props, (element) => ({
    focus() {
      focus = element.props["aria-label"];
    },
    querySelector: () => ({
      focus() {
        focus = "first button";
      },
    }),
  }));
  const button = () =>
    elements(page.tree()).find(
      (e) => e.props["aria-label"] === sitesCopy.openSettingsTray,
    );
  return { page, props, button, focus: () => focus };
}

it("opens the shared settings from Labour alongside Sections, even offline", () => {
  const { page, button, focus } = labour();
  assert.equal(one(page.tree(), "SectionMenu").props.scope, ".labour-sheet");
  assert.equal(button()?.props["aria-expanded"], false);
  button()?.props.onClick();
  const drawer = one(page.tree(), "aside");
  assert.equal(button()?.props["aria-controls"], drawer.props.id);
  assert.equal(focus(), "first button");
  const tray = one(page.tree(), "SettingsTray");
  const html = renderToStaticMarkup(
    createElement(tray.type as never, tray.props),
  );
  assert.match(html, /aria-current="page"[^>]*>.*Labour and cost<\/span>/);
  assert.match(html, /Automation rules/);
  assert.doesNotMatch(html, />Sites<\/button>/);
  drawer.props.onKeyDown({ key: "Escape" });
  assert.equal(button()?.props["aria-expanded"], false);
  assert.equal(focus(), sitesCopy.openSettingsTray);
});

it("drops an open drawer when the compact settings links go away", () => {
  const { page, props, button } = labour();
  button()?.props.onClick();
  assert.equal(button()?.props["aria-expanded"], true);
  page.update({ ...props, settingsTray: undefined });
  assert.equal(button(), undefined);
  assert.ok(!elements(page.tree()).some((e) => e.type === "aside"));
  page.update(props);
  assert.equal(button()?.props["aria-expanded"], false);
});
