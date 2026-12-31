# #1766 fix-only native visual recheck, 2070ed00e3f88b9c833d9154ce8733e93bf2095a

iPhone 18 Pro simulator and Pixel 7 emulator, exact-head phone builds and server. Invented data only. Requests were counted at a relay between the phone and Hum.

| Files | Case |
| --- | --- |
| v1, fi-1 / v5, mv-1 | Six fast taps from "Review change" / "Review move": one review, no save |
| v2, fi-2 / v6, mv-2 | Plan changed on the server, then a fast burst: the save is refused, new review needed, nothing written |
| v3, fi-3 / v7, mv-3 | Intended confirm, double tapped: one save |
| v4, fi-4, fi-5 | Fill with its reply lost, then fast taps on "Check outcome" |
| iOS v9, mv-7; Android v8, mv-4, mv-5 | Move with its reply lost, then fast taps on "Check outcome" |
| iOS v8, mv-4 to mv-6 | Move that never reached Hum: "Check outcome" stays. main has the same code for this |
