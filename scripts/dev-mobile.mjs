// Starts Expo for @hum/mobile. `--ios` / `--android` open a simulator or emulator;
// other flags (for example `--port 8082`) pass through to `expo start`.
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

// Every argument goes to `expo start`, so --ios, --android, --port and the rest work.
const expoArgs = [
  "--filter",
  "@hum/mobile",
  "exec",
  "expo",
  "start",
  ...process.argv.slice(2),
];

const expo = spawn("pnpm", expoArgs, { cwd: repoRoot, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => expo.kill(signal));
}
expo.on("exit", (code, signal) => process.exit(signal ? 0 : (code ?? 1)));
