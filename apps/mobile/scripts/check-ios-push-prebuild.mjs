// Checks that iOS prebuild adds the push extension once, however often it
// runs on its own output (#414). Copies the app, minus node_modules and the
// native folders, to a throwaway folder outside the repo (the first argument,
// else beside the checkout), resolves modules from this checkout, then runs
// `expo prebuild --platform ios --no-install` once and with `--no-clean`
// twice, counting what the extension adds after each run.
//
//   node apps/mobile/scripts/check-ios-push-prebuild.mjs [scratch parent]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TARGET = "HumPushExtension";
const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const parent = path.resolve(process.argv[2] ?? path.join(mobile, "../../.."));
const skipped = new Set(["node_modules", "ios", "android", ".expo"]);
const bundleId = JSON.parse(
  fs.readFileSync(path.join(mobile, "app.json"), "utf8"),
).expo.ios.bundleIdentifier;
const pushGroup = `$(AppIdentifierPrefix)${bundleId}.push`;

const count = (text, pattern) => text.match(pattern)?.length ?? 0;
const read = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
// Xcode writes a name bare; the xcode package quotes it.
const name = `"?${TARGET}"?`;

function counts(ios) {
  const app = fs
    .readdirSync(ios)
    .find((entry) => entry.endsWith(".xcodeproj"))
    ?.replace(/\.xcodeproj$/, "");
  const pbxproj = read(path.join(ios, `${app}.xcodeproj/project.pbxproj`));
  const appEntitlements = read(
    path.join(ios, app ?? "", `${app}.entitlements`),
  );
  const extensionEntitlements = read(
    path.join(ios, TARGET, `${TARGET}.entitlements`),
  );
  const group = `<string>${pushGroup.replace(/[$().]/g, "\\$&")}</string>`;
  return {
    "native targets": count(
      pbxproj,
      new RegExp(`isa = PBXNativeTarget;[^{}]*?\\bname = ${name};`, "g"),
    ),
    "embed build files": count(
      pbxproj,
      new RegExp(
        `/\\* ${TARGET}\\.appex in [^*]+\\*/ = \\{isa = PBXBuildFile;`,
        "g",
      ),
    ),
    "target dependencies": count(
      pbxproj,
      new RegExp(
        `isa = PBXTargetDependency;[^{}]*?\\btarget = \\w+ /\\* ${name} \\*/`,
        "g",
      ),
    ),
    "app entitlements shared group": count(
      appEntitlements,
      new RegExp(group, "g"),
    ),
    "extension entitlements shared group": count(
      extensionEntitlements,
      new RegExp(group, "g"),
    ),
    "app Info.plist HumKeychainGroup": count(
      read(path.join(ios, app ?? "", "Info.plist")),
      /<key>HumKeychainGroup<\/key>/g,
    ),
  };
}

const scratch = fs.mkdtempSync(path.join(parent, "hum-ios-push-prebuild-"));
let failed = false;
try {
  const copy = path.join(scratch, "mobile");
  fs.cpSync(mobile, copy, {
    recursive: true,
    filter: (source) =>
      path.dirname(source) !== mobile || !skipped.has(path.basename(source)),
  });
  fs.symlinkSync(
    path.join(mobile, "node_modules"),
    path.join(copy, "node_modules"),
  );

  for (const [run, extra] of [
    ["clean", []],
    ["--no-clean 1", ["--no-clean"]],
    ["--no-clean 2", ["--no-clean"]],
  ]) {
    const prebuild = spawnSync(
      "npx",
      ["expo", "prebuild", "--platform", "ios", "--no-install", ...extra],
      { cwd: copy, env: { ...process.env, CI: "1" }, stdio: "inherit" },
    );
    if (prebuild.status !== 0) {
      console.error(`prebuild (${run}) exited ${prebuild.status}`);
      failed = true;
      break;
    }
    const found = counts(path.join(copy, "ios"));
    const wrong = Object.entries(found).filter(([, n]) => n !== 1);
    console.log(
      `${wrong.length ? "FAIL" : "ok"} ${run}: ${Object.entries(found)
        .map(([what, n]) => `${what} ${n}`)
        .join(", ")}`,
    );
    if (wrong.length) failed = true;
  }
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
