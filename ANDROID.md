# Android sync verification for Hum #204 and #182

Tested a synthetic Clover fixture, Pixel 7 API 35, Expo Go SDK 58, real Hum API, PostgreSQL and the phone's SQLite. Baseline was main at de0ff63. The runtime matrix below, the error-card captures and the manual retry used the compiled f1d768b bundle.

## Reconnect

Compass approved this target for Android and for iOS under #78.

> The first queued push reaches the API within 15 seconds of the API becoming reachable, while the phone is signed in, the app is in the foreground and the network is usable.

On baseline, the phone kept three changes queued for 62 seconds after the API came back. PostgreSQL had zero matching rows and receipts. A new edit pushed the queue. [Baseline screenshot](before-passive-reconnect.png)

| Candidate check | First push at the API | Last push confirmed | Server readback |
| --- | ---: | ---: | --- |
| Foreground, connection to API restored | 2.1 s | 2.1 s | One row and one receipt |
| Foreground, one request deliberately left hanging | 12.7 s | 12.8 s | One row and one receipt |
| Offline relaunch, add, rename and move | 4.9 s | 9.9 s | One correctly moved row, three distinct change receipts, one create and two update audit entries |
| 50 distinct queued creates | 1.0 s | 1.4 s | 50 rows, 50 unique codes, 50 receipts and 50 create audit entries |

The 50-change run seeded the isolated device queue through Hum's own store APIs and measured the time until the last HTTP push response. The pull completed in 1.6 s. An earlier candidate measured 4.1 s for foreground reconnect with an artificial forwarding delay and 2.5 s for all 50 uploads. In the hung-request run, the app had a queued push waiting for an answer when the API became reachable. The request timeout and retry brought the next push in before the 15-second target. In the offline relaunch case the fixture dropped a committed reply, so the phone retried the same change. Its audit and receipt counts showed one application per change.

[Queued before reconnect](three-queued.png) · [Uploading as the push begins](three-uploading.png) · [Synced after pull](three-synced.png) · [50 queued](exact-batch-queued.png) · [50 synced](exact-batch-synced.png)

## Try again

On the old build, pressing Try again sent no request. The new zero-queue card shows the approved message. A persistent cursor refusal made a real manual retry issue two pulls and bring the card back as a new failure. After the API recovered, Try again cleared the card. With one and two queued edits, Android showed both approved strings. With two queued edits, Try again sent a push before a pull, cleared the banner, and PostgreSQL recorded two unique changes once each. Focused tests also check dismissal across re-renders and one person's outbox staying with that person's bearer session.

[Sync error before](before-sync-error.png) · [Sync error after](after-sync-error.png) · [One queued](Qa204TryA.png) · [Two queued](Qa204TryB.png)

## Gates

Lint, typecheck, build, app and package tests, and all four proofs passed on a dedicated local PostgreSQL cluster. The Android and iOS bundles built. The independent Shipping verifier exercised the exact f1d768b head with live Hono and PostgreSQL and on-disk SQLite, including a hung request, a dropped reply and two account tokens. [Independent verdict](https://github.com/akinduroifedayo/hum/pull/209#issuecomment-7384151578)

The iOS runtime was unavailable on this Mac. [Native iOS follow-up](https://github.com/akinduroifedayo/hum/issues/78)
