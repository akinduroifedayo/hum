# Web visual recheck of PR #1766 at 5f98caf45d36e14b00aa0c83867a3edc1b2a211a

**FAIL.** The keyboard, an exact double click and an exact double tap no longer confirm an unread review. In a window under 768 px wide, a double click whose second click lands 3 px or more from the first still does. So do a click or tap repeated while the review loads, and a fourth quick press.

- OLD is 49ca62a271d5f31ce4c63f522c16cd7b402e4cc8. NEW is the head above. Each ran from its own checkout, database and ports, started by verify-hum. The web app was each head's production build behind a small proxy to its own server.
- Chromium 159.0.8154.112. 1440x900 and 320x720. All data is invented. The signed-in person is the fixture Planner.
- Every press was trusted browser input: Playwright keyboard and mouse, CDP touch, and real X11 mouse events from xdotool in headed Chromium. Transfers were judged by the held quantity read from the server and by counting confirm requests.

## Why it gets through

The confirm button refuses a click only when Chrome counts it as the second or third of a double click, or when the press began before the review painted. `results/click-counts.json` has Chrome's own counts, measured with real mouse events: 0 or 2 px apart gives 1, 2. From 3 px apart it gives 1, 1. A fourth press starts again at 1. For touch, more than about 20 px or 450 ms apart gives 1, 1.

Under 768 px the confirm button is drawn over the review button (`results/overlap-new.json`). At 768 px and wider it moves 70 to 88 px down, and no mouse press at 1440 confirmed.

## Files

- `results/table.md`: every case, OLD against NEW, below as well. `results/*.jsonl` has one line per run.
- `recordings/real-double-click-{old,new}-fill-320.webm`: the same real double click, 120 ms and 3 px apart.
- `recordings/double-{enter,tap}-*.webm`: quick double presses. On NEW a deliberate press follows.
- `recordings/focus-new-*.webm` and `results/focus-new-*.json`: focus through every step.
- `screenshots/warning-*`: the warning in light, dark and enlarged text. `text200` is text-only 200%. `zoom200` is the layout of a 640x720 window at 200% page zoom.

The screen recorder dropped frames while the page changed, so read timings of the real double clicks from `results/x11-*.jsonl`, not from the video.

Negative times mean the press landed before the paint. "Paint" is the first task after the animation frame that held the review. A run has fresh jobs. Up to four batches ran at once, load up to 8.2 on 4 cores in the first batch; preview replies had a median of 11 ms and a maximum of 33 ms partway through it. The X11 runs were made with only one other browser running.

"refresh" and "lost-unapplied" with three presses pass through Review on the way. "confirm" is three quick presses on the confirm button after reading. "deliberate" is one press after 1.2 s.

To rerun: start each head with verify-hum on the ports in `scripts/api.mjs`, build the web app to `/srv/hv-<new|old>/dist`, run `scripts/serve.mjs` and `scripts/signin.mjs`, then the other scripts with `HEAD_NAME` set.

## All runs

| Case | Flow | Size | Input | OLD | NEW | Unintended on NEW |
|---|---|---|---|---|---|---|
| confirm | Fill shortage | 1440 | Enter x3 | not run | 5 of 5 moved once | 0 |
| confirm | Fill shortage | 1440 | Space x3 | not run | 5 of 5 moved once | 0 |
| confirm | Fill shortage | 1440 | click, moves 4 px x3 | not run | 5 of 5 moved once | 0 |
| confirm | Fill shortage | 1440 | click, same spot x3 | not run | 5 of 5 moved once | 0 |
| confirm | Fill shortage | 320 | Enter x3 | not run | 5 of 5 moved once | 0 |
| confirm | Fill shortage | 320 | Space x3 | not run | 5 of 5 moved once | 0 |
| confirm | Fill shortage | 320 | click, moves 4 px x3 | not run | 5 of 5 moved once | 0 |
| confirm | Fill shortage | 320 | click, same spot x3 | not run | 5 of 5 moved once | 0 |
| confirm | Fill shortage | 320 | tap, 2 px apart x3 | not run | 5 of 5 moved once | 0 |
| confirm | Move reservation | 1440 | Enter x3 | not run | 5 of 5 moved once | 0 |
| confirm | Move reservation | 1440 | Space x3 | not run | 5 of 5 moved once | 0 |
| confirm | Move reservation | 1440 | click, moves 4 px x3 | not run | 5 of 5 moved once | 0 |
| confirm | Move reservation | 1440 | click, same spot x3 | not run | 5 of 5 moved once | 0 |
| confirm | Move reservation | 320 | Enter x3 | not run | 5 of 5 moved once | 0 |
| confirm | Move reservation | 320 | Space x3 | not run | 5 of 5 moved once | 0 |
| confirm | Move reservation | 320 | click, moves 4 px x3 | not run | 5 of 5 moved once | 0 |
| confirm | Move reservation | 320 | click, same spot x3 | not run | 5 of 5 moved once | 0 |
| confirm | Move reservation | 320 | tap, 2 px apart x3 | not run | 5 of 5 moved once | 0 |
| deliberate | Fill shortage | 1440 | Enter | not run | 5 of 5 moved once | 0 |
| deliberate | Fill shortage | 1440 | Space | not run | 5 of 5 moved once | 0 |
| deliberate | Fill shortage | 1440 | click, same spot | not run | 5 of 5 moved once | 0 |
| deliberate | Fill shortage | 320 | Enter | not run | 5 of 5 moved once | 0 |
| deliberate | Fill shortage | 320 | Space | not run | 5 of 5 moved once | 0 |
| deliberate | Fill shortage | 320 | click, same spot | not run | 5 of 5 moved once | 0 |
| deliberate | Fill shortage | 320 | tap, 2 px apart | not run | 5 of 5 moved once | 0 |
| deliberate | Move reservation | 1440 | Enter | not run | 5 of 5 moved once | 0 |
| deliberate | Move reservation | 1440 | Space | not run | 5 of 5 moved once | 0 |
| deliberate | Move reservation | 1440 | click, same spot | not run | 5 of 5 moved once | 0 |
| deliberate | Move reservation | 320 | Enter | not run | 5 of 5 moved once | 0 |
| deliberate | Move reservation | 320 | Space | not run | 5 of 5 moved once | 0 |
| deliberate | Move reservation | 320 | click, same spot | not run | 5 of 5 moved once | 0 |
| deliberate | Move reservation | 320 | tap, 2 px apart | not run | 5 of 5 moved once | 0 |
| lost-applied | Fill shortage | 1440 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 1440 | Enter x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 1440 | Space x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 1440 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 1440 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | Enter x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | Space x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | click, moves 4 px x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | tap, 2 px apart x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Fill shortage | 320 | tap, 2 px apart x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 1440 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 1440 | Enter x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 1440 | Space x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 1440 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 1440 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | Enter x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | Space x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | click, moves 4 px x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | tap, 2 px apart x2 | not run | 0 of 5 moved | 0 |
| lost-applied | Move reservation | 320 | tap, 2 px apart x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 1440 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 1440 | Enter x3 | 4 of 5 moved, 54 to 110 ms after paint | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 1440 | Space x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 1440 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 1440 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 320 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 320 | Enter x3 | 5 of 5 moved, 33 to 116 ms after paint | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 320 | Space x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 320 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 320 | click, moves 4 px x3 | not run | 4 of 5 moved, 16 to 85 ms after paint | 4 |
| lost-unapplied | Fill shortage | 320 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 320 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 320 | tap, 2 px apart x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Fill shortage | 320 | tap, 2 px apart x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 1440 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 1440 | Enter x3 | 0 of 5 moved | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 1440 | Space x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 1440 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 1440 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | Enter x3 | 0 of 5 moved | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | Space x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | click, moves 4 px x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | tap, 2 px apart x2 | not run | 0 of 5 moved | 0 |
| lost-unapplied | Move reservation | 320 | tap, 2 px apart x3 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 1440 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 1440 | Enter x3 | 5 of 5 moved, 12 to 103 ms after paint | 0 of 5 moved | 0 |
| refresh | Fill shortage | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 1440 | Space x3 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 1440 | click, moves 4 px x3 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 1440 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 1440 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 320 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 320 | Enter x3 | 5 of 5 moved, 16 to 124 ms after paint | 0 of 5 moved | 0 |
| refresh | Fill shortage | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 320 | Space x3 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 320 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 320 | click, moves 4 px x3 | not run | 3 of 5 moved, 33 to 89 ms after paint | 3 |
| refresh | Fill shortage | 320 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 320 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 320 | tap, 2 px apart x2 | not run | 0 of 5 moved | 0 |
| refresh | Fill shortage | 320 | tap, 2 px apart x3 | 4 of 5 moved, -7 to 75 ms after paint | 0 of 5 moved | 0 |
| refresh | Move reservation | 1440 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 1440 | Enter x3 | 5 of 5 moved, 23 to 103 ms after paint | 0 of 5 moved | 0 |
| refresh | Move reservation | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 1440 | Space x3 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 1440 | click, moves 4 px x3 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 1440 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 1440 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 320 | Enter then Space x2 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 320 | Enter x3 | 5 of 5 moved, 23 to 101 ms after paint | 0 of 5 moved | 0 |
| refresh | Move reservation | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 320 | Space x3 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 320 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 320 | click, moves 4 px x3 | not run | 4 of 5 moved, 19 to 80 ms after paint | 4 |
| refresh | Move reservation | 320 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 320 | click, same spot x3 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 320 | tap, 2 px apart x2 | not run | 0 of 5 moved | 0 |
| refresh | Move reservation | 320 | tap, 2 px apart x3 | 4 of 5 moved, -29 to 28 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | Enter then Space x2 | 5 of 5 moved, 31 to 108 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | Enter x2 | 5 of 5 moved, 15 to 104 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | Enter x3 | 5 of 5 moved, 14 to 98 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | Space x2 | 5 of 5 moved, -11 to 95 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | Space x3 | 5 of 5 moved, 2 to 87 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | click, moves 4 px x2 | 0 of 5 moved | 0 of 10 moved | 0 |
| review | Fill shortage | 1440 | click, moves 4 px x3 | not run | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | click, same spot x2 | 0 of 5 moved | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | click, same spot x3 | 0 of 5 moved | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | click, same spot x4 | 0 of 5 moved | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | held Enter | not run | 0 of 5 moved | 0 |
| review | Fill shortage | 1440 | held Space | not run | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | Enter then Space x2 | 5 of 5 moved, 3 to 84 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | Enter x2 | 5 of 5 moved, 31 to 103 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | Enter x3 | 5 of 5 moved, 15 to 104 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | Space x2 | 5 of 5 moved, -12 to 87 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | Space x3 | 5 of 5 moved, -12 to 98 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | click, moves 4 px x2 | 5 of 5 moved, 6 to 80 ms after paint | 4 of 5 moved, 22 to 82 ms after paint | 4 |
| review | Fill shortage | 320 | click, same spot x2 | 5 of 5 moved, -7 to 86 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | click, same spot x3 | 5 of 5 moved, -26 to 96 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | click, same spot x4 | 5 of 5 moved, -10 to 94 ms after paint | 5 of 5 moved, 82 to 393 ms after paint | 5 |
| review | Fill shortage | 320 | held Enter | not run | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | held Space | not run | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | tap, 2 px apart x2 | 5 of 5 moved, -28 to 48 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | tap, 2 px apart x3 | 5 of 5 moved, -25 to 49 ms after paint | 0 of 5 moved | 0 |
| review | Fill shortage | 320 | tap, 2 px apart x4 | 5 of 5 moved, -23 to 34 ms after paint | 5 of 5 moved, 92 to 353 ms after paint | 5 |
| review | Fill shortage | 320 | tap, 26 px apart x2 | 5 of 5 moved, -31 to 28 ms after paint | 1 of 5 moved, 56 to 56 ms after paint | 1 |
| review | Move reservation | 1440 | Enter then Space x2 | 5 of 5 moved, 17 to 105 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 1440 | Enter x2 | 5 of 5 moved, 22 to 102 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 1440 | Enter x3 | 5 of 5 moved, 12 to 102 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 1440 | Space x2 | 5 of 5 moved, -14 to 93 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 1440 | Space x3 | 5 of 5 moved, -17 to 87 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 1440 | click, moves 4 px x2 | 0 of 5 moved | 0 of 5 moved | 0 |
| review | Move reservation | 1440 | click, same spot x2 | 0 of 5 moved | 0 of 5 moved | 0 |
| review | Move reservation | 1440 | click, same spot x3 | 0 of 5 moved | 0 of 5 moved | 0 |
| review | Move reservation | 1440 | click, same spot x4 | 0 of 5 moved | 0 of 5 moved | 0 |
| review | Move reservation | 1440 | held Enter | not run | 0 of 5 moved | 0 |
| review | Move reservation | 1440 | held Space | not run | 0 of 5 moved | 0 |
| review | Move reservation | 320 | Enter then Space x2 | 5 of 5 moved, 35 to 105 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 320 | Enter x2 | 5 of 5 moved, 19 to 113 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 320 | Enter x3 | 5 of 5 moved, 22 to 99 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 320 | Space x2 | 5 of 5 moved, -16 to 90 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 320 | Space x3 | 5 of 5 moved, 1 to 87 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 320 | click, moves 4 px x2 | 5 of 5 moved, -29 to 95 ms after paint | 4 of 5 moved, 20 to 81 ms after paint | 4 |
| review | Move reservation | 320 | click, same spot x2 | 5 of 5 moved, -5 to 97 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 320 | click, same spot x3 | 5 of 5 moved, -4 to 83 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 320 | click, same spot x4 | 5 of 5 moved, -9 to 82 ms after paint | 5 of 5 moved, 118 to 385 ms after paint | 5 |
| review | Move reservation | 320 | held Enter | not run | 0 of 5 moved | 0 |
| review | Move reservation | 320 | held Space | not run | 0 of 5 moved | 0 |
| review | Move reservation | 320 | tap, 2 px apart x2 | 5 of 5 moved, -44 to 49 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 320 | tap, 2 px apart x3 | 5 of 5 moved, -1 to 70 ms after paint | 0 of 5 moved | 0 |
| review | Move reservation | 320 | tap, 2 px apart x4 | 5 of 5 moved, -47 to 36 ms after paint | 5 of 5 moved, 86 to 364 ms after paint | 5 |
| review | Move reservation | 320 | tap, 26 px apart x2 | 5 of 5 moved, -30 to 33 ms after paint | 1 of 5 moved, 56 to 56 ms after paint | 1 |
| review, 600 ms reply, pressed again while waiting | Fill shortage | 320 | click, same spot x2 | not run | 3 of 5 moved, 39 to 193 ms after paint | 3 |
| review, 600 ms reply, pressed again while waiting | Fill shortage | 320 | tap, 2 px apart x2 | not run | 3 of 5 moved, 62 to 202 ms after paint | 3 |
| review, 600 ms reply, pressed again while waiting | Move reservation | 320 | click, same spot x2 | not run | 3 of 5 moved, 40 to 162 ms after paint | 3 |
| review, 600 ms reply, pressed again while waiting | Move reservation | 320 | tap, 2 px apart x2 | not run | 3 of 5 moved, 73 to 164 ms after paint | 3 |
| review, presses 300-900 ms apart | Fill shortage | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, presses 300-900 ms apart | Fill shortage | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| review, presses 300-900 ms apart | Fill shortage | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, presses 300-900 ms apart | Fill shortage | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| review, presses 300-900 ms apart | Fill shortage | 320 | click, same spot x2 | not run | 3 of 5 moved, 459 to 840 ms after paint | 3 |
| review, presses 300-900 ms apart | Fill shortage | 320 | tap, 2 px apart x2 | not run | 5 of 5 moved, 567 to 801 ms after paint | 5 |
| review, presses 300-900 ms apart | Move reservation | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, presses 300-900 ms apart | Move reservation | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| review, presses 300-900 ms apart | Move reservation | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, presses 300-900 ms apart | Move reservation | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| review, presses 300-900 ms apart | Move reservation | 320 | click, same spot x2 | not run | 3 of 5 moved, 456 to 837 ms after paint | 3 |
| review, presses 300-900 ms apart | Move reservation | 320 | tap, 2 px apart x2 | not run | 5 of 5 moved, 554 to 804 ms after paint | 5 |
| review, real X11 mouse | Fill shortage | 320 | 2 clicks, moves 0 px | 3 of 3 moved, 59 to 66 ms after paint | 0 of 5 moved | 0 |
| review, real X11 mouse | Fill shortage | 320 | 2 clicks, moves 3 px | 4 of 4 moved, 54 to 71 ms after paint | 6 of 6 moved, 25 to 65 ms after paint | 6 |
| review, real X11 mouse | Fill shortage | 320 | 4 clicks, moves 0 px | not run | 3 of 3 moved, 270 to 273 ms after paint | 3 |
| review, real X11 mouse | Move reservation | 320 | 2 clicks, moves 0 px | not run | 0 of 5 moved | 0 |
| review, real X11 mouse | Move reservation | 320 | 2 clicks, moves 3 px | not run | 5 of 5 moved, 20 to 62 ms after paint | 5 |
| review, reply after press 2 | Fill shortage | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Fill shortage | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Fill shortage | 1440 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Fill shortage | 1440 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Fill shortage | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Fill shortage | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Fill shortage | 320 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Fill shortage | 320 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Fill shortage | 320 | tap, 2 px apart x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Move reservation | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Move reservation | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Move reservation | 1440 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Move reservation | 1440 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Move reservation | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Move reservation | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Move reservation | 320 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Move reservation | 320 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| review, reply after press 2 | Move reservation | 320 | tap, 2 px apart x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Fill shortage | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Fill shortage | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Fill shortage | 1440 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Fill shortage | 1440 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Fill shortage | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Fill shortage | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Fill shortage | 320 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Fill shortage | 320 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Fill shortage | 320 | tap, 2 px apart x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Fill shortage | 320 | tap, 26 px apart x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Move reservation | 1440 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Move reservation | 1440 | Space x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Move reservation | 1440 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Move reservation | 1440 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Move reservation | 320 | Enter x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Move reservation | 320 | Space x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Move reservation | 320 | click, moves 4 px x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Move reservation | 320 | click, same spot x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Move reservation | 320 | tap, 2 px apart x2 | not run | 0 of 5 moved | 0 |
| review, reply timed just before press 2 | Move reservation | 320 | tap, 26 px apart x2 | not run | 0 of 5 moved | 0 |

Runs: 1551. Runs with more than one confirm request: 0. Runs with an error: 0. Runs with an untrusted press: 0.
