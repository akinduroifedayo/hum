# Hum #299 Enamel plate verification

The after screenshots show PR head `d22aa75242acfe69e6a801511593fcae45574e9e`. All records shown are synthetic fixtures.

- Web before: current main at `67ab6b55087f8b26b4dbb37c9a6e27946d225d45`.
- Phone before: main at the time of the original capture, `fb3170eb715a30962265b95d047f089bc02a45b1`. The changes between these main commits had no effect on mobile application source, tokens, or the lockfile. Mobile test source did change.
- Drive Motor M-304 (AST-0001) is the common asset record. The iPhone after run opened the work order created during the browser check. The resulting extra Activity entry and the sign-in times explain minor state differences in the phone comparisons.
- The matched work order is synthetic WO-0001. It was created through the visible web UI on both revisions. Phone work order detail is after-only because the saved phone baseline had no work order.

See [web checks](verification/web.md) and the [iPhone bundled fonts](verification/ios-font-assets.txt). The PR discussion holds the exact-head PostgreSQL gate and independent verdict.

The seven pairs embedded in the PR use clean frames. Three supplemental iPhone captures are retained for navigation evidence only. Both `02-home-*` frames include the system password-save prompt, and the frame named `04-work-order-detail-dark.png` shows the light palette. Pixel captures covered all eight screens in both themes.

The two supplemental iPhone scanner files show one rendered appearance. See the [independent verdict](verification/independent-verdict.md) for coverage limits.
