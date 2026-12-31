# #1779 at 9ec31bae: native audit history check, iPhone 18 Pro simulator and Pixel 7 emulator

Verdicts: iPhone PASS, Android PASS. Invented data only.

Server at the exact tree of 9ec31bae. The phone JavaScript is the b12ddff1 build: only apps/server/src/audit.ts and a server test changed since.

An imported repair was linked to a failed step, cancelled, and its import undone.

- *-d1-viewer-activity, *-d2-viewer-entry: what a Viewer sees. The undone link reads "Not available"; the WO-0002 link still shows its code and title.
- *-e1-admin-trail, *-e2-admin-entry: the same for an Admin.
- ios-d3-viewer-entry-largest, android-e3-admin-trail-2x, android-e4-admin-entry-2x: large text.
- *-v01-viewer, *-v02-admin: recordings.
- undo-check.txt: the server's answers before and after the undo.

No VoiceOver or TalkBack run: neither is available here.
