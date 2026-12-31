# Recheck at the replacement head, PR #1779, Web only

Verdict: **PASS** on `9ec31baef09e7d4be9c7444f7fb2c05e645c7fb8`. Base `e4d7aaaf87dba34f4ba1fe76b8423ac772471dc3`. Reviewer model: Claude Opus 5.6.

Everything in this folder was captured on the new head (or on base where the name says so). The files outside this folder are from `b12ddff16` and are earlier evidence only. Between those two heads only `apps/server/src/audit.ts` and `apps/server/test/findings-1701.test.ts` changed.

Headless Chromium, fresh verify-hum instances, doctor passed before and after. Invented data only. No iOS or Android claim. No screen reader was run.

## Records

- WO-0001: the supplied fixture's inspection, linked to WO-0002.
- WO-0006: a second inspection, linked to WO-0005, which was imported with its own location and asset, cancelled, and its import undone.
- WO-0007: a follow-up of WO-0001. One part was also issued to WO-0001.
- Vera Lindqvist: an invented Viewer, added through the people and invite routes.

## Files

- `shots/before-*`: the link while everyone may open WO-0005. `shots/after-*`: after the undo. Names give role, width or zoom, theme and screen.
- `shots/recording-head-*.webm`: two recordings, started after sign-in, both showing the undone link at the end.
- `ax/`: accessibility trees. `data/before-*.json`, `data/after-*.json`: axe, contrast, focus, screen text, and where the old code, title or ID was found in text, tree, HTML and API responses.
- `data/api-history-by-role.json`: history responses for five roles before, after the cancel, and after the undo.
- `data/back-head.txt`, `data/back-base.txt`: browser Back, same steps on both.
