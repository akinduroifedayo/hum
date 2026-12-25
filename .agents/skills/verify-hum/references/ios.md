# iPhone 17 Simulator

Headless: `simctl` boots and screenshots the device without Simulator.app, and an accessibility command-line driver reads the tree and taps by label. Never open or click a desktop app. One phone at a time, across every task on this Mac: one heavy slot covers create to cleanup, and this one is shut down before a Pixel run.

## Prerequisites

- Xcode with an iOS runtime that offers the `iPhone 17` device type. Select it with `DEVELOPER_DIR=<Xcode.app>/Contents/Developer` when it isn't the default.
- CocoaPods (`pod`), for `pod install` after `expo prebuild`.
- An AXe binary (the open-source simulator accessibility CLI: `describe-ui`, `tap --label`, `type`, `key`) at `HUM_AXE`. The skill doesn't install it. If it's missing on a run whose brief asks for the phone steps, report iPhone as `not run` and name what is missing ([Verdict](../SKILL.md#verdict)).
- `node .agents/skills/verify-hum/scripts/hum-verify.mjs doctor --evidence "$EV" --ios` passes.

On the build Mac, `pod` and AXe are installed off the default `PATH`. Set them before doctor:

```sh
export PATH=/Volumes/Expansion/Development/Build/Hum-tools/bin:$PATH   # pod (CocoaPods 1.16.2)
export HUM_AXE=/Volumes/Expansion/Development/Build/Hum-tools/bin/axe
```

Keep the device set and temporary files in this run. Give the run its own DerivedData directory under Hum’s shared build root on Expansion.

```sh
EV=$ROOT/evidence; SET=$ROOT/ios-device-set; mkdir -p "$SET" "$ROOT/tmp" "$EV/ios"
export TMPDIR="$ROOT/tmp/" CP_HOME_DIR="$ROOT/cocoapods"
DD_ROOT=${HUM_IOS_DERIVED_DATA_ROOT:-"$ROOT/DerivedData"}
if [ -d /Volumes/Expansion/Development/Build ]; then
  DD_ROOT=/Volumes/Expansion/Development/Build/Hum-DerivedData
fi
DD="$DD_ROOT/$(basename "$ROOT")"
sim() { xcrun simctl --set "$SET" "$@"; }
ax()  { "$HUM_AXE" "$@" --device-set "$SET" --udid "$UDID"; }
```

## Build a Release shell with this run's JavaScript

A Release build embeds the JavaScript (`main.jsbundle`, Hermes bytecode) built from this checkout, so what the phone runs is pinned to `source.revision`. `ARCHS` limits the build to this Mac's own processor type, which is all its simulator runs; without it a Release build compiles everything for Intel Macs too. iOS allows plain `http` to `127.0.0.1` from the Expo template, and the app's own rule lets a release build send credentials over `http` only to the phone itself, so the simulator reaches the run's server directly.

```sh
API=$(node -p 'require(process.argv[1]).endpoints.api' "$EV/run.json")   # http://127.0.0.1:<server-port>
cd "$ROOT/checkout/apps/mobile"
CI=1 pnpm exec expo prebuild --platform ios --no-install       # ios/ is generated, never committed
(cd ios && pod install)
EXPO_PUBLIC_API_URL=$API xcodebuild -workspace ios/Hum.xcworkspace -scheme Hum \
  -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$DD" ARCHS="$(uname -m)" build > "$EV/logs/ios-build.log"
APP=$DD/Build/Products/Release-iphonesimulator/Hum.app
```

`EXPO_PUBLIC_API_URL` is read when the bundle is built (`apps/mobile/src/config.ts`); without it iOS falls back to `http://127.0.0.1:4000`, which is not this run's server. A Debug build instead loads JavaScript from Metro (`pnpm --filter @hum/mobile exec expo start --port <metro port>` with the same `EXPO_PUBLIC_API_URL`, owned and stopped by you) and is labelled **Debug JS** in evidence.

## Device

Run this whole session, from creating the device to its cleanup, as one script through `SLOT_WHAT="verify-hum <PR> iPhone" /Users/ifedayoakinduro/OpenBot/Shared/tools/slot run heavy --device -- <script>` ([SKILL.md](../SKILL.md#3-drive)). Wait for ready with a blocking command in your own turn, never a background notice that needs a later turn to wake you. Start driving within 5 minutes of ready; if you can't, stop the session (Ctrl+C or the stop file) and report the reason. The session:

```sh
UDID=$(sim create hum-verify-iphone-17 "iPhone 17")
sim boot "$UDID" && sim bootstatus "$UDID" -b
sim install "$UDID" "$APP"
sim launch "$UDID" com.hum.app
```

On a fresh install, tap `Server: Hum Cloud. Change` and enter the run’s loopback URL in the `Server` field. Read back the complete URL. Press Return (HID 40) from Server to focus Email, and again from Email to focus Password. Use Return from Password to sign in. If iOS offers to save the fixture password, choose `Not Now`. If the system alert is missing from the app’s accessibility tree, Escape (HID 41) dismisses it.

## Installed-JS receipt

Prove the device runs this checkout's JavaScript, and save it as `$EV/ios-installed.txt`:

```sh
{
  git -C "$ROOT/checkout" rev-parse HEAD
  echo "shell: Release, built from this checkout"
  shasum -a 256 "$APP/main.jsbundle"
  shasum -a 256 "$(sim get_app_container "$UDID" com.hum.app app)/main.jsbundle"
} > "$EV/ios-installed.txt"
```

The two hashes must match. That ties the device to this checkout, because the Release build above ran from it. Don't compare either hash with an `expo export`: its `_expo/static/js/ios/index-*.hbc` comes from a different build path and never matches the Xcode `main.jsbundle`, even from the same source.

## Drive and capture

```sh
labels() { jq -r '.[]|recurse(.children[]?)|select((.AXLabel//"")!="")|[.type,.AXLabel]|@tsv'; }
snap() { sim io "$UDID" screenshot "$EV/ios/$1.png" >/dev/null; ax describe-ui > "$EV/ios/$1.json"; labels < "$EV/ios/$1.json"; }
tap()  { ax tap --label "$1" --wait-timeout 4; }
```

- Read the tree (`snap 01-signin`) before every tap; tap by the exact label it shows. Rows carry long labels (`Dock 1, LOC-0003, 1 asset`), so match the full text you just read.
- To enter text, focus the field and run `printf '%s' "$value" | ax type --layout us --stdin`. In `ax describe-ui --agent --view navigation` the focused field has a `typeText` action. If a field does not take focus, retry its label with `--tap-style simulator`. If text arrives partially, read the current value and type the remainder in short chunks. Read the synthetic password from `scripts/dev-fixture.mjs` into a shell variable and check only the length of its masked value. Keep password inputs out of captures.
- To clear a focused field, send Command+A with `ax key-combo --modifiers 227 --key 4`, then Backspace with `ax key 42`. Read back the blank value before saving.
- Recording (optional): `sim io "$UDID" recordVideo "$EV/ios/<name>.mov"` in the background, stopped with SIGINT to that pid.
- Text size and appearance: `sim ui "$UDID" content_size <size>` and `sim ui "$UDID" appearance dark`, read back with the same commands and saved as text.

## Cleanup

```sh
sim shutdown "$UDID"; sim delete "$UDID"
```

Delete only the device you created, in the set you created. Leave the set directory and build products if they hold evidence; otherwise remove them with the scratch root.
