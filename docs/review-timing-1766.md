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

## Press and display clocks

“Event handling time represents press onset.” A busy main thread can receive
a trusted down before the deadline and run the handler after it. Check the
native event timestamp for the start of a press. Exercise pointer and key
input on Confirm, and pointer and touch input on the bars. Keyboard and
assistive bar activation remain available throughout.

“Frame progress establishes actual visible presentation.” A browser can
continue running frame callbacks while the renderer is still drawing the
review. On browsers without presentation reports, request a repaint of
the read-only Confirm label during each of the existing four frames. This
gives a busy renderer a chance to slow frame production. It adds no delay
to the 600 ms timer and cannot prove when the display changed.

## Four-frame fallback

In the simulation the first frame begins at 16 ms. The display presents it
at 132 ms. Four frames after intersection the wait starts at 80 ms, so a
press at 680 ms succeeds after only 548 ms of visible time. The separate
iOS display simulation shows the same shortfall.

The earlier headless Chromium runs forced the fallback in a browser that
supports Element Timing. They did not reproduce the shortfall. A browser
with presentation reports has no exception, even if a report arrives late
or never arrives.

Later Cloud checks on Firefox ESR 153.5.1 and WebKitGTK 2.52.6 used Hum’s
fallback without overrides. Virtual display sampling found no early activation
during those normal and slowed layout runs. Slow rasterization is a separate
case and can let empty callbacks run ahead of the first visible pixels.
Freezing the display compositor while the page continued producing frames
allowed early presses in both engines.
This reproduced the failure mode. The 548 ms figure comes from the simulation.
These checks used isolated review controls on Linux and did not test Safari
or native iPhone.

## When the exception applies

For Fill shortage and Move reservation, keep the 600 ms hold. On web, the
exception covers only a frozen display process while the page continues
producing frames. The browser must lack presentation reports and pass
both normal and slowed rendering checks. Ordinary display delays and JavaScript or
UI thread stalls still require the full visible interval. Intersection and
frame callbacks alone cannot prove when the review reached the display.

The separate iPhone exception covers the same freeze and requires both
normal and slowed native checks to pass. Both are pending. Android has no exception.
