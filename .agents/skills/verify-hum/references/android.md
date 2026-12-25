# Pixel 7 Emulator

Headless: the emulator runs with `-no-window`, and `adb` with `uiautomator` reads the tree, taps and types. Never open Android Studio or another desktop app. One phone at a time, across every task on this Mac: one heavy slot covers create to cleanup, and the iPhone is shut down first.

## Prerequisites

- An Android SDK at `ANDROID_HOME` with `platform-tools`, `emulator`, `cmdline-tools/latest` and one system image for the host's CPU (for example `system-images;android-35;google_apis;arm64-v8a` on Apple silicon).
- A JDK Gradle supports, at `JAVA_HOME`.
- `node .agents/skills/verify-hum/scripts/hum-verify.mjs doctor --evidence "$EV" --android` passes.

Give the run its own AVD home, user home and adb server port so nothing touches shared emulators or another agent's adb:

```sh
EV=$ROOT/evidence; mkdir -p "$ROOT/android-home" "$EV/android"
export ANDROID_AVD_HOME="$ROOT/android-home/avds" ANDROID_USER_HOME="$ROOT/android-home/user"
export GRADLE_USER_HOME="$ROOT/android-home/gradle"
mkdir -p "$ANDROID_AVD_HOME" "$ANDROID_USER_HOME"
export ANDROID_ADB_SERVER_PORT=5684               # any free port, used by every adb call below
EMU=5580                                          # console port: even, 5554–5584 (adb scans these); serial emulator-$EMU
adb_run() { "$ANDROID_HOME/platform-tools/adb" -P "$ANDROID_ADB_SERVER_PORT" "$@"; }
ad() { adb_run -s "emulator-$EMU" "$@"; }
```

## Which JavaScript the phone runs

The Expo template allows plain `http` only in the `debug` and `debugOptimized` variants (`android:usesCleartextTraffic` in their manifests), and this run's server is plain `http`. So the shell is a **Debug native shell**, and its JavaScript comes from Metro on the host:

- **Debug JS**: the shell loads Metro's development bundle. Label evidence this way when that is enough.
- **Release-mode JS on the Debug shell**: put `scripts/metro-release-proxy.mjs` between the phone and Metro. It rewrites the bundle request to `dev=false` and saves each bundle it serves, named by its SHA-256. Use this when the behavior under test differs between development and production JavaScript (for example, dev-only warnings). The proxy leaves Metro’s minify setting intact and asks Metro for plain JavaScript so the saved hash matches the app’s copy.

A Release APK can't reach an `http` fixture; don't present one as tested against it. The exception is the one [cloud.md](cloud.md#android-app) builds, whose manifest allows `http`.

## Build and serve

```sh
API=$(node -p 'require(process.argv[1]).endpoints.api' "$EV/run.json")    # http://127.0.0.1:<server-port>
SERVER_PORT=${API##*:}; METRO=8867; PROXY=8868                            # free host ports you choose
cd "$ROOT/checkout/apps/mobile"
CI=1 pnpm exec expo prebuild --platform android --no-install              # android/ is generated, never committed
case $(uname -m) in arm64|aarch64) ABI=arm64-v8a ;; *) ABI=x86_64 ;; esac   # the emulator's only; all four take far longer
(cd android && ./gradlew --no-daemon :app:assembleDebug -PreactNativeArchitectures=$ABI) > "$EV/logs/android-build.log"
APK=$PWD/android/app/build/outputs/apk/debug/app-debug.apk

# Metro, owned by you, in its own terminal or background job; keep its pid.
CI=1 EXPO_PUBLIC_API_URL=$API pnpm exec expo start --port "$METRO" --localhost > "$EV/logs/metro.log" 2>&1 &
# Release-mode JS only:
node "$ROOT/checkout/.agents/skills/verify-hum/scripts/metro-release-proxy.mjs" \
  --listen $PROXY --metro $METRO --out "$EV/android/bundles" > "$EV/logs/release-proxy.log" 2>&1 &
```

`EXPO_PUBLIC_API_URL` is read when Metro builds the bundle (`apps/mobile/src/config.ts`); without it Android falls back to `http://10.0.2.2:4000`, which is not this run's server. The reverse ports below make `127.0.0.1` on the phone reach the host.

## Device

Run this whole session, from creating the device to its cleanup, as one script through `SLOT_WHAT="verify-hum <PR> Pixel" /Users/ifedayoakinduro/OpenBot/Shared/tools/slot run heavy --device -- <script>` ([SKILL.md](../SKILL.md#3-drive)). Wait for ready with a blocking command in your own turn, never a background notice that needs a later turn to wake you. Start driving within 5 minutes of ready; if you can't, stop the session (Ctrl+C or the stop file) and report the reason. The session:

```sh
adb_run start-server
echo no | "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd \
  -n hum-verify-pixel-7 -d pixel_7 -k "<installed system image id>"
"$ANDROID_HOME/emulator/emulator" -avd hum-verify-pixel-7 -port $EMU \
  -no-window -no-audio -no-snapshot -no-boot-anim > "$EV/logs/android-emulator.log" 2>&1 &
ad wait-for-device
until [ "$(ad shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 2; done
ad reverse tcp:8081 tcp:$PROXY          # or tcp:$METRO for Debug JS; the Debug shell asks for localhost:8081
ad reverse tcp:$SERVER_PORT tcp:$SERVER_PORT
ad install -r "$APK"
ad shell am start -W -n com.hum.app/.MainActivity
```

On a fresh install, tap `Server: Hum Cloud. Change` and enter the full loopback URL in the `Server address` edit field. Check the URL in the field’s XML `text` attribute, then press Enter (`ad shell input keyevent 66`) to focus Email. Repeat Enter from Email to Password, then sign in from Password.

## Installed-JS receipt

Save as `$EV/android-installed.txt`:

```sh
{
  git -C "$ROOT/checkout" rev-parse HEAD
  echo "shell: Debug, built from this checkout; JS: <Debug JS | release-mode JS via proxy>"
  shasum -a 256 "$APK"
  ad pull "$(ad shell pm path com.hum.app | tr -d '\r' | sed 's/^package://')" "$ROOT/installed.apk" >/dev/null
  shasum -a 256 "$ROOT/installed.apk"
  ad reverse --list
  tail -n 3 "$EV/logs/release-proxy.log"     # release-mode JS: the SHA-256 of each bundle served
} > "$EV/android-installed.txt"
```

The two APK hashes must match. To show the phone loaded the served bundle, pull the copy the Debug shell keeps (`ad exec-out run-as com.hum.app cat files/BridgelessReactNativeDevBundle.js > "$EV/android/loaded.bundle"`; if it isn't there, record `ad shell run-as com.hum.app ls files`) and compare its SHA-256 with the proxy's.

## Drive and capture

```sh
dump() { ad shell uiautomator dump /sdcard/hum.xml >/dev/null && ad exec-out cat /sdcard/hum.xml; }
labels() { python3 -I -c '
import sys,re,xml.etree.ElementTree as E
for n in E.parse(sys.stdin).iter("node"):
  d=n.attrib; k=d.get("content-desc") or d.get("text"); b=list(map(int,re.findall(r"\d+",d["bounds"])))
  if k and len(b)==4: print(d["class"].split(".")[-1],k,(b[0]+b[2])//2,(b[1]+b[3])//2,sep="\t")'; }
snap() { ad exec-out screencap -p > "$EV/android/$1.png"; dump > "$EV/android/$1.xml"; labels < "$EV/android/$1.xml"; }
tap() {
  set -- $(dump | labels | awk -F '\t' -v n="$1" -v c="${2:-}" '$2==n && (c=="" || $1==c) {print $3, $4; exit}')
  [ -n "${2:-}" ] || { echo "no matching element" >&2; return 1; }
  ad shell input tap "$1" "$2"
}
```

- Find every element by its accessibility label or text in a fresh dump, then tap the centre of its bounds (`tap "Assets"`); never reuse coordinates across screens.
- To enter text, use the edit-field class (for example `tap "Email" EditText`) so you focus the field rather than its caption, then `ad shell input text "<text with spaces as %s>"`. Read the fixture password from `scripts/dev-fixture.mjs` into a shell variable; never write it into evidence.
- Recording (optional): `ad shell screenrecord /sdcard/<name>.mp4` (stop with Ctrl+C or SIGINT, then `ad pull`).
- Text size and appearance: `ad shell settings put system font_scale 1.3`, `ad shell cmd uimode night yes`; save `settings get system font_scale` as the readback.

## Cleanup

```sh
ad emu kill
"$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" delete avd -n hum-verify-pixel-7
adb_run kill-server                                    # this run’s adb server only
kill <metro pid> <proxy pid>                          # the pids you started, never by name
```
