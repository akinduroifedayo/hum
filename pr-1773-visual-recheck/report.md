# Web visual recheck of PR #1773

**PASS** for Web at `48c24c971b8544740cec46c25f03ee76908f7788`. Reviewer: Claude Opus 5.6, independent of the author.

- **Builds:** head `48c24c971`, and `d6f6acfeb` as the control. Each was a clean checkout with its own database, started by `hum-verify.mjs` with `HUM_FIXTURE=meter-pms`.
- **Browser:** headless Chromium. Sizes 390x844 (touch) and 1440x900, plus the ones named below.
- **Data:** invented. Dallas Plant 02 and Reno Plant 01 each have feeds of the same name. Ada and Mei are Admins; Ada uses the page, and Mei changes things through the signed-in API.
- **Observed:** DOM, focus, one accessibility snapshot, live-region text, requests, and the feed as the API returns it. No screen reader was run.

## Controls on d6f6acfeb
| Defect | Steps | Result |
|---|---|---|
| Stale turn off | Unit changed (390, tap), signal added (1440, Enter), signal removed (390, Space) | All three: turn off answered 200 and the feed went off. `a-base/log.md` |
| Notice crosses visits, showing | Turn on at 1440, turn off at 390, then Reno | Old message shown at Reno |
| Queued | Turn on, then save, short 1440 window | Both old messages shown at Reno, the second announced there and shown again at Dallas |
| Waiting | Save, tight dialog, short 1440 window | Old message shown at Reno |
| Role change with the answer held | Save, 1440 | Old message shown and announced after the change |

Logs: `b-base/`. The late and return cases were not controlled: the author's own log says d6f6acfeb already passed them.

## Results on the head
| Case | 390 | 1440 |
|---|---|---|
| A. Stale turn off: unit, add, remove, each by pointer, Enter and Space | 9 of 9 | 9 of 9 |
| B. Notices and visits | 23 of 23 | 23 of 23 |
| C. Tight dialog | 9 of 9 | 6 of 6 |
| D. Live regions, over A to C | each message once, none from an old visit | same |
| E. Appearance | pass | pass |

### A
Each run: open Turn off, Mei makes one change, press five times, then three more on the conflict.
- One request, answered 409. The feed stays on at the same version.
- The dialog becomes `<name> has changed`. Its only action is `Close`, beside the header's ×, which also closes.
- Focus: × (Close) on open; the notice on conflict; `Turn off…` after closing, or `Turn on changes…` when a change waits; × on reopen; `Turn on…` after success.
- Tapping or pressing on at the same place or key sent nothing and did not close the dialog.
- Closed with the button, with Tab then Enter, and with Escape. Reopened (from More when a change waits), Turn off answered 200 and the feed was off.
- The ordinary question does not list signals, by design. "Current" is shown by the conflict's list, by the page, and by the second request being accepted.

### B
| Mode | Actions | How |
|---|---|---|
| Showing | on, off, save, remove | Real site switch, 5 s at Reno, a new action at Reno, back, a new action at Dallas |
| Queued | on or off, then a save | The first message shows with the second behind it |
| Waiting | on, save, remove | Behind a tight dialog; the switch comes right after Escape |
| Answer after the switch | on, off, save, remove | Response held in the browser |
| Answer after going away and back | on, off, save, remove | Same |
| Role added while held | on, off, save, remove | Mei gives Ada Planner too |
| Admin role lost while held | on, save | Mei takes it away. Nothing forged |

- Queued and waiting at 1440 used a 1440x300 window and a long name, because a normal desktop window has room for the toast.
- With an answer held, the busy dialog blocks the site button, Escape and Ctrl+K. Those switches were made by a scripted click on the real controls.
- For "role added", one events poll was answered with a made-up 403 so the page read the session again. It leaves "Only an Admin…" on the list after a remove; that is from the made-up answer.
- After losing the Admin role, Hum says only `Only an Admin at Dallas Plant 02 can set up machine feeds.`
- Not tried: a switch while the tight dialog is still open. The dialog blocks it.

### C
| Case | Result |
|---|---|
| Add signal, 390x844 and 390x480 | Waits, then 4 s in the ordinary place |
| Add signal opened before the toast first shows, both sizes | First shown and announced after closing, for 4 s |
| `Discard your changes?`, 390x844, 390x480 and 1440x240 | Waits through the question and Keep editing, then shows |
| `Discard your changes?`, 1440x900 | Fits, so it shows beside it |
| Rename, 390x844 and 1440x300; Test an event, 1440x500 | Waits, then shows |
| Add signal, 1440x900 | Fits, so it shows at once |
| Turn off growing into the conflict | 390x844: moves up above it. 390x480: steps back and waits. 1440x900: stays |

After each paint a sampler looked for a toast over a dialog: none in any run. A toast forced onto a dialog was caught, so the sampler works. A toast under the pointer stays until the pointer leaves, by design.

### E
Light with motion; dark with reduced motion. Short and long (about 90 characters) names. 390x844, 1440x900, 320x640, and 200% zoom as half the width and height at twice the pixel density (720x450, 195x422).
- Lowest text contrast 5.36:1 light, 6.59:1 dark. No sideways overflow.
- Dialog buttons are 44px high at 390 and 32px at 1440.
- With reduced motion the toast and dialog only fade.
- At 195x422 the conflict's text area is short but scrolls by keyboard from the focused notice, and Close stays in view.

Not applicable: loading, empty and offline states, which these fixes don't touch. Permission is covered in B.

## Findings
None blocking. Minor, and outside these fixes:
- × is 28x28 and Dismiss 28px high on touch at 390. A full-width 44px Close sits below ×.
- At 195x422 the Turn off question scrolls as a whole, so Keep on starts below the window's end.

## Recordings
`rec/`, sign-in cut off. `before` is d6f6acfeb and `after` is the head, same size, theme and feed name. `rec/log.md` counts from sign-in, not from the start of the file.
