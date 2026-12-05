# Hum Foundation #78 pass

Final main `932912ba30908340ab13164e6a124a4b1de46740` matches the tested tree. [Main CI passed](https://github.com/akinduroifedayo/hum/actions/runs/47509997449).

| Acceptance check | Result | Evidence |
| --- | --- | --- |
| Clean journey on web and installed iPhone and Pixel | PASS | [Local gate](gate.txt), [native export and People](../hum-253), [native audit words](../hum-256) |
| 500 offline actions on three devices | PASS | [500 receipts, zero lost, 20 visible conflicts, all 10 late entries in Review](hostile-three-devices.txt) |
| Independent Foundation QA | PASS | [Native build and server match](../hum-256/live-equivalence.txt), [iPhone Copy](clipboard-result.txt), [iPhone receiving-device sign-out](revocation.txt) |
| Built-screen design review | PASS | [Export and People PR](https://github.com/akinduroifedayo/hum/pull/253), [audit language PR](https://github.com/akinduroifedayo/hum/pull/256) |
| All failures cleared | PASS | [Foundation issue and linked fixes](https://github.com/akinduroifedayo/hum/issues/78) |

The production web walkthrough used 10,000 asset codes. Five warm medians were 65 ms from site to bay and 55 ms from bay to asset after pointer-down. Both installed phones navigated the actual 10,000-record SQLite fixture. Device capture included the complete first content on both routes. Physical devices, actual paper stock, and spoken screen readers remain in release scope.

[Web samples](web-10000-85ee778-results.json) · [10,000 seeded records](web-10000-85ee778-seed.txt) · [Site](web-10000-85ee778-site.png) · [Location](web-10000-85ee778-location.png) · [Asset](web-10000-85ee778-asset.png) · [Byte comparison](built-artifact-equivalence.txt)
