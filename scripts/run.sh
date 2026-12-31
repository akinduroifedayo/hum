#!/bin/bash
# run.sh <parallel> < list of "HEAD script args": runs them that many at a time and prints the machine load.
xargs -P "$1" -L 1 bash -c 'HEAD_NAME=$0 timeout 170 node scripts/$1.mjs "${@:2}" || echo "FAILED $0 $*"' ; echo "load $(cut -d' ' -f1-3 /proc/loadavg)"
