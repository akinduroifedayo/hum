ROOT=./head; cd $ROOT/checkout
exec setpriv --reuid=postgres --regid=postgres --clear-groups env -u DATABASE_URL -u HUM_URL -u PORT HOME=$ROOT/home PATH="$ROOT/pnpm/node_modules/.bin:$PATH" HUM_PG_BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | tail -1)")" HUM_WEB_PORT=5867 HUM_SERVER_PORT=4867 HUM_PG_PORT=6867 node scripts/dev.mjs
