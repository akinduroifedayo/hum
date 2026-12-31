#!/bin/bash
# name rev web server pg
R=/srv/v/$1; mkdir -p $R/home
git clone -q --no-hardlinks /home/user/hum $R/checkout; git -C $R/checkout -c advice.detachedHead=false checkout -q --detach $2
chown -R postgres $R; cd $R/checkout
exec setpriv --reuid=postgres --regid=postgres --clear-groups env HOME=$R/home PATH="/srv/v/pnpm/node_modules/.bin:$PATH" HUM_PG_BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | tail -1)")" node .agents/skills/verify-hum/scripts/hum-verify.mjs start --evidence $R/evidence --web-port $3 --server-port $4 --pg-port $5
