#!/usr/bin/env bash
# Runs Hum's Android app in a cloud container that has no /dev/kvm. See references/cloud.md.
set -euo pipefail
: "${ANDROID_HOME:?}" "${ROOT:?Set ROOT to the run folder from references/cloud.md}"
SERVER_PORT=${SERVER_PORT:-4867}
OUT=${OUT:-$ROOT/evidence/android}
AVD=hum-cloud
PORT=5582
IMAGE='system-images;android-35;aosp_atd;x86_64'
APK=$ROOT/checkout/apps/mobile/android/app/build/outputs/apk/release/app-release.apk
LOG=$ROOT/evidence/logs/android-emulator.log
PID_FILE=$ROOT/android-home/emulator.pid
export ANDROID_AVD_HOME=$ROOT/android-home/avds ANDROID_USER_HOME=$ROOT/android-home/user
# The emulator reads this too, to tell adb about itself.
export ANDROID_ADB_SERVER_PORT=5684
mkdir -p "$ANDROID_AVD_HOME" "$ANDROID_USER_HOME" "$OUT"

ad() { timeout "${LIMIT:-60}" "$ANDROID_HOME/platform-tools/adb" -s "emulator-$PORT" "$@"; }
prop() { ad shell getprop "$1" 2>/dev/null | tr -d '\r' || true; }
say() { echo "[android-cloud] ${SECONDS}s $*"; }

# wait_for <seconds> <what> <command...>: fails at the limit, or as soon as the emulator has died.
wait_for() {
  local end=$((SECONDS + $1)) what=$2
  shift 2
  until "$@" 2>/dev/null; do
    if ! kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
      echo "The emulator stopped while waiting for: $what" >&2
      tail -n 5 "$LOG" >&2
      return 1
    fi
    if [ "$SECONDS" -ge "$end" ]; then
      echo "Gave up waiting for: $what" >&2
      return 1
    fi
    sleep 4
  done
}

setup() {
  (yes || true) | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$ANDROID_HOME" emulator "$IMAGE" >/dev/null
  [ -d "$ANDROID_AVD_HOME/$AVD.avd" ] ||
    echo no | "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd -n "$AVD" -d pixel_7 -k "$IMAGE" >/dev/null
}

# A release build: the debug one takes minutes to parse its JavaScript here, and Hum's requests time out.
build() {
  cd "$ROOT/checkout/apps/mobile"
  # The container is root and the checkout is not.
  export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0='*'
  CI=1 pnpm exec expo prebuild --platform android --no-install
  cd android
  # Lets the release app use this run's http server. android/ is generated and never committed.
  mkdir -p app/src/release
  cp app/src/debug/AndroidManifest.xml app/src/release/AndroidManifest.xml
  ./gradlew --no-daemon :app:assembleRelease -PreactNativeArchitectures=x86_64 \
    -Dorg.gradle.jvmargs='-Xmx4g -XX:MaxMetaspaceSize=1g' -x lintVitalRelease -x lintVitalAnalyzeRelease
}

is_root() { [ "$(ad shell id -u | tr -d '\r')" = 0 ]; }
booted() { [ "$(prop sys.boot_completed)" = 1 ]; }

boot() {
  # The emulator refuses to run without hardware help unless this is set.
  ANDROID_I_WANT_MY_TCG=yes nohup setsid "$ANDROID_HOME/emulator/emulator" -avd "$AVD" -port "$PORT" \
    -accel off -gpu swiftshader_indirect -cores 1 -memory 3072 \
    -no-window -no-audio -no-boot-anim -no-metrics -no-snapshot >"$LOG" 2>&1 &
  echo $! >"$PID_FILE"
  LIMIT=10 wait_for 400 'adb' ad shell true
  say 'adb is up'
  # Without a longer limit Android closes Hum for starting slowly. A start reads it from local.prop after the first.
  if [ "$(prop ro.hw_timeout_multiplier)" != 20 ]; then
    ad root >/dev/null
    LIMIT=10 wait_for 120 'adb as root' is_root
    ad shell 'echo ro.hw_timeout_multiplier=20 >/data/local.prop; chmod 644 /data/local.prop
      setprop ro.hw_timeout_multiplier 20; stop; start'
  fi
  LIMIT=30 wait_for 1200 'Android to start' booted
  say 'Android has started'
  # This test image draws nothing until drawing is switched on, and leaves Wi-Fi unjoined.
  LIMIT=180 ad shell 'setprop debug.hwui.drawing_enabled 1
    for s in window_animation_scale transition_animation_scale animator_duration_scale captive_portal_mode; do settings put global $s 0; done
    settings put system screen_off_timeout 1800000
    svc power stayon true; svc wifi enable; cmd wifi connect-network AndroidWifi open' >/dev/null
  say 'settings are in'
}

launch() {
  LIMIT=400 ad install -r "$APK"
  ad reverse "tcp:$SERVER_PORT" "tcp:$SERVER_PORT" >/dev/null
  ad shell pm grant com.hum.app android.permission.POST_NOTIFICATIONS
  LIMIT=180 ad shell am start -W -n com.hum.app/.MainActivity >/dev/null
  # The screen stays blank for up to a minute after the start.
  wait_for 300 "Hum's first screen" hum_shown
  say 'Hum is open'
}

# Removes the last dump first, because uiautomator can fail and still exit 0.
dump() { ad shell 'rm -f /sdcard/hum.xml; uiautomator dump /sdcard/hum.xml >/dev/null; cat /sdcard/hum.xml'; }
has() { local seen; seen=$(dump) && grep -qE "$1" <<<"$seen"; }
hum_shown() { has '<node[^>]*text="[^"]+"[^>]*package="com.hum.app"'; }
password_focused() { has '<node[^>]*focused="true"[^>]*password="true"'; }

labels() {
  dump | python3 -I -c '
import sys,re,xml.etree.ElementTree as E
for n in E.parse(sys.stdin).iter("node"):
  d=n.attrib; k=d.get("content-desc") or d.get("text"); b=list(map(int,re.findall(r"\d+",d["bounds"])))
  if k and len(b)==4: print(d["class"].split(".")[-1],k.translate({10:" ",0xa0:" ",0x2011:"-"}),(b[0]+b[2])//2,(b[1]+b[3])//2,sep="\t")'
}

# tap <label> [class], trying for about two minutes.
tap() {
  local at
  for _ in 1 2 3 4 5; do
    at=$(labels | awk -F '\t' -v n="$1" -v c="${2:-}" '$2==n && (c=="" || $1==c) && !seen++ {print $3, $4}') || true
    # shellcheck disable=SC2086
    if [ -n "$at" ]; then ad shell input tap $at; return; fi
    sleep 3
  done
  echo "nothing on screen is labelled: $1" >&2
  return 1
}

# shot <name>: saves the screen once two pictures in a row match, or after about 90 seconds.
shot() {
  local file=$OUT/$1.png last='' now=''
  for _ in 1 2 3 4 5 6 7 8; do
    ad exec-out screencap -p >"$file" || true
    # A blank 1080x2400 screen is about 15 KB. The plainest Hum screen is over 60 KB.
    if [ "$(stat -c %s "$file")" -gt 20000 ]; then
      now=$(sha256sum <"$file")
      [ "$now" != "$last" ] || { say "$file"; return; }
      last=$now
    fi
    sleep 8
  done
  [ -n "$last" ] || { rm "$file"; echo 'the screen is blank' >&2; return 1; }
  say "$file (the screen was still changing)"
}

signin() {
  local password
  password=$(sed -nE "s/^const password = [\"'](.*)[\"'];?$/\1/p" "$ROOT/checkout/scripts/dev-fixture.mjs")
  [ -n "$password" ] || { echo 'no fixture password found' >&2; return 1; }
  tap 'Server: Hum Cloud. Change'
  tap 'Server address' EditText
  ad shell input text "http://127.0.0.1:$SERVER_PORT"
  ad shell input keyevent 66
  ad shell input text "$1"
  ad shell input keyevent 66
  wait_for 120 'the password field' password_focused
  ad shell input text "'$password'"
  ad shell input keyevent 66
  say "signing in as $1"
  synced
}

# Hum shows a sync label until everything is in. It also says "No connection" while the emulator is
# too busy to answer in time, then recovers by itself.
is_synced() {
  local seen
  seen=$(labels) && grep -q $'\tHome\t' <<<"$seen" && ! grep -q $'\tSync: ' <<<"$seen"
}
synced() {
  wait_for 600 'Hum to sync' is_synced
  say 'Hum has synced'
}

stop() { ad emu kill; }

"$@"
