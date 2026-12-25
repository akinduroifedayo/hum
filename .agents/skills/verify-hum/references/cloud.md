# Cloud containers

How to run the launcher on a Linux container, such as a Claude Code cloud session. It covers web, the server API and the Android app. The iPhone Simulator needs a Mac, so report the iPhone as not run.

Three things differ from the Mac:

- **User.** PostgreSQL won't start as root, and the container runs as root. Give the scratch checkout to another user and launch as that user.
- **PostgreSQL.** Debian and Ubuntu keep `initdb` and `pg_ctl` outside the folders the launcher searches. Set `HUM_PG_BIN`.
- **pnpm.** The launcher wants the exact version in `packageManager`. If the image has another, install that version in the scratch folder and put it first on `PATH`.

The `slot` commands and machine load limits in [SKILL.md](../SKILL.md) are for Ife's Mac. Skip them here.

Run this from the source checkout, in place of steps 0 and 1. It uses the `postgres` user that the PostgreSQL package creates.

```sh
REPO="$(git rev-parse --show-toplevel)"
REVISION="${HUM_VERIFY_REVISION:-$(git rev-parse HEAD)}"
ROOT="$(mktemp -d /srv/hum-verify.XXXXXX)"
PNPM="$(node -p 'require("./package.json").packageManager')"
git clone --no-hardlinks "$REPO" "$ROOT/checkout"
git -C "$ROOT/checkout" checkout --detach "$REVISION"
npm install --prefix "$ROOT/pnpm" "$PNPM"
mkdir "$ROOT/home"
chown -R postgres "$ROOT"
cd "$ROOT/checkout"

as_user() {
  setpriv --reuid=postgres --regid=postgres --clear-groups env \
    HOME="$ROOT/home" PATH="$ROOT/pnpm/node_modules/.bin:$PATH" \
    HUM_PG_BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | tail -1)")" "$@"
}
as_user node .agents/skills/verify-hum/scripts/hum-verify.mjs start \
  --evidence "$ROOT/evidence" --web-port 5867 --server-port 4867 --pg-port 54867
```

Add `HUM_FIXTURE=<mode>` before `node` for a [fixture mode](../features/README.md). Run `doctor` through `as_user` as well, with the same `ROOT`. Drive web with the container's headless Chromium through Playwright, using the [feature map](../features/README.md).

A container may stop background jobs once a turn ends, so launch, drive and clean up in one turn. To stop, send SIGINT to the launcher's own `node` process, then check the ports and `cleanup.txt` as in [Cleanup](../SKILL.md#5-cleanup).

## Android app

With no `/dev/kvm`, the emulator runs in software on one core. That is slow, but Hum signs in, syncs and draws at Pixel 7 size. Use it for how a screen looks and for simple journeys. Speed, animation and gestures need the Mac. The image also has no status bar or navigation bar, so check spacing against them on the Mac.

[android-cloud.sh](../scripts/android-cloud.sh) does each step. Wait for the launcher's ready line, then run these as root:

```sh
export ROOT   # the run folder above
A=$ROOT/checkout/.agents/skills/verify-hum/scripts/android-cloud.sh
bash $A setup                            # emulator and Android image, about a minute
bash $A build                            # release app, about 8 minutes
bash $A boot                             # about 10 minutes the first time, 5 after that
bash $A launch                           # install and open Hum, about 4 minutes
bash $A signin dana.reyes@example.test   # returns once Hum has synced
bash $A shot 02-today                    # evidence/android/02-today.png
bash $A tap Work                         # a label on screen; `labels` lists them
bash $A stop
```

- `build` and `boot` can outlast a 10-minute command limit. Run them in the background and wait in the same turn.
- Run `build` before `boot`. Building beside the emulator and Metro ran a 16 GB container out of memory.
- `build` makes a release app that may use this run's plain `http` server. Its JavaScript is inside it, so rebuild after a code change. The debug app took 8 minutes to show its first screen here, and Hum's requests timed out.
- Maven Central throttles shared cloud addresses. If `build` can't download from it, add a Gradle init script in `~/.gradle/init.d` that uses Google's mirror, `https://maven-central.storage-download.googleapis.com/maven2/`. Ife's `hum` cloud environment already has one.
- Hum says "No connection" when the emulator is too busy to answer in time, then recovers. Run `synced` to wait for that before `shot`.
- Record the phone as `Android 15 emulator in software, release app` in the verdict. For the installed-JS receipt, save the SHA-256 of `app-release.apk` and of the installed copy, as [android.md](android.md#installed-js-receipt) does for the debug one. They must match.
