# Web visual evidence for #1764 (#1725), scenarios A to F

Every file here was captured on `e4971da09cbed34df753e029ffebb9f5700829f3`. It says nothing about later commits. Invented data only. Evidence only: do not merge.

Two disposable `verify-hum` instances on that SHA, Chromium, 1440 x 1000. E and F pictures are at 2x density, the rest at 1x. Nobody edited the app.

| Files | What they show |
| --- | --- |
| `A1` to `A4`, `videos/A.mp4` | Guest saves for later, the reload lands, leaves, reopens, completes, reloads the page |
| `B-1`, `B-2`, `videos/B.mp4` | Work order read held about 2.6 s; the guest fills what is missing and completes before it lands |
| `Bfull-1`, `Bfull-2` | The same with every field filled before the save, held about 2.2 s |
| `C-503-1`, `C-503-2` | The read after the save answers 503 |
| `C-dropped-1`, `C-dropped-2`, `videos/C-dropped.mp4` | The connection drops after the save, then returns |
| `D1`, `D2` | Casing and the note cleared on purpose, then completed |
| `S1`, `S2`, `E1` | Staff close-outs, reloaded |
| `E2-*` | Staff: the final complete request answers 503 once, then the retry |
| `F1`, `F2` | Guest: Confirm all, and Dismiss, on a proposal |
| `F3`, `F4` | Guest: Try again on a failed draft, and Confirm all from the completed summary |

`logs/` holds each step's form values, focus, request bodies and server record, plus the web test output. `logs/F5-log.txt` (Try again from the completed summary) has no picture.

Proposals in F: a real recording was sent and verified through Hum's own sync and media routes, and Hum's gateway drafted from a stub on loopback (`logs/loopback-stub.mjs.txt`). No real provider was used. 503s, held answers and the dropped connection were made at the browser's network layer.
