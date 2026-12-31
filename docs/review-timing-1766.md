# Review timing on web (#1766)

## Attack the Premise

“Two seconds without a timing entry proves the previous drawing failed.”

Test that claim by keeping one review continuously visible. Present Confirm at
32 ms, deliver its Element Timing entry at 2050 ms and vary only whether later
drawings report. Compare with a run in which no entry ever arrives. All three
runs look identical at 2000 ms. A valid entry after that point disproves the
claim. Confirm must still wait for evidence and for 600 ms from presentation.

## Result

The premise is false. The browser can present a drawing before delivering its
report. Replacing the layout may also prevent a pending report from arriving.
The tests in [shortage-focus-1704.test.ts](../apps/web/test/shortage-focus-1704.test.ts)
separate the two clocks for both Fill shortage and Move reservation.

| Simulated delivery | Before at `c8fdbbe9` | After |
| --- | --- | --- |
| Only the first drawing reports | Still locked at 60 s | Available by 2051 ms |
| Every drawing reports late | First observed available at 6051 ms | Available by 2051 ms |
| No report | Locked at 60 s | Locked at 60 s |

A retry checks buffered reports and requests a repaint without taking the
label out of layout. Each request has a distinct identifier. Earlier identifiers
remain eligible only for that label in the same uninterrupted view of the
review. Leaving the viewport, switching tabs or replacing the review ends
that eligibility. No timer substitutes for a presentation report in Chromium.

## Browser observations

An isolated headless Chromium 156 probe used the shipped observation and hold
functions on an inline-flex button. Holding back the first callback by 2050 ms
and withholding all later callbacks preserved the original 25.4 ms presentation
time. Confirm came on at 2085.7 ms. Dropping just the first callback recovered
the buffered report at 2008.8 ms. With the button initially at zero opacity
and visible from 250 ms, the repaint produced a report at 2021.5 ms and
Confirm came on 601.4 ms after that presentation. Repainting is best effort.
A browser that never supplies a valid entry still leaves Confirm locked.

## Four-frame fallback

In the simulation the first frame begins at 16 ms. The display presents it
at 132 ms. Four frames after intersection the wait starts at 80 ms, so a
press at 680 ms succeeds after only 548 ms of visible time. The separate
iOS display simulation shows the same shortfall.

In three headless Chromium runs with the fallback forced, an independent
Element Timing observer measured 657.3, 640.8 and 647.8 ms from presentation
to activation. These runs did not reproduce the simulated delay. Safari,
Firefox and native iOS were unavailable. Frame callbacks and intersection
describe rendering progress and geometry. Neither establishes when this
label reached the display. The fallback remains an estimate.
