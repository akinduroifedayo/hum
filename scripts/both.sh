# Runs one script at both widths, side by side. both.sh <script> <outname> <args after size...>
s=$1; o=$2; shift 2
for z in 320 1440; do node $s.mjs ../results/$o-$z.jsonl $z "$@" & done; wait; node sum.mjs ../results/$o-*.jsonl
