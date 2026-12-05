# Hum Foundation builder verification on aad1639

Commit aad1639329bb26f9de0bc6f206c216950dc587a5, tree 9bf044a480d36bb6a429e7651cffb63f8c78e663. Main CI passed at the same commit. [Main CI](https://github.com/akinduroifedayo/hum/actions/runs/47498305520)

| Check | Result |
| --- | --- |
| Clean one-command startup | PASS. Fresh checkout used pnpm dev --check. Web HTTP 200 and the PostgreSQL health endpoint passed, and the command shut down its processes. |
| Repository gate | PASS. Frozen dependencies, lint, typecheck, build, tests, four proofs, and git diff --check. |
| 500 hostile offline actions | PASS. Exactly three simulated device identities. All 500 had unique server receipts, zero lost. 402 applied, 68 refused with receipts, 20 conflicts visible in the Supervisor store and web, and 10 late entries visible in Review. Faults included eight 503s, one committed reply lost, 250 replayed receipts, and killed clients. |
| 10,000-asset web UI | PASS. Built Chromium web with exact local API and true PostgreSQL. The site showed 10,000 assets, the location showed 1,000 directly inside and 10,000 total, and Fixture Pump 0001 showed Component 1. First route transitions after reloading the site were 130 and 72 ms. Five warm locations 71, 74, 67, 83, 80 ms, median 74 ms. Five warm assets 58, 57, 56, 55, 83 ms, median 57 ms. All 12 clicks produced the expected visible content. |

The hostile driver modifies one test file in a separate detached checkout to choose exactly three identities. The product source is unmodified and checked in a separate clean worktree. Local SQLite simulates the workloads; Probe's installed-app use of Expo SQLite is tracked separately.

The web benchmark used a 1920 × 965 viewport and production Vite preview. The measure is pointer-down to the next frame after the expected visible destination heading and first row. [Raw samples](web-10000-results.json), [seed readback](web-timing-seed.log), [site](web-10000-site.png), [location](web-10000-location.png), [asset](web-10000-asset.png), [hostile log](hostile-three-devices.log).

Installed-device and design acceptance are pending independent evidence.

Exact-main populated web Conflict Inbox and Review also passed. The live sync route produced three conflicts and two late entries using synthetic authors. I kept the device value, kept the server value and entered a corrected value in the web UI. The two late entries were kept as a note and rejected with a reason. Both assets remained Retired and their make stayed unchanged. Signed in as the author and confirmed the reason on the asset and in Activity, with the reviewer and receive time. [Conflict](web-conflict-populated.png), [correction](web-conflict-corrected-editor.png), [Review](web-review-populated.png), [rejection](web-review-rejection.png), [author Activity](web-review-author-activity.png), [SQL readback](web-review-decisions.txt).
