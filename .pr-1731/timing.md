# Applying dates: click to settled filtered results

Measured before the later access re-check fix, which adds nothing to a save that succeeds. Development builds on one cloud container, `pms` fixture, one priority chosen, 20 trials each after 2 warm-ups, run back to back with nothing else but the two servers.

Before: 12 weeks to 4 weeks. After: alternates 30 days and 12 weeks. The old choices no longer exist, so the journeys are close, not identical.

| Run | Version | p50 ms | p95 ms | max ms |
|---|---|---|---|---|
| fresh | base | 416.1 | 586 | 678.2 |
| fresh | head | 567.5 | 619.3 | 670.3 |
| fresh | head / base p95 | | 1.06× | |
| cached | base | 155.6 | 267.6 | 272.8 |
| cached | head | 220.2 | 362.6 | 407.8 |
| cached | head / base p95 | | 1.36× | |

A fresh change reads new dates from Hum. A cached one returns to dates already read. The cached run is over the ticket's proposed 1.20× flag. Each choice now also closes a menu and saves itself.

An earlier baseline run gave fresh p95 521.0 ms and cached 207.7 ms.

fresh base: 372.6, 569.1, 586, 367.6, 536.3, 401.3, 416.1, 425.7, 583.7, 565.6, 425.7, 412, 678.2, 325.1, 422.7, 412.1, 553.4, 400.4, 414.4, 400.7
fresh head: 544, 584.1, 611.7, 573.9, 564.1, 441.7, 670.3, 508.6, 592.7, 595.6, 535.2, 553.8, 596.6, 529.9, 556.7, 492, 567.5, 619.3, 590.6, 587.6
cached base: 180.9, 161.7, 213.2, 147.6, 156, 228.3, 143.5, 153.7, 215.1, 146.7, 161.1, 272.8, 139.9, 154.1, 267.6, 150.9, 153.7, 225.6, 138.4, 155.6
cached head: 213.8, 220.2, 243.6, 168.7, 294.8, 174.4, 362.6, 155.8, 334.9, 164.5, 355.2, 179.2, 173.2, 407.8, 169.6, 357.5, 241.6, 165.5, 248.4, 233.4
