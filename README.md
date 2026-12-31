# Report form to available matches, issue 1693, phones

Baseline e08094a38, changed 072fc00cd55851abc50f02f50d362d6e7b89f06e. Times in ms from the press of "Report a problem". p95 is nearest rank.

| | runs | trunk form p95 (median) | changed form p95 (median) | match p95 (median) | form ratio | match ratio |
| --- | --- | --- | --- | --- | --- | --- |
| iPhone | 20 + 20 | 56.8 (32.4) | 56.4 (33.2) | 229.3 (166.1) | 0.99 | 4.04 |
| Android set 1, trunk first | 20 + 20 | 98.1 (67.6) | 119.1 (76.3) | 450.5 (336.5) | 1.21 | 4.59 |
| Android set 2, changed first | 20 + 20 | 103.9 (76.1) | 134.4 (76.9) | 435.1 (331.0) | 1.29 | 4.19 |

Both versions used release JavaScript with the same probe (`probe.ts`, `*.patch`), one server from 072fc00cd, one supervisor account, one machine and one device per platform. Two warm-up runs were dropped each time.

`form` is the second frame after the sheet's first commit. The probe then puts the whole draft in at once, so `match` leaves out typing time. `match` is the second frame after the link commits. The sheet's slide is not timed. `*lookups.jsonl` is the lookup time seen at the local relay.

Simulator and emulator on a shared Mac, so compare the ratios, not the raw times. The spread between runs is wide.
