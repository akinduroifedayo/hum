#!/bin/bash
# queue.sh <jobs file> <parallel>: "file flow size group shard" per line; finished shards are listed in done.txt.
xargs -P "$2" -L1 bash -c 'timeout 280 node run.mjs "$@" && echo "$@" >> /srv/ev/done.txt || echo "FAIL $*"' _ < "$1"; echo ALLDONE
