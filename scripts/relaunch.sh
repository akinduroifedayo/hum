ROOT=./head; cd $ROOT/checkout
exec setpriv --reuid=postgres --regid=postgres --clear-groups env HOME=$ROOT/home PATH="$ROOT/pnpm/node_modules/.bin:$PATH" HUM_PG_BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | tail -1)")" node .agents/skills/verify-hum/scripts/hum-verify.mjs $1 --evidence $ROOT/evidence-2 ${@:2}
