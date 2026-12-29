import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import { type Role, roles, sampleSession } from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { rulesAccess } from "../src/automation-rules-model.ts";
import { compareWeight, cssRules, weight } from "./css-rules.ts";

// Settings › Automation rules (#1494): who has the entry, and where it is.
// Rendered as the repo renders its copied parts (pm-meter-render.test.ts).

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { SettingsTray } = await import("../src/sites/SitesPage.tsx");
const { FullExportTrayContext } = await import(
  "../src/full-export/FullExportTray.tsx"
);

const open = () => {};
type Links = Partial<Parameters<typeof SettingsTray>[0]>;

/** Full export has its row from the Shell, for Admins of all sites alone (#1466). */
function entries(links: Links, exportsAll = false): string[] {
  const html = renderToStaticMarkup(
    createElement(
      FullExportTrayContext,
      { value: exportsAll ? { toFinish: 0, onOpen: open } : null },
      createElement(SettingsTray, {
        current: "sites",
        organisation: "Example Foods",
        siteName: "Example Mill",
        count: null,
        onAssetTypes: open,
        notify: open,
        ...links,
      }),
    ),
  );
  return [
    ...html.matchAll(/class="settings-item[^"]*"[^>]*>([\s\S]*?)<\/button>/g),
  ].map(([, body = ""]) => body.replace(/<[^>]+>/g, " ").trim());
}

describe("the settings list", () => {
  it("has Automation rules directly after Approval rules, and every other entry where it was", () => {
    const others: Links = {
      onSites: open,
      onPeople: open,
      onAudit: open,
      onAi: open,
      onPurchasing: open,
      onApprovalRules: open,
      onPriority: open,
      onHoldReasons: open,
      onCloseOut: open,
      onRequestLinks: open,
      onCrews: open,
      onLabour: open,
      onNotificationDefaults: open,
    };
    const without = entries(others, true);
    const all = entries({ ...others, onAutomationRules: open }, true);
    const title = t("web.automationRules.title");
    const at = all.indexOf(title);
    assert.equal(all[at - 1], t("web.approvalRules.title"));
    assert.deepEqual(all.toSpliced(at, 1), without);
    assert.ok(without.includes(t("web.fullExport.title")));
  });

  it("gives a Planner Automation rules without an Admin's sections", () => {
    const shown = entries({ onAutomationRules: open, onCrews: open });
    assert.ok(shown.includes(t("web.automationRules.title")));
    assert.ok(!shown.includes(t("web.approvalRules.title")));
    assert.ok(!shown.includes(t("web.fullExport.title")));
  });
});

describe("Labour and cost, where Manage opens for a Manager", () => {
  it("keeps its way to the settings list on a narrow window", () => {
    const rules = ["asset-types.css", "labour/labour-settings.css"].flatMap(
      (file) => cssRules(readFileSync(new URL(file, src), "utf8")),
    );
    const showing = (selector: string, display: string) => {
      const rule = rules.find(
        (r) =>
          r.selectors.includes(selector) &&
          r.declarations.some(([p, v]) => p === "display" && v === display),
      );
      return rule ?? assert.fail(`no ${selector} { display: ${display} }`);
    };
    // Whatever hides the earlier crumbs on a phone weighs less than what keeps this one.
    for (const [hides, keeps, display] of [
      [
        ".sheet-crumbs.at-crumbs li:not(:last-child)",
        ".labour-sheet .sheet-crumbs.at-crumbs li:not(:last-child)",
        "flex",
      ],
      [
        ".sheet-crumbs.at-crumbs li:last-child::before",
        ".labour-sheet .sheet-crumbs.at-crumbs li:last-child::before",
        "inline",
      ],
    ] as const) {
      showing(hides, "none");
      assert.deepEqual(showing(keeps, display).within, []);
      assert.ok(compareWeight(weight(keeps), weight(hides)) > 0, keeps);
    }
  });
});

describe("a rule's page", () => {
  it("lifts a toast above its foot on a narrow window", () => {
    const page = readFileSync(
      new URL("automation-rules/RuleEditor.tsx", src),
      "utf8",
    );
    assert.match(page, /<div ref=\{liftToast\} className="settings-foot">/);
  });
});

describe("who may open Automation rules", () => {
  const held = (rolesHere: Role[], elsewhere: Role[] = []) => ({
    ...sampleSession,
    rolesAt: {
      [sampleSession.currentSiteCode]: rolesHere,
      ELSEWHERE: elsewhere,
    },
  });
  const builders: Role[] = ["Planner", "Manager", "Admin"];

  it("is whoever holds a role that builds rules at this site, alone or beside another", () => {
    for (const role of roles) {
      assert.deepEqual(
        rulesAccess(held([role])),
        { builds: builders.includes(role), admin: role === "Admin" },
        role,
      );
      for (const builder of builders)
        for (const both of [
          [role, builder],
          [builder, role],
        ])
          assert.equal(rulesAccess(held(both)).builds, true, both.join());
    }
    assert.equal(rulesAccess(held([])).builds, false);
    assert.equal(rulesAccess(held(["Technician"], ["Admin"])).builds, false);
  });
});
