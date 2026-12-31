# Web visual recheck, PR #1778

- Verdict: **PASS**, Web only, on `6ae922a2f831ad7f19a4a13595bcaaeb1a98c0f2`
- Reviewer: independent, did not build the PR. Model: Claude Opus 5.6. Session: https://claude.ai/code/session_0164NbrVMcPqYRthsdv9NhSs
- Platform: headless Chromium 1243 (Playwright) on Linux, `verify-hum` dev launch, fresh throwaway database, same pinned fixture. All data is invented.
- Before: the PASS on `58fd5b8f`, evidence commit `ea505952e11f6946415f432d8a120477d6d81a18`. Same file name means same size, theme and state.
- Names: `head-<width>-<theme>-<state>.png`; 1440x900 and 390x844 at 2x (`keyboard-*` at 1x). `finding-*` shows checklist finding entries beside exception entries.

## Recording: `web-1440-light-all-surfaces.webm` (66 s)

| Time | What |
|:--|:--|
| 0:11 | `Undo Import 1` is blocked; 0:14 row opened; 0:15 Escape; 0:17 reopened, then `Close` |
| 0:20 | Audit trail; 0:23 withdrawn, 0:26 added, 0:29 reason changed |
| 0:32 | `Finding needs no action`; 0:34 `Work order linked to finding` |
| 0:40 | Depanner DP-7 Activity; 0:46 Shrink Wrapper SW-2 Activity |
| 0:54 | After the fixture's `off` step, undo is offered; 0:56 `Keep it` |
| 0:59 | Audit trail; 1:02 the new withdrawal |

## Finding data, made through Hum's API

WO-0003 on Palletizer PZ-1: two checklist steps failed. Dana (Technician) answered one `no_action`; Priya (Planner) linked WO-0005 to the other. Sam (Supervisor) added an exception on the same machine.

## Findings (none block)

- Still stand, all Low: the mixed-import advice; `No` to `Yes` on a withdrawal; the three titles cut alike at 1440 with an entry open.
- On `main` from #1771, not this PR: web shows no values on the two finding entries. The API returns the step and the reason or linked work order, but `auditCreatedFields` in `packages/session/src/audit.ts` has no `checklist_finding_response`.
