# Live checks

Invented records (`pms` fixture). Web ran the development build; Android ran the release app on an Android 15 emulator in software.

| Check | Result |
|---|---|
| First visit | Last 30 days, compared with the 30 before, up to the same time |
| PM compliance | 12 weeks: 1 of 2 (50%). 30 days: 0 of 1. Same on web and Android |
| 10 to 20 Dec, comparison off | Kept after a reload and in a second browser. Another person's report did not change |
| Priority P3 | Filtered figures show no site target. PM compliance moves under "Not filtered by priority" |
| Dated Home pin | Opens 1 Nov to 20 Dec. The overview keeps its own dates |
| Site midnight | Last 30 days moved from 30 Nov–29 Dec to 1–30 Dec on reload. A page left open keeps its labelled dates until it reads again |
| Offline | Choice applies, says it will be saved on reconnect, then is |
| Failed save | Says so, and Try again saves it |
| Two windows at once | The last choice wins, with no error |
| Access removed while open | Figures go on the next change of dates, also when only the save is sent |
| Android restart | Dates kept. Report figures are not kept offline across a restart, as before |
| Keyboard, 390, 820 and 1280 px, dark | Work, with no sideways overflow. At 390 px the comparison select is cut to "Compare with pre…"; the full dates are in the line below |

Not run: iPhone, TalkBack and VoiceOver, and large text on web. The Android build has the branch before `main` was merged in; no phone report file changed after it.
