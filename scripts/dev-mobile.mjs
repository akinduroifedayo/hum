// Starts Expo for @hum/mobile's development build (#546). `--ios` / `--android`
// build and install it on a simulator, an emulator or, with `--device`, a phone
// (`expo run:<platform>`), then start Metro. Without them it only starts Metro
// (`expo start`) for a build that's already installed. Other flags (for example
// `--port 8082`) pass through.
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const wantIos = process.argv.includes("--ios");
const wantAndroid = process.argv.includes("--android");

const runtimes = {
  ios: {
    available: () =>
      process.platform === "darwin" &&
      spawnSync("xcrun", ["simctl", "help"], { stdio: "ignore" }).status === 0,
    missing:
      "iOS Simulator not found. Install Xcode from the App Store, open it once, then rerun.",
  },
  android: {
    available: () =>
      spawnSync("adb", ["version"], { stdio: "ignore" }).status === 0,
    missing:
      "Android tools not found. Install Android Studio, create an emulator, and put platform-tools (adb) on your PATH.",
  },
};

for (const [name, wanted] of [
  ["ios", wantIos],
  ["android", wantAndroid],
]) {
  const runtime = runtimes[name];
  if (runtime.available()) continue;
  if (wanted) {
    console.error(`[dev:mobile] ${runtime.missing}`);
    process.exit(1);
  }
  if (!wantIos && !wantAndroid) console.warn(`[dev:mobile] ${runtime.missing}`);
}

console.log(
  "[dev:mobile] the app checks the server from pnpm dev; keep it running in another terminal.",
);

// `expo run:<platform>` builds and installs the development build, then starts
// Metro; `expo start` serves one already installed. Other arguments pass through.
const platform = wantIos ? "ios" : wantAndroid ? "android" : null;
const rest = process.argv
  .slice(2)
  .filter((arg) => arg !== "--ios" && arg !== "--android");
const expoArgs = [
  "--filter",
  "@hum/mobile",
  "exec",
  "expo",
  ...(platform ? [`run:${platform}`] : ["start"]),
  ...rest,
];

const expo = spawn("pnpm", expoArgs, { cwd: repoRoot, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => expo.kill(signal));
}
expo.on("exit", (code, signal) => process.exit(signal ? 0 : (code ?? 1)));
