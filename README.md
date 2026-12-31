# Report form timing on Android, issue 1693, alternating blocks

Result: inconclusive on p95, no difference in the median. Pixel 7 emulator on a shared Mac.

A = trunk e08094a38. B = changed 072fc00cd. C and D are both trunk, the same-build control.
Order: A1 B1 B2 A2, then C1 D1 D2 C2, then B3 A3 A4 B4. Each block: reinstall keeping the session, relaunch, 3 warm-ups dropped, 10 timed runs. One server from 072fc00cd, same probe, account and machine as commit 19c9af05.
The last four blocks ran after a break, on a fresh server with the same seed.

`form` is the press to the second frame after the sheet's first commit. `match - form` exists for B only. results.txt holds medians and nearest-rank p95 with 95% ranges, resampling blocks and then runs. With 4 blocks a side (2 in the control) those ranges are rough. The first three lines of each jsonl file are the warm-ups.
