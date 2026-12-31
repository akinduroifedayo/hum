# Web visual recheck, PR #1774, head a17382e82a12744a43e99671e05da6b0cab3fe5d

Verdict: PASS. Base e08094a3842d799b5eb0fe39b0c270587430d436. Invented fixture data only.

| Check | Result |
| --- | --- |
| Record an uncertain stop, drop, reconnect, save, restart (1440 and 390) | Save off with its note, nothing sent offline, draft kept, one stop. `40-smoke-*` |
| Downtime form beside similar fixes | Another person's Problem reorders the list twice behind the open form; same form, same draft. Own Problem reorders it on Complete; downtime unchanged. `40-wo-*`, `40-work-order-page.webm`, `40-own-problem.webm` |
| Stops report, 24 to 30 Dec, site time Chicago | 40 min (0.7 h): one linked stop, one without a work order. `40-report-*`, `40-stops-report.webm` |
| Compared with 17 to 23 Dec | Full previous period 50 min (0.8 h). Same days, up to the same time of day: 35 min (0.6 h), leaving out a stop at 23:00 on the last day. |
| Reports overview, PM compliance and back | Opens and returns. `40-overview-*`, `40-pm-compliance.png` |

The report ran on a second clean instance of the same commit. It was started with its clock 16 days back so the site had history, then set to the real time before any stop was recorded. On a site first set up today the comparison says "Unknown in the previous period".
