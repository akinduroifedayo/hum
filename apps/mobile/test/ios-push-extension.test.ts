import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";

type Entitlements = Record<string, unknown>;
type Plugin = {
  sources: Record<string, string>;
  moduleDir: string;
  withAccessGroups(entitlements: Entitlements, groups: string[]): Entitlements;
  extensionInfoPlist(input: {
    version: string;
    buildNumber: string;
    keychainGroup: string;
  }): string;
  extensionEntitlements(keychainGroup: string): string;
};

const plugin = createRequire(import.meta.url)(
  "../plugins/ios-push-extension.cjs",
) as Plugin;

const appGroup = "$(AppIdentifierPrefix)com.hum.app";
const pushGroup = "$(AppIdentifierPrefix)com.hum.app.push";

describe("iOS push extension plugin (#414)", () => {
  it("adds the app's own group before the shared one, once", () => {
    const once = plugin.withAccessGroups({ "aps-environment": "development" }, [
      appGroup,
      pushGroup,
    ]);
    assert.deepEqual(once, {
      "aps-environment": "development",
      "keychain-access-groups": [appGroup, pushGroup],
    });
    assert.deepEqual(
      plugin.withAccessGroups(once, [appGroup, pushGroup]),
      once,
    );
  });

  it("keeps groups another plugin added first", () => {
    const other = "$(AppIdentifierPrefix)com.hum.app.other";
    assert.deepEqual(
      plugin.withAccessGroups({ "keychain-access-groups": [other] }, [
        appGroup,
        pushGroup,
      ])["keychain-access-groups"],
      [other, appGroup, pushGroup],
    );
  });

  it("writes an Info.plist for a notification service extension", () => {
    const info = plugin.extensionInfoPlist({
      version: "0.0.0",
      buildNumber: "1",
      keychainGroup: pushGroup,
    });
    for (const [key, value] of [
      ["NSExtensionPointIdentifier", "com.apple.usernotifications.service"],
      [
        "NSExtensionPrincipalClass",
        "$(PRODUCT_MODULE_NAME).NotificationService",
      ],
      ["HumKeychainGroup", pushGroup],
      ["CFBundleShortVersionString", "0.0.0"],
      ["CFBundleVersion", "1"],
      ["CFBundleExecutable", "$(EXECUTABLE_NAME)"],
    ]) {
      assert.match(
        info,
        new RegExp(
          `<key>${key}</key>\\s*<string>${value?.replace(/[$().]/g, "\\$&")}</string>`,
        ),
        key,
      );
    }
    assert.match(info, /<key>NSExtension<\/key>\s*<dict>/);
  });

  it("gives the extension only the shared group", () => {
    const entitlements = plugin.extensionEntitlements(pushGroup);
    assert.match(
      entitlements,
      /<key>keychain-access-groups<\/key>\s*<array>\s*<string>\$\(AppIdentifierPrefix\)com\.hum\.app\.push<\/string>\s*<\/array>/,
    );
    assert.doesNotMatch(entitlements, /aps-environment/);
  });

  it("builds the extension from sources that exist", () => {
    assert.deepEqual(Object.keys(plugin.sources).sort(), [
      "HumPushKeychain.swift",
      "NotificationService.swift",
      "Placeholders.swift",
      "SealedBox.swift",
    ]);
    for (const source of Object.values(plugin.sources)) {
      assert.ok(fs.existsSync(path.join(plugin.moduleDir, source)), source);
    }
  });
});
