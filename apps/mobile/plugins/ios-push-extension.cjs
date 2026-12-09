// The iOS notification service extension that gives a push from a
// self-hosted Hum its real text (#414, Notifications rule 10). It adds the
// HumPushExtension target, embedded in the app, built from
// modules/hum-push/extension/NotificationService.swift and Placeholders.swift plus the module's
// SealedBox.swift and HumPushKeychain.swift, copied in at prebuild. App and
// extension share one Keychain access group for the sealed-text key and the
// wake access; each reads its name from HumKeychainGroup in its Info.plist.
const {
  withDangerousMod,
  withEntitlementsPlist,
  withInfoPlist,
  withXcodeProject,
} = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const TARGET = "HumPushExtension";
const GROUP_KEY = "HumKeychainGroup";
const moduleDir = path.join(__dirname, "../modules/hum-push");

/** File in the extension folder → its source in the module. */
const sources = {
  "NotificationService.swift": "extension/NotificationService.swift",
  "Placeholders.swift": "extension/Placeholders.swift",
  "SealedBox.swift": "ios/SealedBox.swift",
  "HumPushKeychain.swift": "ios/HumPushKeychain.swift",
};

const pushGroup = (bundleId) => `$(AppIdentifierPrefix)${bundleId}.push`;

/**
 * Adds Keychain access groups after any already there; running it twice
 * changes nothing. The app lists its own group first so items saved with no
 * group (expo-secure-store's) stay in it rather than the shared one.
 */
function withAccessGroups(entitlements, groups) {
  const kept = entitlements["keychain-access-groups"] ?? [];
  return {
    ...entitlements,
    "keychain-access-groups": [
      ...kept,
      ...groups.filter((g) => !kept.includes(g)),
    ],
  };
}

const xmlText = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

function plist(body) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${body}</dict>
</plist>
`;
}

const strings = (pairs, indent) =>
  pairs
    .map(
      ([key, value]) =>
        `${indent}<key>${xmlText(key)}</key>\n${indent}<string>${xmlText(value)}</string>\n`,
    )
    .join("");

function extensionInfoPlist({ version, buildNumber, keychainGroup }) {
  const bundle = strings(
    [
      ["CFBundleDevelopmentRegion", "$(DEVELOPMENT_LANGUAGE)"],
      ["CFBundleDisplayName", TARGET],
      ["CFBundleExecutable", "$(EXECUTABLE_NAME)"],
      ["CFBundleIdentifier", "$(PRODUCT_BUNDLE_IDENTIFIER)"],
      ["CFBundleInfoDictionaryVersion", "6.0"],
      ["CFBundleName", "$(PRODUCT_NAME)"],
      ["CFBundlePackageType", "$(PRODUCT_BUNDLE_PACKAGE_TYPE)"],
      ["CFBundleShortVersionString", version],
      ["CFBundleVersion", buildNumber],
      [GROUP_KEY, keychainGroup],
    ],
    "  ",
  );
  const extension = strings(
    [
      ["NSExtensionPointIdentifier", "com.apple.usernotifications.service"],
      [
        "NSExtensionPrincipalClass",
        "$(PRODUCT_MODULE_NAME).NotificationService",
      ],
    ],
    "    ",
  );
  return plist(
    `${bundle}  <key>NSExtension</key>\n  <dict>\n${extension}  </dict>\n`,
  );
}

function extensionEntitlements(keychainGroup) {
  return plist(
    `  <key>keychain-access-groups</key>\n  <array>\n    <string>${xmlText(keychainGroup)}</string>\n  </array>\n`,
  );
}

const quoted = (value) => `"${value}"`;

/** Adds the extension target to the app's Xcode project once. */
function addExtensionTarget(project, bundleId) {
  // addTarget writes the name quoted, and keeps the quotes in the comment
  // pbxTargetByName reads; Xcode writes it bare.
  if (project.findTargetKey(TARGET) || project.findTargetKey(quoted(TARGET))) {
    return;
  }
  const app = appBuildSettings(project, bundleId);
  const objects = project.hash.project.objects;
  // addTarget links the target to the app only when these sections exist.
  objects.PBXTargetDependency ??= {};
  objects.PBXContainerItemProxy ??= {};

  const files = [
    ...Object.keys(sources),
    "Info.plist",
    `${TARGET}.entitlements`,
  ];
  const group = project.addPbxGroup(files, TARGET, TARGET);
  // addPbxGroup makes a build file for each; the plists are build settings, not resources.
  const settingsFiles = group.pbxGroup.children
    .filter((child) => !child.comment.endsWith(".swift"))
    .map((child) => child.value);
  for (const [key, file] of Object.entries(objects.PBXBuildFile)) {
    if (settingsFiles.includes(file.fileRef)) {
      delete objects.PBXBuildFile[key];
      delete objects.PBXBuildFile[`${key}_comment`];
    }
  }
  project.addToPbxGroup(
    group.uuid,
    project.getFirstProject().firstProject.mainGroup,
  );
  // An app_extension target is embedded in the first target, the app.
  const target = project.addTarget(
    TARGET,
    "app_extension",
    TARGET,
    `${bundleId}.${TARGET}`,
  );
  project.addBuildPhase(
    Object.keys(sources),
    "PBXSourcesBuildPhase",
    "Sources",
    target.uuid,
  );
  project.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", target.uuid);
  project.addBuildPhase(
    [],
    "PBXFrameworksBuildPhase",
    "Frameworks",
    target.uuid,
  );

  const list =
    project.pbxXCConfigurationList()[
      target.pbxNativeTarget.buildConfigurationList
    ];
  for (const { value } of list.buildConfigurations) {
    const settings =
      project.pbxXCBuildConfigurationSection()[value].buildSettings;
    Object.assign(settings, {
      INFOPLIST_FILE: quoted(`${TARGET}/Info.plist`),
      CODE_SIGN_ENTITLEMENTS: quoted(`${TARGET}/${TARGET}.entitlements`),
      CODE_SIGN_STYLE: "Automatic",
      IPHONEOS_DEPLOYMENT_TARGET: app.IPHONEOS_DEPLOYMENT_TARGET,
      TARGETED_DEVICE_FAMILY: app.TARGETED_DEVICE_FAMILY,
      SWIFT_VERSION: "5.0",
      APPLICATION_EXTENSION_API_ONLY: "YES",
    });
    if (app.DEVELOPMENT_TEAM) settings.DEVELOPMENT_TEAM = app.DEVELOPMENT_TEAM;
  }
}

function appBuildSettings(project, bundleId) {
  const configs = Object.values(project.pbxXCBuildConfigurationSection());
  const app = configs.find(
    (c) =>
      c.buildSettings?.PRODUCT_BUNDLE_IDENTIFIER?.replaceAll('"', "") ===
      bundleId,
  )?.buildSettings;
  const project_ = configs.find(
    (c) => c.buildSettings?.IPHONEOS_DEPLOYMENT_TARGET,
  )?.buildSettings;
  const settings = {
    IPHONEOS_DEPLOYMENT_TARGET:
      app?.IPHONEOS_DEPLOYMENT_TARGET ?? project_?.IPHONEOS_DEPLOYMENT_TARGET,
    TARGETED_DEVICE_FAMILY: app?.TARGETED_DEVICE_FAMILY ?? quoted("1,2"),
    DEVELOPMENT_TEAM: app?.DEVELOPMENT_TEAM,
  };
  if (!settings.IPHONEOS_DEPLOYMENT_TARGET) {
    throw new Error(
      "ios-push-extension: no IPHONEOS_DEPLOYMENT_TARGET in the Xcode project; update the plugin for this Expo template.",
    );
  }
  return settings;
}

function withIosPushExtension(config) {
  const bundleId = config.ios?.bundleIdentifier;
  if (!bundleId) {
    throw new Error("ios-push-extension: set expo.ios.bundleIdentifier.");
  }
  const keychainGroup = pushGroup(bundleId);

  config = withInfoPlist(config, (c) => {
    c.modResults[GROUP_KEY] = keychainGroup;
    return c;
  });
  config = withEntitlementsPlist(config, (c) => {
    c.modResults = withAccessGroups(c.modResults, [
      `$(AppIdentifierPrefix)${bundleId}`,
      keychainGroup,
    ]);
    return c;
  });
  config = withXcodeProject(config, (c) => {
    addExtensionTarget(c.modResults, bundleId);
    return c;
  });
  return withDangerousMod(config, [
    "ios",
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, TARGET);
      fs.mkdirSync(dir, { recursive: true });
      for (const [name, source] of Object.entries(sources)) {
        fs.copyFileSync(path.join(moduleDir, source), path.join(dir, name));
      }
      fs.writeFileSync(
        path.join(dir, "Info.plist"),
        extensionInfoPlist({
          version: c.version ?? "1.0.0",
          buildNumber: c.ios?.buildNumber ?? "1",
          keychainGroup,
        }),
      );
      fs.writeFileSync(
        path.join(dir, `${TARGET}.entitlements`),
        extensionEntitlements(keychainGroup),
      );
      return c;
    },
  ]);
}

module.exports = withIosPushExtension;
module.exports.sources = sources;
module.exports.moduleDir = moduleDir;
module.exports.withAccessGroups = withAccessGroups;
module.exports.extensionInfoPlist = extensionInfoPlist;
module.exports.extensionEntitlements = extensionEntitlements;
