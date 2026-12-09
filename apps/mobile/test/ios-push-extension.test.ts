import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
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

type Objects = Record<string, Record<string, unknown>>;
type XcodeProject = {
  hash: { project: { objects: Objects } };
  writeSync(): string;
};
type Config = {
  mods: Record<string, Record<string, (config: object) => Promise<object>>>;
};

const require = createRequire(import.meta.url);
const plugin = require("../plugins/ios-push-extension.cjs") as Plugin &
  ((config: object) => Config);
// The Xcode project parser expo prebuild uses, from expo's own dependencies.
const xcode = createRequire(
  createRequire(require.resolve("expo/package.json")).resolve(
    "@expo/config-plugins",
  ),
)("xcode") as { project(file: string): { parseSync(): XcodeProject } };

const TARGET = "HumPushExtension";
const APP_TARGET = "13B07F861A680F5B00A75B9A";

/** Runs the plugin's Xcode project mod on one project, as prebuild does. */
async function runProjectMod(project: XcodeProject) {
  const config = plugin({
    name: "Hum",
    slug: "hum",
    ios: { bundleIdentifier: "com.hum.app" },
  });
  await config.mods.ios?.xcodeproj?.({
    ...config,
    modResults: project,
    modRequest: { platform: "ios", modName: "xcodeproj", introspect: false },
  });
}

/** An Expo app's Xcode project cut down to what the plugin reads. */
const appProject = `// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {
	};
	objectVersion = 54;
	objects = {

/* Begin PBXBuildFile section */
		13B07FBC1A68108700A75B9A /* AppDelegate.swift in Sources */ = {isa = PBXBuildFile; fileRef = 13B07FB01A68108700A75B9A /* AppDelegate.swift */; };
/* End PBXBuildFile section */

/* Begin PBXFileReference section */
		13B07F961A680F5B00A75B9A /* Hum.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = Hum.app; sourceTree = BUILT_PRODUCTS_DIR; };
		13B07FB01A68108700A75B9A /* AppDelegate.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; name = AppDelegate.swift; path = Hum/AppDelegate.swift; sourceTree = "<group>"; };
/* End PBXFileReference section */

/* Begin PBXGroup section */
		13B07FAE1A68108700A75B9A /* Hum */ = {
			isa = PBXGroup;
			children = (
				13B07FB01A68108700A75B9A /* AppDelegate.swift */,
			);
			name = Hum;
			sourceTree = "<group>";
		};
		83CBB9F61A601CBA00E9B192 = {
			isa = PBXGroup;
			children = (
				13B07FAE1A68108700A75B9A /* Hum */,
				83CBBA001A601CBA00E9B192 /* Products */,
			);
			sourceTree = "<group>";
		};
		83CBBA001A601CBA00E9B192 /* Products */ = {
			isa = PBXGroup;
			children = (
				13B07F961A680F5B00A75B9A /* Hum.app */,
			);
			name = Products;
			sourceTree = "<group>";
		};
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
		13B07F861A680F5B00A75B9A /* Hum */ = {
			isa = PBXNativeTarget;
			buildConfigurationList = 13B07F931A680F5B00A75B9A /* Build configuration list for PBXNativeTarget "Hum" */;
			buildPhases = (
				13B07F871A680F5B00A75B9A /* Sources */,
			);
			buildRules = (
			);
			dependencies = (
			);
			name = Hum;
			productName = Hum;
			productReference = 13B07F961A680F5B00A75B9A /* Hum.app */;
			productType = "com.apple.product-type.application";
		};
/* End PBXNativeTarget section */

/* Begin PBXProject section */
		83CBB9F71A601CBA00E9B192 /* Project object */ = {
			isa = PBXProject;
			buildConfigurationList = 83CBB9FA1A601CBA00E9B192 /* Build configuration list for PBXProject "Hum" */;
			compatibilityVersion = "Xcode 12.0";
			mainGroup = 83CBB9F61A601CBA00E9B192;
			productRefGroup = 83CBBA001A601CBA00E9B192 /* Products */;
			projectDirPath = "";
			projectRoot = "";
			targets = (
				13B07F861A680F5B00A75B9A /* Hum */,
			);
		};
/* End PBXProject section */

/* Begin PBXSourcesBuildPhase section */
		13B07F871A680F5B00A75B9A /* Sources */ = {
			isa = PBXSourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
				13B07FBC1A68108700A75B9A /* AppDelegate.swift in Sources */,
			);
			runOnlyForDeploymentPostprocessing = 0;
		};
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
		13B07F941A680F5B00A75B9A /* Debug */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				INFOPLIST_FILE = Hum/Info.plist;
				IPHONEOS_DEPLOYMENT_TARGET = 16.4;
				PRODUCT_BUNDLE_IDENTIFIER = com.hum.app;
				PRODUCT_NAME = Hum;
				TARGETED_DEVICE_FAMILY = "1,2";
			};
			name = Debug;
		};
		83CBBA201A601CBA00E9B192 /* Debug */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				IPHONEOS_DEPLOYMENT_TARGET = 16.4;
				SDKROOT = iphoneos;
			};
			name = Debug;
		};
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
		13B07F931A680F5B00A75B9A /* Build configuration list for PBXNativeTarget "Hum" */ = {
			isa = XCConfigurationList;
			buildConfigurations = (
				13B07F941A680F5B00A75B9A /* Debug */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Debug;
		};
		83CBB9FA1A601CBA00E9B192 /* Build configuration list for PBXProject "Hum" */ = {
			isa = XCConfigurationList;
			buildConfigurations = (
				83CBBA201A601CBA00E9B192 /* Debug */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Debug;
		};
/* End XCConfigurationList section */
	};
	rootObject = 83CBB9F71A601CBA00E9B192 /* Project object */;
}
`;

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

  it("adds the extension once when prebuild runs on its own output", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-pbxproj-"));
    const file = path.join(dir, "project.pbxproj");
    try {
      fs.writeFileSync(file, appProject);
      // Each --no-clean prebuild reads the project, runs the mod, writes it.
      for (let run = 0; run < 2; run++) {
        const project = xcode.project(file).parseSync();
        await runProjectMod(project);
        fs.writeFileSync(file, project.writeSync());
      }
      const objects = xcode.project(file).parseSync().hash.project.objects;
      const section = (isa: string) => objects[isa] ?? {};
      const named = (isa: string, name: string) =>
        Object.keys(section(isa)).filter(
          (key) =>
            String((section(isa)[key] as { name?: unknown }).name).replaceAll(
              '"',
              "",
            ) === name,
        );
      const extensions = named("PBXNativeTarget", TARGET);
      assert.equal(extensions.length, 1, "extension targets");
      const products = named("PBXFileReference", `${TARGET}.appex`);
      const embeds = Object.values(section("PBXBuildFile")).filter((file) =>
        products.includes((file as { fileRef?: string }).fileRef ?? ""),
      );
      assert.equal(embeds.length, 1, "embedded products");
      const app = section("PBXNativeTarget")[APP_TARGET] as {
        dependencies: { value: string }[];
      };
      assert.deepEqual(
        app.dependencies.map(
          ({ value }) =>
            (section("PBXTargetDependency")[value] as { target: string })
              .target,
        ),
        extensions,
        "app dependencies",
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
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
