# Cloud containers

How to run the launcher on a Linux container, such as a Claude Code cloud session. It covers web and the server API. The iPhone Simulator needs a Mac. The Pixel Emulator needs `/dev/kvm`, which these containers don't have. Report both phones as not run.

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
