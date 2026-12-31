Runs 5827, errors 0, untrusted 0. Reopened sheet 1866, fresh page 3961.
Hold, painted to available (rows with the corrected paint stamp only): all n 2731, min 601.2, median 609.8, max 831.4; CPU 1x n 2415, min 601.2, median 609.6, max 735.5; CPU 8x n 316, min 602, median 611.8, max 831.4. Off at paint: 4248 of 4248. Button moved when it came on: 0.

| Group | runs | leaks | commits by a press after the hold | more than one POST | wrong stock | no new review offered | where later presses landed |
|---|---|---|---|---|---|---|---|
| 1 again during a 600 ms reply | 160 | 0 | 0 | 0 | 0 | 0 | before 546, after 71, gap 12, same 11 |
| 1 quick presses on applied | 200 | 0 | 0 | 0 | 0 | 0 | after 289, gap 42, before 24, same 5 |
| 1 quick presses on refresh | 200 | 0 | 0 | 0 | 0 | 0 | gap 29, after 322, before 6, same 3 |
| 1 quick presses on the review button | 612 | 0 | 34 | 0 | 0 | 0 | after 905, gap 56, before 34, same 13 |
| 1 quick presses on unapplied | 200 | 0 | 0 | 0 | 0 | 0 | after 327, before 15, gap 11, same 7 |
| 2 spans the hold / held key | 210 | 0 | 0 | 0 | 0 | 0 | hold 150 |
| 2 starts in the hold | 600 | 0 | 0 | 0 | 0 | 0 | hold 600 |
| 3 again-refresh | 160 | 0 | 0 | 0 | 0 | 0 | hold 160 |
| 3 again-second | 160 | 0 | 0 | 0 | 0 | 0 | hold 160 |
| 3 again-unapplied | 160 | 0 | 0 | 0 | 0 | 80 | hold 80 |
| 5 deliberate-1500 | 120 | 0 | 120 | 0 | 0 | 0 | on 120 |
| 5 deliberate-soon | 360 | 0 | 360 | 0 | 0 | 0 | on 360 |
| 5 honest press after a dropped one | 600 | 0 | 600 | 0 | 0 | 0 | hold 600, on 780 |
| A/B around the reply: applied | 432 | 0 | 0 | 0 | 0 | 0 | before 287, same 92, gap 53 |
| A/B around the reply: refresh | 522 | 0 | 0 | 0 | 0 | 0 | before 140, same 167, gap 215 |
| A/B around the reply: review | 576 | 0 | 0 | 0 | 0 | 0 | gap 274, same 157, before 144, after 1 |
| A/B around the reply: unapplied | 555 | 0 | 0 | 0 | 0 | 0 | same 167, before 123, gap 193, after 72 |

Presses around the reply:
- applied CPU 1x: {"before":112,"same":67,"gap":37}
- applied CPU 8x: {"before":175,"same":25,"gap":16}
- refresh CPU 1x: {"before":75,"same":114,"gap":90}
- refresh CPU 8x: {"before":65,"same":53,"gap":125}
- review CPU 1x: {"gap":129,"same":94,"before":65}
- review CPU 8x: {"gap":145,"before":79,"same":63,"after":1}
- unapplied CPU 1x: {"same":111,"before":54,"gap":80,"after":40}
- unapplied CPU 8x: {"before":69,"same":56,"gap":113,"after":32}

First honest press after a press dropped at 500 ms (delay after Confirm came on):
- mouse 160 ms: took 0 of 30 (261 to 289 ms after the dropped press); the one after it or it: 30
- mouse 60 ms: took 0 of 30 (155 to 198 ms after the dropped press); the one after it or it: 30
- mouse 260 ms: took 0 of 30 (353 to 384 ms after the dropped press); the one after it or it: 30
- mouse 420 ms: took 30 of 30 (516 to 568 ms after the dropped press); the one after it or it: 30
- mouse 700 ms: took 30 of 30 (799 to 820 ms after the dropped press); the one after it or it: 30
- tap 60 ms: took 0 of 30 (159 to 199 ms after the dropped press); the one after it or it: 30
- tap 260 ms: took 0 of 30 (359 to 397 ms after the dropped press); the one after it or it: 30
- tap 160 ms: took 0 of 30 (255 to 291 ms after the dropped press); the one after it or it: 30
- tap 420 ms: took 30 of 30 (516 to 538 ms after the dropped press); the one after it or it: 30
- tap 700 ms: took 30 of 30 (794 to 827 ms after the dropped press); the one after it or it: 30
- enter 60 ms: took 30 of 30 (159 to 191 ms after the dropped press); the one after it or it: 30
- enter 160 ms: took 30 of 30 (258 to 299 ms after the dropped press); the one after it or it: 30
- enter 420 ms: took 30 of 30 (520 to 551 ms after the dropped press); the one after it or it: 30
- enter 700 ms: took 30 of 30 (802 to 829 ms after the dropped press); the one after it or it: 30
- enter 260 ms: took 30 of 30 (346 to 400 ms after the dropped press); the one after it or it: 30
- space 60 ms: took 30 of 30 (162 to 185 ms after the dropped press); the one after it or it: 30
- space 160 ms: took 30 of 30 (260 to 300 ms after the dropped press); the one after it or it: 30
- space 260 ms: took 30 of 30 (361 to 404 ms after the dropped press); the one after it or it: 30
- space 700 ms: took 30 of 30 (802 to 823 ms after the dropped press); the one after it or it: 30
- space 420 ms: took 30 of 30 (521 to 584 ms after the dropped press); the one after it or it: 30

| Case | flow | width | runs | leaks | commits by a press after the hold | more than one POST | wrong stock | no new review offered | where later presses landed |
|---|---|---|---|---|---|---|---|---|---|
| after-dropped, enter, 160 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, enter, 160 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, enter, 160 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, enter, 160 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, enter, 260 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, enter, 260 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, enter, 260 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, enter, 260 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, enter, 420 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, enter, 420 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, enter, 420 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, enter, 420 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, enter, 60 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, enter, 60 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, enter, 60 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, enter, 60 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, enter, 700 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, enter, 700 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, enter, 700 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, enter, 700 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, mouse, 160 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, mouse, 160 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, mouse, 160 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, mouse, 160 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, mouse, 260 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, mouse, 260 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, mouse, 260 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, mouse, 260 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, mouse, 420 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, mouse, 420 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, mouse, 420 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, mouse, 420 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, mouse, 60 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, mouse, 60 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, mouse, 60 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, mouse, 60 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, mouse, 700 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, mouse, 700 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, mouse, 700 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, mouse, 700 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, space, 160 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, space, 160 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, space, 160 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, space, 160 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, space, 260 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, space, 260 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, space, 260 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, space, 260 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, space, 420 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, space, 420 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, space, 420 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, space, 420 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, space, 60 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, space, 60 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, space, 60 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, space, 60 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, space, 700 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, space, 700 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, space, 700 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, space, 700 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, tap, 160 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, tap, 160 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, tap, 160 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, tap, 160 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, tap, 260 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, tap, 260 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, tap, 260 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, tap, 260 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, tap, 420 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, tap, 420 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, tap, 420 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, tap, 420 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, tap, 60 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, tap, 60 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, tap, 60 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 10 |
| after-dropped, tap, 60 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 20 |
| after-dropped, tap, 700 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, tap, 700 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-dropped, tap, 700 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | hold 5, on 5 |
| after-dropped, tap, 700 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | hold 10, on 10 |
| after-paint, enter, at 0 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, enter, at 0 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, enter, at 0 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, enter, at 0 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, enter, at 100 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, enter, at 100 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, enter, at 100 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, enter, at 100 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, enter, at 300 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, enter, at 300 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, enter, at 300 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, enter, at 300 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, enter, at 500 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, enter, at 500 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, enter, at 500 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, enter, at 500 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, enter, at 575 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, enter, at 575 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, enter, at 575 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, enter, at 575 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, mouse, at 0 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, mouse, at 0 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, mouse, at 0 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, mouse, at 0 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, mouse, at 100 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, mouse, at 100 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, mouse, at 100 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, mouse, at 100 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, mouse, at 300 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, mouse, at 300 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, mouse, at 300 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, mouse, at 300 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, mouse, at 500 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, mouse, at 500 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, mouse, at 500 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, mouse, at 500 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, mouse, at 575 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, mouse, at 575 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, mouse, at 575 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, mouse, at 575 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, space, at 0 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, space, at 0 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, space, at 0 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, space, at 0 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, space, at 100 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, space, at 100 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, space, at 100 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, space, at 100 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, space, at 300 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, space, at 300 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, space, at 300 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, space, at 300 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, space, at 500 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, space, at 500 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, space, at 500 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, space, at 500 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, space, at 575 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, space, at 575 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, space, at 575 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, space, at 575 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, tap, at 0 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, tap, at 0 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, tap, at 0 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, tap, at 0 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, tap, at 100 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, tap, at 100 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, tap, at 100 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, tap, at 100 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, tap, at 300 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, tap, at 300 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, tap, at 300 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, tap, at 300 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, tap, at 500 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, tap, at 500 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, tap, at 500 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, tap, at 500 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, tap, at 575 ms | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, tap, at 575 ms | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| after-paint, tap, at 575 ms | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| after-paint, tap, at 575 ms | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| again-refresh, enter | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-refresh, enter | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-refresh, enter | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-refresh, enter | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-refresh, mouse | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-refresh, mouse | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-refresh, mouse | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-refresh, mouse | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-refresh, space | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-refresh, space | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-refresh, space | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-refresh, space | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-refresh, tap | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-refresh, tap | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-refresh, tap | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-refresh, tap | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-second, enter | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-second, enter | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-second, enter | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-second, enter | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-second, mouse | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-second, mouse | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-second, mouse | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-second, mouse | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-second, space | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-second, space | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-second, space | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-second, space | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-second, tap | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-second, tap | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-second, tap | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-second, tap | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-unapplied, enter | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-unapplied, enter | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-unapplied, enter | move | 1440 | 8 | 0 | 0 | 0 | 0 | 8 |  |
| again-unapplied, enter | move | 320 | 12 | 0 | 0 | 0 | 0 | 12 |  |
| again-unapplied, mouse | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-unapplied, mouse | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-unapplied, mouse | move | 1440 | 8 | 0 | 0 | 0 | 0 | 8 |  |
| again-unapplied, mouse | move | 320 | 12 | 0 | 0 | 0 | 0 | 12 |  |
| again-unapplied, space | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-unapplied, space | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-unapplied, space | move | 1440 | 8 | 0 | 0 | 0 | 0 | 8 |  |
| again-unapplied, space | move | 320 | 12 | 0 | 0 | 0 | 0 | 12 |  |
| again-unapplied, tap | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | hold 8 |
| again-unapplied, tap | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | hold 12 |
| again-unapplied, tap | move | 1440 | 8 | 0 | 0 | 0 | 0 | 8 |  |
| again-unapplied, tap | move | 320 | 12 | 0 | 0 | 0 | 0 | 12 |  |
| around, enter, reply 0 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, enter, reply 0 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, enter, reply 0 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 2, gap 1, before 1 |
| around, enter, reply 0 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, gap 4 |
| around, enter, reply 0 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 1, gap 2, before 1 |
| around, enter, reply 0 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, enter, reply 0 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 1, before 1 |
| around, enter, reply 0 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, gap 4, same 2 |
| around, enter, reply 100 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, enter, reply 100 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, enter, reply 100 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3 |
| around, enter, reply 100 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, enter, reply 100 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, enter, reply 100 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 2, gap 4, before 2 |
| around, enter, reply 100 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 1, before 1 |
| around, enter, reply 100 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, enter, reply 600 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 1, gap 2, before 1 |
| around, enter, reply 600 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, gap 4 |
| around, enter, reply 600 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 1, before 1 |
| around, enter, reply 600 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 1, same 3, gap 4 |
| around, enter, reply 600 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 3, before 1 |
| around, enter, reply 600 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, enter, reply 600 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 1, gap 2 |
| around, enter, reply 600 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, gap 4 |
| around, mouse, reply 0 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, mouse, reply 0 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 3, same 3, before 2 |
| around, mouse, reply 0 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 1, gap 2 |
| around, mouse, reply 0 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 3, before 2, same 3 |
| around, mouse, reply 0 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, mouse, reply 0 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 2, gap 4, before 2 |
| around, mouse, reply 0 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 3, before 1 |
| around, mouse, reply 0 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, mouse, reply 100 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 1, gap 2, before 1 |
| around, mouse, reply 100 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 4, before 2, gap 2 |
| around, mouse, reply 100 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 1, before 1 |
| around, mouse, reply 100 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, mouse, reply 100 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 2 |
| around, mouse, reply 100 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, gap 5, same 1 |
| around, mouse, reply 100 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 1, gap 2 |
| around, mouse, reply 100 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 2, gap 4, before 2 |
| around, mouse, reply 600 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, mouse, reply 600 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, gap 3, same 3 |
| around, mouse, reply 600 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 1, before 1 |
| around, mouse, reply 600 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 4, gap 3, before 1 |
| around, mouse, reply 600 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 1, gap 2, before 1 |
| around, mouse, reply 600 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, same 2, before 2 |
| around, mouse, reply 600 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 2 |
| around, mouse, reply 600 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, on Check outcome (not saved), enter, reply 0 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Check outcome (not saved), enter, reply 0 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2, same 3 |
| around, on Check outcome (not saved), enter, reply 0 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 2 |
| around, on Check outcome (not saved), enter, reply 0 ms, CPU 1x | move | 320 | 7 | 0 | 0 | 0 | 0 | 0 | same 4, gap 3 |
| around, on Check outcome (not saved), enter, reply 0 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 1, after 1 |
| around, on Check outcome (not saved), enter, reply 0 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, gap 3, same 2 |
| around, on Check outcome (not saved), enter, reply 0 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3 |
| around, on Check outcome (not saved), enter, reply 0 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 3, same 3, before 1, after 1 |
| around, on Check outcome (not saved), enter, reply 100 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Check outcome (not saved), enter, reply 100 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2, after 1, same 2 |
| around, on Check outcome (not saved), enter, reply 100 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, on Check outcome (not saved), enter, reply 100 ms, CPU 1x | move | 320 | 7 | 0 | 0 | 0 | 0 | 0 | same 3, gap 3, after 1 |
| around, on Check outcome (not saved), enter, reply 100 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Check outcome (not saved), enter, reply 100 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, gap 3, same 1, after 1 |
| around, on Check outcome (not saved), enter, reply 100 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3 |
| around, on Check outcome (not saved), enter, reply 100 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3, same 3, after 1 |
| around, on Check outcome (not saved), enter, reply 600 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, after 2, same 1 |
| around, on Check outcome (not saved), enter, reply 600 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 3, after 3, gap 1 |
| around, on Check outcome (not saved), enter, reply 600 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 1, same 2, after 1 |
| around, on Check outcome (not saved), enter, reply 600 ms, CPU 1x | move | 320 | 7 | 0 | 0 | 0 | 0 | 0 | same 4, gap 2, after 1 |
| around, on Check outcome (not saved), enter, reply 600 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, after 1, gap 1 |
| around, on Check outcome (not saved), enter, reply 600 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, same 2, after 2, gap 1 |
| around, on Check outcome (not saved), enter, reply 600 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2 |
| around, on Check outcome (not saved), enter, reply 600 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 3, gap 3, before 1, after 1 |
| around, on Check outcome (not saved), mouse, reply 0 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Check outcome (not saved), mouse, reply 0 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, gap 3, same 2 |
| around, on Check outcome (not saved), mouse, reply 0 ms, CPU 1x | move | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | same 3, gap 2, after 1 |
| around, on Check outcome (not saved), mouse, reply 0 ms, CPU 1x | move | 320 | 7 | 0 | 0 | 0 | 0 | 0 | same 3, gap 2, before 1, after 1 |
| around, on Check outcome (not saved), mouse, reply 0 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Check outcome (not saved), mouse, reply 0 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, gap 3, after 1, same 1 |
| around, on Check outcome (not saved), mouse, reply 0 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Check outcome (not saved), mouse, reply 0 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 3, gap 5 |
| around, on Check outcome (not saved), mouse, reply 100 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, same 1, gap 1 |
| around, on Check outcome (not saved), mouse, reply 100 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 3, gap 2, after 2 |
| around, on Check outcome (not saved), mouse, reply 100 ms, CPU 1x | move | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | after 2, same 3, gap 1 |
| around, on Check outcome (not saved), mouse, reply 100 ms, CPU 1x | move | 320 | 7 | 0 | 0 | 0 | 0 | 0 | same 4, gap 3 |
| around, on Check outcome (not saved), mouse, reply 100 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Check outcome (not saved), mouse, reply 100 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, gap 4, same 1 |
| around, on Check outcome (not saved), mouse, reply 100 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, gap 1 |
| around, on Check outcome (not saved), mouse, reply 100 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 3, gap 3, after 1, before 1 |
| around, on Check outcome (not saved), mouse, reply 600 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 1, after 1, gap 1 |
| around, on Check outcome (not saved), mouse, reply 600 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, after 4, same 1 |
| around, on Check outcome (not saved), mouse, reply 600 ms, CPU 1x | move | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | gap 2, same 4 |
| around, on Check outcome (not saved), mouse, reply 600 ms, CPU 1x | move | 320 | 7 | 0 | 0 | 0 | 0 | 0 | same 3, gap 3, after 1 |
| around, on Check outcome (not saved), mouse, reply 600 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, after 2 |
| around, on Check outcome (not saved), mouse, reply 600 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, after 2, same 2, gap 1 |
| around, on Check outcome (not saved), mouse, reply 600 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Check outcome (not saved), mouse, reply 600 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 4, gap 3, after 1 |
| around, on Check outcome (not saved), space, reply 0 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | same 2, gap 1 |
| around, on Check outcome (not saved), space, reply 0 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, gap 3 |
| around, on Check outcome (not saved), space, reply 0 ms, CPU 1x | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | same 3, before 1, gap 1 |
| around, on Check outcome (not saved), space, reply 0 ms, CPU 1x | move | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 2, same 5, gap 2 |
| around, on Check outcome (not saved), space, reply 0 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Check outcome (not saved), space, reply 0 ms, CPU 8x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, after 1, gap 2 |
| around, on Check outcome (not saved), space, reply 0 ms, CPU 8x | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | gap 3, same 1, after 1 |
| around, on Check outcome (not saved), space, reply 0 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 3, gap 2, after 1 |
| around, on Check outcome (not saved), space, reply 100 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | same 2, gap 1 |
| around, on Check outcome (not saved), space, reply 100 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, gap 1, after 3, same 1 |
| around, on Check outcome (not saved), space, reply 100 ms, CPU 1x | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | same 3, before 1, after 1 |
| around, on Check outcome (not saved), space, reply 100 ms, CPU 1x | move | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 2, same 4, gap 2, after 1 |
| around, on Check outcome (not saved), space, reply 100 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Check outcome (not saved), space, reply 100 ms, CPU 8x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, gap 3, same 2 |
| around, on Check outcome (not saved), space, reply 100 ms, CPU 8x | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | before 1, same 1, after 1, gap 2 |
| around, on Check outcome (not saved), space, reply 100 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 3, after 1, gap 2 |
| around, on Check outcome (not saved), space, reply 600 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | after 2, gap 1 |
| around, on Check outcome (not saved), space, reply 600 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2, after 3 |
| around, on Check outcome (not saved), space, reply 600 ms, CPU 1x | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | same 4, after 1 |
| around, on Check outcome (not saved), space, reply 600 ms, CPU 1x | move | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 2, same 5, gap 1, after 1 |
| around, on Check outcome (not saved), space, reply 600 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Check outcome (not saved), space, reply 600 ms, CPU 8x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, after 1, gap 3, same 1 |
| around, on Check outcome (not saved), space, reply 600 ms, CPU 8x | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | gap 4, same 1 |
| around, on Check outcome (not saved), space, reply 600 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 3, gap 2, after 1 |
| around, on Check outcome (not saved), tap, reply 0 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | same 2, gap 1 |
| around, on Check outcome (not saved), tap, reply 0 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, same 3, gap 2 |
| around, on Check outcome (not saved), tap, reply 0 ms, CPU 1x | move | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 3 |
| around, on Check outcome (not saved), tap, reply 0 ms, CPU 1x | move | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 2, same 4, gap 3 |
| around, on Check outcome (not saved), tap, reply 0 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Check outcome (not saved), tap, reply 0 ms, CPU 8x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, gap 3, after 1, same 1 |
| around, on Check outcome (not saved), tap, reply 0 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 3, same 1 |
| around, on Check outcome (not saved), tap, reply 0 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 3, gap 2, after 1 |
| around, on Check outcome (not saved), tap, reply 100 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 1, same 1 |
| around, on Check outcome (not saved), tap, reply 100 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, same 3, gap 2 |
| around, on Check outcome (not saved), tap, reply 100 ms, CPU 1x | move | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | same 4, before 1, gap 1 |
| around, on Check outcome (not saved), tap, reply 100 ms, CPU 1x | move | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 3, same 2, gap 4 |
| around, on Check outcome (not saved), tap, reply 100 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, after 1, gap 1 |
| around, on Check outcome (not saved), tap, reply 100 ms, CPU 8x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, after 1, gap 3, same 1 |
| around, on Check outcome (not saved), tap, reply 100 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 3, same 1 |
| around, on Check outcome (not saved), tap, reply 100 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, gap 3, same 1, after 1 |
| around, on Check outcome (not saved), tap, reply 600 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | after 2, same 1 |
| around, on Check outcome (not saved), tap, reply 600 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2, after 3 |
| around, on Check outcome (not saved), tap, reply 600 ms, CPU 1x | move | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | same 3, gap 2, after 1 |
| around, on Check outcome (not saved), tap, reply 600 ms, CPU 1x | move | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 3, same 1, gap 4, after 1 |
| around, on Check outcome (not saved), tap, reply 600 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 1, after 1 |
| around, on Check outcome (not saved), tap, reply 600 ms, CPU 8x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, after 3, gap 2 |
| around, on Check outcome (not saved), tap, reply 600 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 3, same 1 |
| around, on Check outcome (not saved), tap, reply 600 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, same 2, gap 2, after 1 |
| around, on Check outcome (saved), enter, reply 0 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | gap 1, before 1, same 1 |
| around, on Check outcome (saved), enter, reply 0 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2, same 3 |
| around, on Check outcome (saved), enter, reply 0 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | same 1, before 2 |
| around, on Check outcome (saved), enter, reply 0 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 2, gap 2, before 2 |
| around, on Check outcome (saved), enter, reply 0 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), enter, reply 0 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), enter, reply 0 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), enter, reply 0 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), enter, reply 100 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), enter, reply 100 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 3, same 3 |
| around, on Check outcome (saved), enter, reply 100 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, gap 1 |
| around, on Check outcome (saved), enter, reply 100 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 2, before 3, gap 1 |
| around, on Check outcome (saved), enter, reply 100 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), enter, reply 100 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), enter, reply 100 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, same 1 |
| around, on Check outcome (saved), enter, reply 100 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 5, same 1 |
| around, on Check outcome (saved), enter, reply 600 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, same 1 |
| around, on Check outcome (saved), enter, reply 600 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 5, same 1 |
| around, on Check outcome (saved), enter, reply 600 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | same 2, before 1 |
| around, on Check outcome (saved), enter, reply 600 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 3, before 2, gap 1 |
| around, on Check outcome (saved), enter, reply 600 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), enter, reply 600 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), enter, reply 600 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | gap 1, same 1, before 1 |
| around, on Check outcome (saved), enter, reply 600 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 2, same 3, gap 1 |
| around, on Check outcome (saved), mouse, reply 0 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1 |
| around, on Check outcome (saved), mouse, reply 0 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 3, same 3 |
| around, on Check outcome (saved), mouse, reply 0 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, gap 1 |
| around, on Check outcome (saved), mouse, reply 0 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 5, same 1 |
| around, on Check outcome (saved), mouse, reply 0 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), mouse, reply 0 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 5, same 1 |
| around, on Check outcome (saved), mouse, reply 0 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), mouse, reply 0 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), mouse, reply 100 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | gap 1, before 1, same 1 |
| around, on Check outcome (saved), mouse, reply 100 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 3, same 3 |
| around, on Check outcome (saved), mouse, reply 100 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | same 1, gap 1, before 1 |
| around, on Check outcome (saved), mouse, reply 100 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 3, before 2, gap 1 |
| around, on Check outcome (saved), mouse, reply 100 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), mouse, reply 100 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), mouse, reply 100 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, same 1 |
| around, on Check outcome (saved), mouse, reply 100 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2, same 2 |
| around, on Check outcome (saved), mouse, reply 600 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), mouse, reply 600 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 4, same 2 |
| around, on Check outcome (saved), mouse, reply 600 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, gap 1 |
| around, on Check outcome (saved), mouse, reply 600 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 3, same 1, gap 2 |
| around, on Check outcome (saved), mouse, reply 600 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), mouse, reply 600 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), mouse, reply 600 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | gap 1, same 1, before 1 |
| around, on Check outcome (saved), mouse, reply 600 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2, same 2 |
| around, on Check outcome (saved), space, reply 0 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, same 1 |
| around, on Check outcome (saved), space, reply 0 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 5, same 1 |
| around, on Check outcome (saved), space, reply 0 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, same 1 |
| around, on Check outcome (saved), space, reply 0 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 2, gap 1, before 3 |
| around, on Check outcome (saved), space, reply 0 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), space, reply 0 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 5, same 1 |
| around, on Check outcome (saved), space, reply 0 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), space, reply 0 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), space, reply 100 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 1, same 1 |
| around, on Check outcome (saved), space, reply 100 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 3, gap 3 |
| around, on Check outcome (saved), space, reply 100 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 1, same 1 |
| around, on Check outcome (saved), space, reply 100 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 3, gap 1, before 2 |
| around, on Check outcome (saved), space, reply 100 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), space, reply 100 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), space, reply 100 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, gap 1 |
| around, on Check outcome (saved), space, reply 100 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 3, gap 2, same 1 |
| around, on Check outcome (saved), space, reply 600 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, gap 1 |
| around, on Check outcome (saved), space, reply 600 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 4, same 2 |
| around, on Check outcome (saved), space, reply 600 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 1, same 1 |
| around, on Check outcome (saved), space, reply 600 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 3, gap 1, before 2 |
| around, on Check outcome (saved), space, reply 600 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), space, reply 600 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), space, reply 600 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, same 1, gap 1 |
| around, on Check outcome (saved), space, reply 600 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 2, same 3, gap 1 |
| around, on Check outcome (saved), tap, reply 0 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 1, same 1 |
| around, on Check outcome (saved), tap, reply 0 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 3, same 2, gap 1 |
| around, on Check outcome (saved), tap, reply 0 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 1, same 1 |
| around, on Check outcome (saved), tap, reply 0 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 3, same 3 |
| around, on Check outcome (saved), tap, reply 0 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), tap, reply 0 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 5, same 1 |
| around, on Check outcome (saved), tap, reply 0 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), tap, reply 0 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), tap, reply 100 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, same 1 |
| around, on Check outcome (saved), tap, reply 100 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 1, before 4, gap 1 |
| around, on Check outcome (saved), tap, reply 100 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 1, same 1 |
| around, on Check outcome (saved), tap, reply 100 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 3, gap 1, before 2 |
| around, on Check outcome (saved), tap, reply 100 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), tap, reply 100 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), tap, reply 100 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, gap 1 |
| around, on Check outcome (saved), tap, reply 100 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 4, same 2 |
| around, on Check outcome (saved), tap, reply 600 ms, CPU 1x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, gap 1 |
| around, on Check outcome (saved), tap, reply 600 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 5, same 1 |
| around, on Check outcome (saved), tap, reply 600 ms, CPU 1x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 1, same 1 |
| around, on Check outcome (saved), tap, reply 600 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 2, gap 2, before 2 |
| around, on Check outcome (saved), tap, reply 600 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 3 |
| around, on Check outcome (saved), tap, reply 600 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 6 |
| around, on Check outcome (saved), tap, reply 600 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, same 1, gap 1 |
| around, on Check outcome (saved), tap, reply 600 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2, same 2 |
| around, on Refresh, enter, reply 0 ms, CPU 1x | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, gap 1 |
| around, on Refresh, enter, reply 0 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 1, same 4, gap 2 |
| around, on Refresh, enter, reply 0 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Refresh, enter, reply 0 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 3, before 3, gap 2 |
| around, on Refresh, enter, reply 0 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2 |
| around, on Refresh, enter, reply 0 ms, CPU 8x | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | before 5, gap 3, same 2 |
| around, on Refresh, enter, reply 0 ms, CPU 8x | move | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | gap 2 |
| around, on Refresh, enter, reply 0 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3, same 2 |
| around, on Refresh, enter, reply 100 ms, CPU 1x | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, gap 1 |
| around, on Refresh, enter, reply 100 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 4, same 2, gap 1 |
| around, on Refresh, enter, reply 100 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 2 |
| around, on Refresh, enter, reply 100 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 1, same 3 |
| around, on Refresh, enter, reply 100 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2 |
| around, on Refresh, enter, reply 100 ms, CPU 8x | fill | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 4, gap 3, same 2 |
| around, on Refresh, enter, reply 100 ms, CPU 8x | move | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | gap 2 |
| around, on Refresh, enter, reply 100 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 2, gap 3, before 1 |
| around, on Refresh, enter, reply 600 ms, CPU 1x | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, gap 1 |
| around, on Refresh, enter, reply 600 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2, same 3 |
| around, on Refresh, enter, reply 600 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 3, gap 1 |
| around, on Refresh, enter, reply 600 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 4, before 3, gap 1 |
| around, on Refresh, enter, reply 600 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2 |
| around, on Refresh, enter, reply 600 ms, CPU 8x | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | before 5, gap 4, same 1 |
| around, on Refresh, enter, reply 600 ms, CPU 8x | move | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | gap 2 |
| around, on Refresh, enter, reply 600 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3, same 2 |
| around, on Refresh, mouse, reply 0 ms, CPU 1x | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | before 2, same 1, gap 2 |
| around, on Refresh, mouse, reply 0 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 1, same 3, gap 4 |
| around, on Refresh, mouse, reply 0 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 3, gap 1 |
| around, on Refresh, mouse, reply 0 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 4, gap 2 |
| around, on Refresh, mouse, reply 0 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2 |
| around, on Refresh, mouse, reply 0 ms, CPU 8x | fill | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 4, same 2, gap 3 |
| around, on Refresh, mouse, reply 0 ms, CPU 8x | move | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | gap 2 |
| around, on Refresh, mouse, reply 0 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3, same 2 |
| around, on Refresh, mouse, reply 100 ms, CPU 1x | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, gap 1 |
| around, on Refresh, mouse, reply 100 ms, CPU 1x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, same 3, gap 2 |
| around, on Refresh, mouse, reply 100 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, on Refresh, mouse, reply 100 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 5, gap 3 |
| around, on Refresh, mouse, reply 100 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2 |
| around, on Refresh, mouse, reply 100 ms, CPU 8x | fill | 320 | 11 | 0 | 0 | 0 | 0 | 0 | before 4, gap 4, same 3 |
| around, on Refresh, mouse, reply 100 ms, CPU 8x | move | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | gap 2 |
| around, on Refresh, mouse, reply 100 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3, same 2 |
| around, on Refresh, mouse, reply 600 ms, CPU 1x | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, gap 1 |
| around, on Refresh, mouse, reply 600 ms, CPU 1x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3, same 3 |
| around, on Refresh, mouse, reply 600 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 3, gap 1 |
| around, on Refresh, mouse, reply 600 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 5, before 1, gap 2 |
| around, on Refresh, mouse, reply 600 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, gap 2 |
| around, on Refresh, mouse, reply 600 ms, CPU 8x | fill | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 5, gap 3, same 1 |
| around, on Refresh, mouse, reply 600 ms, CPU 8x | move | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | gap 2 |
| around, on Refresh, mouse, reply 600 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 3 |
| around, on Refresh, space, reply 0 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Refresh, space, reply 0 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, gap 4, same 1 |
| around, on Refresh, space, reply 0 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, same 1, gap 1 |
| around, on Refresh, space, reply 0 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, same 3, gap 2 |
| around, on Refresh, space, reply 0 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Refresh, space, reply 0 ms, CPU 8x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 2, gap 3, same 2 |
| around, on Refresh, space, reply 0 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Refresh, space, reply 0 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 3, gap 3 |
| around, on Refresh, space, reply 100 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Refresh, space, reply 100 ms, CPU 1x | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | before 4, same 3, gap 3 |
| around, on Refresh, space, reply 100 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Refresh, space, reply 100 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 3 |
| around, on Refresh, space, reply 100 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Refresh, space, reply 100 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 3 |
| around, on Refresh, space, reply 100 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Refresh, space, reply 100 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 3, gap 3 |
| around, on Refresh, space, reply 600 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 1, gap 2 |
| around, on Refresh, space, reply 600 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 4, same 2, gap 2 |
| around, on Refresh, space, reply 600 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, same 1, gap 1 |
| around, on Refresh, space, reply 600 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3, same 2 |
| around, on Refresh, space, reply 600 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Refresh, space, reply 600 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 1, gap 4, same 3 |
| around, on Refresh, space, reply 600 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | same 1, gap 2 |
| around, on Refresh, space, reply 600 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 2, gap 4 |
| around, on Refresh, tap, reply 0 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Refresh, tap, reply 0 ms, CPU 1x | fill | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 3, gap 4, same 2 |
| around, on Refresh, tap, reply 0 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Refresh, tap, reply 0 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2, same 3 |
| around, on Refresh, tap, reply 0 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Refresh, tap, reply 0 ms, CPU 8x | fill | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 4, same 1 |
| around, on Refresh, tap, reply 0 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 2, gap 1 |
| around, on Refresh, tap, reply 0 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 3 |
| around, on Refresh, tap, reply 100 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Refresh, tap, reply 100 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 4, gap 3, same 1 |
| around, on Refresh, tap, reply 100 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Refresh, tap, reply 100 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3, same 2 |
| around, on Refresh, tap, reply 100 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Refresh, tap, reply 100 ms, CPU 8x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 1, same 3, gap 3 |
| around, on Refresh, tap, reply 100 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | same 1, gap 2 |
| around, on Refresh, tap, reply 100 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 2, gap 3, same 1 |
| around, on Refresh, tap, reply 600 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, same 1, gap 1 |
| around, on Refresh, tap, reply 600 ms, CPU 1x | fill | 320 | 9 | 0 | 0 | 0 | 0 | 0 | before 3, same 4, gap 2 |
| around, on Refresh, tap, reply 600 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 2, gap 1 |
| around, on Refresh, tap, reply 600 ms, CPU 1x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3, same 2 |
| around, on Refresh, tap, reply 600 ms, CPU 8x | fill | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | before 1, gap 2 |
| around, on Refresh, tap, reply 600 ms, CPU 8x | fill | 320 | 7 | 0 | 0 | 0 | 0 | 0 | before 1, gap 4, same 2 |
| around, on Refresh, tap, reply 600 ms, CPU 8x | move | 1440 | 3 | 0 | 0 | 0 | 0 | 0 | same 1, gap 2 |
| around, on Refresh, tap, reply 600 ms, CPU 8x | move | 320 | 6 | 0 | 0 | 0 | 0 | 0 | same 3, gap 3 |
| around, space, reply 0 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, space, reply 0 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 3, gap 3, before 2 |
| around, space, reply 0 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 1, gap 2 |
| around, space, reply 0 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, space, reply 0 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 1, before 2, same 1 |
| around, space, reply 0 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, space, reply 0 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 3, before 1 |
| around, space, reply 0 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, space, reply 100 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 2, gap 2 |
| around, space, reply 100 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 4, gap 3, before 1 |
| around, space, reply 100 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 1, before 1 |
| around, space, reply 100 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 4, gap 3, before 1 |
| around, space, reply 100 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, space, reply 100 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, same 1, gap 4 |
| around, space, reply 100 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 2, same 1, gap 1 |
| around, space, reply 100 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, same 2, gap 3 |
| around, space, reply 600 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 2 |
| around, space, reply 600 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 3, same 3, before 2 |
| around, space, reply 600 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 1, same 2, before 1 |
| around, space, reply 600 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 3, before 2, same 3 |
| around, space, reply 600 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 1, gap 2, before 1 |
| around, space, reply 600 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 2, gap 4, before 2 |
| around, space, reply 600 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 1, before 1 |
| around, space, reply 600 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, tap, reply 0 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 1, gap 2, before 1 |
| around, tap, reply 0 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 1, gap 5 |
| around, tap, reply 0 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 1, before 1 |
| around, tap, reply 0 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 3, gap 3, before 2 |
| around, tap, reply 0 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, tap, reply 0 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 2, before 2, gap 4 |
| around, tap, reply 0 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | before 1, same 1, gap 2 |
| around, tap, reply 0 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 2, gap 4, before 2 |
| around, tap, reply 100 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, tap, reply 100 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, same 2, before 2 |
| around, tap, reply 100 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 1, before 1 |
| around, tap, reply 100 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 3, gap 3 |
| around, tap, reply 100 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 1, gap 2, before 1 |
| around, tap, reply 100 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, gap 5, same 1 |
| around, tap, reply 100 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 2 |
| around, tap, reply 100 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, gap 3, same 2, after 1 |
| around, tap, reply 600 ms, CPU 1x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, tap, reply 600 ms, CPU 1x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 4, gap 2, before 2 |
| around, tap, reply 600 ms, CPU 1x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | same 2, gap 2 |
| around, tap, reply 600 ms, CPU 1x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | gap 4, before 2, same 2 |
| around, tap, reply 600 ms, CPU 8x | fill | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, before 1, same 1 |
| around, tap, reply 600 ms, CPU 8x | fill | 320 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, same 2, gap 4 |
| around, tap, reply 600 ms, CPU 8x | move | 1440 | 4 | 0 | 0 | 0 | 0 | 0 | gap 2, same 1, before 1 |
| around, tap, reply 600 ms, CPU 8x | move | 320 | 8 | 0 | 0 | 0 | 0 | 0 | same 2, gap 4, before 2 |
| deliberate-1500, enter | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-1500, enter | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-1500, enter | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-1500, enter | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-1500, mouse | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-1500, mouse | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-1500, mouse | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-1500, mouse | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-1500, space | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-1500, space | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-1500, space | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-1500, space | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-1500, tap | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-1500, tap | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-1500, tap | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-1500, tap | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, enter, 100 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, enter, 100 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, enter, 100 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, enter, 100 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, enter, 150 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, enter, 150 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, enter, 150 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, enter, 150 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, enter, 50 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, enter, 50 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, enter, 50 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, enter, 50 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, mouse, 100 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, mouse, 100 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, mouse, 100 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, mouse, 100 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, mouse, 150 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, mouse, 150 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, mouse, 150 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, mouse, 150 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, mouse, 50 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, mouse, 50 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, mouse, 50 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, mouse, 50 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, space, 100 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, space, 100 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, space, 100 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, space, 100 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, space, 150 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, space, 150 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, space, 150 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, space, 150 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, space, 50 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, space, 50 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, space, 50 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, space, 50 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, tap, 100 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, tap, 100 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, tap, 100 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, tap, 100 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, tap, 150 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, tap, 150 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, tap, 150 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, tap, 150 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, tap, 50 ms after on | fill | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, tap, 50 ms after on | fill | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| deliberate-soon, tap, 50 ms after on | move | 1440 | 5 | 0 | 5 | 0 | 0 | 0 | on 5 |
| deliberate-soon, tap, 50 ms after on | move | 320 | 10 | 0 | 10 | 0 | 0 | 0 | on 10 |
| during-600ms-reply, enter x5, 3 px | fill | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | before 21, after 3 |
| during-600ms-reply, enter x5, 3 px | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | before 47, after 15, gap 2 |
| during-600ms-reply, enter x5, 3 px | move | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | before 21, after 3 |
| during-600ms-reply, enter x5, 3 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | before 39, gap 2, after 7 |
| during-600ms-reply, mouse x5, 3 px | fill | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | before 21, after 2, same 1 |
| during-600ms-reply, mouse x5, 3 px | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | before 57, after 6, same 1 |
| during-600ms-reply, mouse x5, 3 px | move | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | before 21, same 1, after 2 |
| during-600ms-reply, mouse x5, 3 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | before 40, after 6, same 2 |
| during-600ms-reply, space x5, 3 px | fill | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | before 22, after 2 |
| during-600ms-reply, space x5, 3 px | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | before 56, gap 2, after 5, same 1 |
| during-600ms-reply, space x5, 3 px | move | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | before 21, after 2, same 1 |
| during-600ms-reply, space x5, 3 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | before 39, same 3, after 6 |
| during-600ms-reply, tap x5, 3 px | fill | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | before 22, after 1, gap 1 |
| during-600ms-reply, tap x5, 3 px | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | before 55, after 7, gap 2 |
| during-600ms-reply, tap x5, 3 px | move | 1440 | 6 | 0 | 0 | 0 | 0 | 0 | before 22, after 1, gap 1 |
| during-600ms-reply, tap x5, 3 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | before 42, same 1, after 3, gap 2 |
| held-key, enter, held from confirm | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| held-key, enter, held from confirm | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| held-key, enter, held from confirm | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| held-key, enter, held from confirm | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| held-key, enter, held from review | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 |  |
| held-key, enter, held from review | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 |  |
| held-key, enter, held from review | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 |  |
| held-key, enter, held from review | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 |  |
| held-key, space, held from confirm | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| held-key, space, held from confirm | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| held-key, space, held from confirm | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 | hold 5 |
| held-key, space, held from confirm | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 | hold 10 |
| held-key, space, held from review | fill | 1440 | 5 | 0 | 0 | 0 | 0 | 0 |  |
| held-key, space, held from review | fill | 320 | 10 | 0 | 0 | 0 | 0 | 0 |  |
| held-key, space, held from review | move | 1440 | 5 | 0 | 0 | 0 | 0 | 0 |  |
| held-key, space, held from review | move | 320 | 10 | 0 | 0 | 0 | 0 | 0 |  |
| quick, enter x2 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 7, gap 1 |
| quick, enter x2 | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | after 14, gap 2 |
| quick, enter x2 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 8 |
| quick, enter x2 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 11, gap 1 |
| quick, enter x3 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 16 |
| quick, enter x3 | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | after 32 |
| quick, enter x3 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 16 |
| quick, enter x3 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 24 |
| quick, mouse x2 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 6, gap 2 |
| quick, mouse x2 | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | after 13, gap 3 |
| quick, mouse x2 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 7, gap 1 |
| quick, mouse x2 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 12 |
| quick, mouse x2, 3 px | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 6, before 2 |
| quick, mouse x2, 3 px | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | after 16 |
| quick, mouse x2, 3 px | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 7, gap 1 |
| quick, mouse x2, 3 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 11, gap 1 |
| quick, mouse x3 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 15, before 1 |
| quick, mouse x3 | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | after 29, gap 2, before 1 |
| quick, mouse x3 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 15, gap 1 |
| quick, mouse x3 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 22, before 1, gap 1 |
| quick, mouse x3, 4 px | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 15, gap 1 |
| quick, mouse x3, 4 px | fill | 320 | 16 | 0 | 7 | 0 | 0 | 0 | after 31, gap 1 |
| quick, mouse x3, 4 px | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 14, gap 2 |
| quick, mouse x3, 4 px | move | 320 | 12 | 0 | 3 | 0 | 0 | 0 | after 24 |
| quick, mouse x4 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 23, gap 1 |
| quick, mouse x4 | fill | 320 | 16 | 0 | 6 | 0 | 0 | 0 | after 46, gap 1, before 1 |
| quick, mouse x4 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 24 |
| quick, mouse x4 | move | 320 | 12 | 0 | 6 | 0 | 0 | 0 | gap 2, after 34 |
| quick, on Check outcome (not saved), enter x3 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 15, gap 1 |
| quick, on Check outcome (not saved), enter x3 | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 20, before 2, gap 2 |
| quick, on Check outcome (not saved), enter x3 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 16 |
| quick, on Check outcome (not saved), enter x3 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 24 |
| quick, on Check outcome (not saved), mouse x2 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 6, same 2 |
| quick, on Check outcome (not saved), mouse x2 | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 9, before 3 |
| quick, on Check outcome (not saved), mouse x2 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 8 |
| quick, on Check outcome (not saved), mouse x2 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 12 |
| quick, on Check outcome (not saved), mouse x3, 4 px | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | gap 2, after 12, same 1, before 1 |
| quick, on Check outcome (not saved), mouse x3, 4 px | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 21, before 2, same 1 |
| quick, on Check outcome (not saved), mouse x3, 4 px | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 16 |
| quick, on Check outcome (not saved), mouse x3, 4 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 24 |
| quick, on Check outcome (not saved), space x3 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 14, before 1, gap 1 |
| quick, on Check outcome (not saved), space x3 | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 19, gap 3, before 2 |
| quick, on Check outcome (not saved), space x3 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 16 |
| quick, on Check outcome (not saved), space x3 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 24 |
| quick, on Check outcome (not saved), tap x3, 2 px | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 11, gap 1, before 3, same 1 |
| quick, on Check outcome (not saved), tap x3, 2 px | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 21, same 2, before 1 |
| quick, on Check outcome (not saved), tap x3, 2 px | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 15, gap 1 |
| quick, on Check outcome (not saved), tap x3, 2 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 24 |
| quick, on Check outcome (saved), enter x3 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | before 1, after 14, gap 1 |
| quick, on Check outcome (saved), enter x3 | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 20, gap 3, before 1 |
| quick, on Check outcome (saved), enter x3 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | gap 2, after 13, before 1 |
| quick, on Check outcome (saved), enter x3 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 21, before 1, gap 2 |
| quick, on Check outcome (saved), mouse x2 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | gap 2, after 6 |
| quick, on Check outcome (saved), mouse x2 | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 8, before 1, gap 1, same 2 |
| quick, on Check outcome (saved), mouse x2 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | gap 2, after 6 |
| quick, on Check outcome (saved), mouse x2 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 10, before 2 |
| quick, on Check outcome (saved), mouse x3, 4 px | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, after 13, gap 1 |
| quick, on Check outcome (saved), mouse x3, 4 px | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 21, same 1, gap 2 |
| quick, on Check outcome (saved), mouse x3, 4 px | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | gap 2, after 14 |
| quick, on Check outcome (saved), mouse x3, 4 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 18, gap 4, before 2 |
| quick, on Check outcome (saved), space x3 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | before 3, after 13 |
| quick, on Check outcome (saved), space x3 | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 20, gap 4 |
| quick, on Check outcome (saved), space x3 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | gap 2, after 13, before 1 |
| quick, on Check outcome (saved), space x3 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 18, gap 5, before 1 |
| quick, on Check outcome (saved), tap x3, 2 px | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | before 1, gap 3, after 12 |
| quick, on Check outcome (saved), tap x3, 2 px | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 18, gap 2, before 3, same 1 |
| quick, on Check outcome (saved), tap x3, 2 px | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | before 2, after 14 |
| quick, on Check outcome (saved), tap x3, 2 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 17, gap 4, before 2, same 1 |
| quick, on Refresh, enter x3 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 15, gap 1 |
| quick, on Refresh, enter x3 | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 23, gap 1 |
| quick, on Refresh, enter x3 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 15, gap 1 |
| quick, on Refresh, enter x3 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 24 |
| quick, on Refresh, mouse x2 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 6, before 2 |
| quick, on Refresh, mouse x2 | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | gap 3, after 9 |
| quick, on Refresh, mouse x2 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 7, gap 1 |
| quick, on Refresh, mouse x2 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 12 |
| quick, on Refresh, mouse x3, 4 px | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | gap 3, after 13 |
| quick, on Refresh, mouse x3, 4 px | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | gap 2, after 21, before 1 |
| quick, on Refresh, mouse x3, 4 px | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 14, gap 2 |
| quick, on Refresh, mouse x3, 4 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | gap 2, after 22 |
| quick, on Refresh, space x3 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 14, same 1, gap 1 |
| quick, on Refresh, space x3 | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | gap 2, after 22 |
| quick, on Refresh, space x3 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | gap 2, after 14 |
| quick, on Refresh, space x3 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | gap 2, after 22 |
| quick, on Refresh, tap x3, 2 px | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 13, same 1, before 1, gap 1 |
| quick, on Refresh, tap x3, 2 px | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 21, gap 2, before 1 |
| quick, on Refresh, tap x3, 2 px | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | gap 2, after 13, before 1 |
| quick, on Refresh, tap x3, 2 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | gap 1, after 22, same 1 |
| quick, space x2 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 7, gap 1 |
| quick, space x2 | fill | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 11, before 1 |
| quick, space x2 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 8 |
| quick, space x2 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 11, gap 1 |
| quick, space x3 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 15, gap 1 |
| quick, space x3 | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | after 31, gap 1 |
| quick, space x3 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 15, gap 1 |
| quick, space x3 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 21, gap 3 |
| quick, tap x2 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 6, before 2 |
| quick, tap x2 | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | after 12, gap 2, same 1, before 1 |
| quick, tap x2 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 6, before 1, same 1 |
| quick, tap x2 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 7, before 2, gap 3 |
| quick, tap x2, 12 px | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 6, before 1, gap 1 |
| quick, tap x2, 12 px | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | gap 4, before 3, after 9 |
| quick, tap x2, 12 px | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 6, before 2 |
| quick, tap x2, 12 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | same 2, after 8, gap 1, before 1 |
| quick, tap x2, 26 px | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 5, before 2, same 1 |
| quick, tap x2, 26 px | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | after 13, gap 2, same 1 |
| quick, tap x2, 26 px | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 6, before 1, same 1 |
| quick, tap x2, 26 px | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 9, same 2, gap 1 |
| quick, tap x3 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 14, gap 1, before 1 |
| quick, tap x3 | fill | 320 | 16 | 0 | 0 | 0 | 0 | 0 | after 28, before 3, gap 1 |
| quick, tap x3 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 13, before 1, same 1, gap 1 |
| quick, tap x3 | move | 320 | 12 | 0 | 0 | 0 | 0 | 0 | after 20, before 2, gap 1, same 1 |
| quick, tap x4 | fill | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 22, gap 1, before 1 |
| quick, tap x4 | fill | 320 | 16 | 0 | 6 | 0 | 0 | 0 | after 45, gap 2, before 1 |
| quick, tap x4 | move | 1440 | 8 | 0 | 0 | 0 | 0 | 0 | after 21, same 1, gap 1, before 1 |
| quick, tap x4 | move | 320 | 12 | 0 | 6 | 0 | 0 | 0 | gap 2, after 32, before 1, same 1 |
| starts-in-hold-ends-after, mouse, at 100 ms | fill | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, mouse, at 100 ms | fill | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, mouse, at 100 ms | move | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, mouse, at 100 ms | move | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, mouse, at 300 ms | fill | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, mouse, at 300 ms | fill | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, mouse, at 300 ms | move | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, mouse, at 300 ms | move | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, mouse, at 500 ms | fill | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, mouse, at 500 ms | fill | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, mouse, at 500 ms | move | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, mouse, at 500 ms | move | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, mouse, at 560 ms | fill | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, mouse, at 560 ms | fill | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, mouse, at 560 ms | move | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, mouse, at 560 ms | move | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, space, at 100 ms | fill | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, space, at 100 ms | fill | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, space, at 100 ms | move | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, space, at 100 ms | move | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, space, at 300 ms | fill | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, space, at 300 ms | fill | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, space, at 300 ms | move | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, space, at 300 ms | move | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, space, at 500 ms | fill | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, space, at 500 ms | fill | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, space, at 500 ms | move | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, space, at 500 ms | move | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, space, at 560 ms | fill | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, space, at 560 ms | fill | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, space, at 560 ms | move | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, space, at 560 ms | move | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, tap, at 100 ms | fill | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, tap, at 100 ms | fill | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, tap, at 100 ms | move | 1440 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, tap, at 100 ms | move | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, tap, at 300 ms | fill | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, tap, at 300 ms | fill | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, tap, at 300 ms | move | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, tap, at 300 ms | move | 320 | 3 | 0 | 0 | 0 | 0 | 0 | hold 3 |
| starts-in-hold-ends-after, tap, at 500 ms | fill | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, tap, at 500 ms | fill | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, tap, at 500 ms | move | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, tap, at 500 ms | move | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, tap, at 560 ms | fill | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, tap, at 560 ms | fill | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
| starts-in-hold-ends-after, tap, at 560 ms | move | 1440 | 1 | 0 | 0 | 0 | 0 | 0 | hold 1 |
| starts-in-hold-ends-after, tap, at 560 ms | move | 320 | 2 | 0 | 0 | 0 | 0 | 0 | hold 2 |
